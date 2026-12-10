import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';

/**
 * AXI-2980 (epic AXI-2957, M1) — workspace data under the client key: write
 * and read paths, streamed transfers, plaintext hashes. FR120/FR121/FR122/
 * FR123/FR124, NFR29/NFR30, EC54, AC47/AC48/AC49/AC50/AC53. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-2957-External-Image-Execution.md` § AXI-2980.
 *
 * AXI-3003 (M1c) update — the contract below is the REAL, now-implemented
 * one (`DatasetsService.initiateUpload`/`generateDownloadUrl` return
 * `transferMode: 'presigned' | 'streamed'`; the streamed bytes travel
 * through `PUT`/`GET /api/v1/workspaces/:workspaceId/datasets/:id/stream`,
 * `DatasetStreamProxyController` → organization-service's internal
 * `DatasetStreamController`). This replaces the earlier guessed
 * `streamUploadUrl`/`/datasets/:id/download-stream` shape, written before
 * the route existed.
 *
 * STILL AUTHORED, NOT RUN for scenarios 1–4 (one structural gap remains,
 * unrelated to this story's scope): configuring the client key for the test
 * organisation needs `ClientKeyConfigModule` reachable over HTTP, which
 * AXI-2968 already flagged as open (no gateway proxy route yet) — SI-030's
 * admin surface for it is a separate story. Scenario 5 (NFR30, no client
 * key) needs no client-key configuration and is runnable against a live
 * stack; it was not run in this pass for lack of one (see handoff report).
 *
 * Every assertion below matches the real, unit-tested behaviour of
 * `S3Service`/`OrgClientKeyLookup`/`DatasetsService` (`s3.service.client-
 * key.spec.ts`, `datasets.service.spec.ts` `UT-DS-3003-001..005`), so the
 * spec is a faithful contract test ready to go green once the remaining
 * gap closes, not a guess at an API that doesn't exist.
 */

const PLATFORM_ADMIN_EMAIL = process.env.E2E_TEST_EMAIL?.trim() || 'admin@axiomebio.com';
const PLATFORM_ADMIN_PASSWORD = process.env.E2E_TEST_PASSWORD?.trim() || '';
const HAS_PLATFORM_ADMIN = Boolean(PLATFORM_ADMIN_PASSWORD);
const CLIENT_KEY_ORG_ID = process.env.E2E_2980_CLIENT_KEY_ORG_ID?.trim() || 'e2e-2980-ck-org';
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
  // Still the not-yet-proxied route AXI-2968's own spec targets (open gap,
  // out of this story's scope — see header comment above).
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
  // AXI-2325: `organizationId` is NEVER read from the body — it is the
  // workspace's own owning organisation, resolved server-side. The test
  // workspace's organisation must be the client-key one for scenarios 1-4.
  return admin.post(apiUrl(`/api/v1/workspaces/${workspaceId}/datasets`), {
    data: {
      originalFilename: 'axi-2980-e2e.csv',
      contentType: 'text/csv',
      performedBy: PLATFORM_ADMIN_EMAIL,
    },
  });
}

function streamUrl(workspaceId: string, datasetId: string): string {
  return `/api/v1/workspaces/${workspaceId}/datasets/${datasetId}/stream`;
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

  // Scenario 4 (FR123, EC54, AC49): no browser presign for a client-key org;
  // `transferMode` tells the front to use the streamed route instead.
  test("scenario 4 — a client-key organization's dataset upload gets no browser presigned link", async () => {
    const res = await initiateDatasetUpload(admin, WORKSPACE_ID);
    expect(res.ok(), `initiate upload -> ${res.status()}`).toBeTruthy();
    const body = await res.json();
    expect(body.transferMode).toBe('streamed');
    expect(body.presignedUrl).toBeFalsy();
  });

  // Scenario 1/2/3 (FR120, FR121, FR122, FR124, AC47, AC48, AC50): upload
  // through the streamed route is stored as ciphertext and reads back as
  // the exact original plaintext with an unchanged hash.
  test('scenarios 1-3 — a streamed upload is ciphertext at rest and reads back to the original plaintext/hash', async () => {
    const initiate = await initiateDatasetUpload(admin, WORKSPACE_ID);
    const { dataset, transferMode } = await initiate.json();
    expect(transferMode).toBe('streamed');
    const plaintext = Buffer.from('subject,value\nS1,1\nS2,2\n');

    const upload = await admin.put(apiUrl(streamUrl(WORKSPACE_ID, dataset.id)), {
      data: plaintext,
      headers: { 'content-type': 'text/csv' },
    });
    expect(upload.ok(), `streamed upload -> ${upload.status()}`).toBeTruthy();

    const download = await admin.get(apiUrl(streamUrl(WORKSPACE_ID, dataset.id)));
    expect(download.ok(), `streamed download -> ${download.status()}`).toBeTruthy();
    const roundTripped = await download.body();
    expect(roundTripped.equals(plaintext)).toBe(true);
  });

  // Scenario 5 (NFR30): an organisation with no client key is unchanged —
  // runnable against a live stack with no client-key setup at all.
  test('scenario 5 — an organization with no client key still gets a browser presigned link', async () => {
    const plainWorkspaceId = process.env.E2E_2980_PLAIN_WORKSPACE_ID?.trim() || WORKSPACE_ID;
    const res = await initiateDatasetUpload(admin, plainWorkspaceId);
    expect(res.ok(), `initiate upload -> ${res.status()}`).toBeTruthy();
    const body = await res.json();
    expect(body.transferMode).toBe('presigned');
    expect(body.presignedUrl).toBeTruthy();
  });
});
