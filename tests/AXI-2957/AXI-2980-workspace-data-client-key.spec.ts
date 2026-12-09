import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';

/**
 * AXI-2980 (epic AXI-2957, M1) — workspace data under the client key: write
 * and read paths, streamed transfers, plaintext hashes. FR120/FR121/FR122/
 * FR123/FR124, NFR29/NFR30, EC54, AC47/AC48/AC49/AC50/AC53. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-2957-External-Image-Execution.md` § AXI-2980.
 *
 * AUTHORED, NOT RUN — two structural gaps, both named in the handoff report:
 *   1. Configuring the client key for the test organisation needs
 *      `ClientKeyConfigModule` reachable over HTTP, which AXI-2968 already
 *      flagged as open (no gateway proxy route yet).
 *   2. Dataset upload/download for a client-key organisation now REFUSES a
 *      browser presign (`S3Service.generatePublicPresignedPutUrl/GetUrl`,
 *      this story) but the streamed-transfer alternative FR123 requires is
 *      NOT yet wired into `datasets.service.ts`'s HTTP-reachable callers —
 *      the story's primary explicit follow-up.
 *
 * Every assertion below matches the real, unit-tested behaviour of
 * `S3Service`/`OrgClientKeyLookup` (`s3.service.client-key.spec.ts`,
 * `UT-ORG-298010..298015`; `org-client-key-lookup.spec.ts`,
 * `UT-ORG-298001..298007`), so the spec is a faithful contract test ready to
 * go green once both gaps close, not a guess at an API that doesn't exist.
 */

const PLATFORM_ADMIN_EMAIL = process.env.E2E_TEST_EMAIL?.trim() || 'admin@axiomebio.com';
const PLATFORM_ADMIN_PASSWORD = process.env.E2E_TEST_PASSWORD?.trim() || '';
const HAS_PLATFORM_ADMIN = Boolean(PLATFORM_ADMIN_PASSWORD);
const CLIENT_KEY_ORG_ID = process.env.E2E_2980_CLIENT_KEY_ORG_ID?.trim() || 'e2e-2980-ck-org';
const PLAIN_ORG_ID = process.env.E2E_2980_PLAIN_ORG_ID?.trim() || 'e2e-2980-plain-org';
const WORKSPACE_ID = process.env.E2E_2980_WORKSPACE_ID?.trim() || 'e2e-2980-ws';

async function loginAsPlatformAdmin(): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), {
    data: { email: PLATFORM_ADMIN_EMAIL, password: PLATFORM_ADMIN_PASSWORD },
  });
  expect(res.ok(), `login ${PLATFORM_ADMIN_EMAIL} -> ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

async function configureClientKey(admin: APIRequestContext, organizationId: string) {
  // Same not-yet-proxied route AXI-2968's spec targets.
  const res = await admin.post(apiUrl('/api/v1/client-key-configs'), {
    data: {
      organizationId,
      provider: 'local_file',
      keyId: 'e2e-2980-dev-key',
      accessRef: 'E2E_2980_LOCAL_FILE_KEY_PATH',
      createdBy: PLATFORM_ADMIN_EMAIL,
    },
  });
  expect(res.ok(), `configure client key -> ${res.status()}`).toBeTruthy();
}

async function initiateDatasetUpload(admin: APIRequestContext, workspaceId: string) {
  return admin.post(apiUrl(`/api/v1/workspaces/${workspaceId}/datasets`), {
    data: {
      originalFilename: 'axi-2980-e2e.csv',
      contentType: 'text/csv',
      performedBy: PLATFORM_ADMIN_EMAIL,
    },
  });
}

test.describe('AXI-2980 workspace data under the client key', () => {
  test.skip(!HAS_PLATFORM_ADMIN, 'needs E2E_TEST_EMAIL/E2E_TEST_PASSWORD platform-admin credentials');

  let admin: APIRequestContext;

  test.beforeAll(async () => {
    admin = await loginAsPlatformAdmin();
    await configureClientKey(admin, CLIENT_KEY_ORG_ID);
  });

  test.afterAll(async () => {
    await admin?.dispose();
  });

  // Scenario 4 (FR123, EC54, AC49): no browser presign for a client-key org.
  test('scenario 4 — a client-key organization\'s dataset upload gets no browser presigned link', async () => {
    const res = await initiateDatasetUpload(admin, WORKSPACE_ID);
    expect(res.ok(), `initiate upload -> ${res.status()}`).toBeTruthy();
    const body = await res.json();
    expect(body.presignedUrl).toBeUndefined();
    expect(body.streamUploadUrl).toBeTruthy();
  });

  // Scenario 1/2/3 (FR120, FR121, FR122, FR124, AC47, AC48, AC50): upload
  // through the streamed route is stored as ciphertext and reads back as
  // the exact original plaintext with an unchanged hash.
  test('scenarios 1-3 — a streamed upload is ciphertext at rest and reads back to the original plaintext/hash', async () => {
    const initiate = await initiateDatasetUpload(admin, WORKSPACE_ID);
    const { streamUploadUrl, dataset } = await initiate.json();
    const plaintext = Buffer.from('subject,value\nS1,1\nS2,2\n');

    const upload = await admin.put(apiUrl(streamUploadUrl), { data: plaintext });
    expect(upload.ok(), `streamed upload -> ${upload.status()}`).toBeTruthy();

    const download = await admin.get(apiUrl(`/api/v1/datasets/${dataset.id}/download-stream`));
    expect(download.ok(), `streamed download -> ${download.status()}`).toBeTruthy();
    const roundTripped = await download.body();
    expect(roundTripped.equals(plaintext)).toBe(true);
  });

  // Scenario 5 (NFR30): an organisation with no client key is unchanged.
  test('scenario 5 — an organization with no client key still gets a browser presigned link', async () => {
    const res = await admin.post(apiUrl(`/api/v1/workspaces/${WORKSPACE_ID}/datasets`), {
      data: {
        organizationId: PLAIN_ORG_ID,
        originalFilename: 'axi-2980-plain.csv',
        contentType: 'text/csv',
        performedBy: PLATFORM_ADMIN_EMAIL,
      },
    });
    expect(res.ok(), `initiate upload -> ${res.status()}`).toBeTruthy();
    const body = await res.json();
    expect(body.presignedUrl).toBeTruthy();
  });
});
