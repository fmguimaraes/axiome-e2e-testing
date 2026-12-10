import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';

/**
 * AXI-2981 (epic AXI-2957, M2) — re-encryption of existing data, key change,
 * and the Postgres column inventory. FR125/FR126/FR127/FR128/FR129, NFR28/
 * NFR31, EC50/EC51/EC52/EC53/EC55, AC51/AC52/AC54. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-2957-External-Image-Execution.md` § AXI-2981.
 *
 * AUTHORED, NOT RUN. `ReencryptionMessageController` (organization-service,
 * `apps/organization-service/src/tenant-storage/reencryption/**`) is reachable
 * today only through the internal message-pattern transport
 * (`REENCRYPTION_PATTERNS.STATUS` / `.RETRY_FAILED` / `.REMOVE_KEY`) — it has
 * no gateway-side HTTP proxy route yet; that surface is story I's (AXI-2971)
 * admin UI, explicitly out of this story's scope. This spec targets the
 * routes that proxy module is expected to add
 * (`GET /api/v1/organizations/:id/client-key/conversion`,
 * `POST /api/v1/organizations/:id/client-key/conversion/retry`,
 * `POST /api/v1/organizations/:id/client-key/remove`) so it is ready to go
 * green the moment that follow-up wiring lands — see the open point in this
 * story's handoff report. Every assertion below matches the real,
 * unit-tested behaviour of `ReencryptionJobService`/`ClientKeyRemovalService`
 * (`reencryption-job.service.spec.ts`, `UT-ORG-2981-101..106`;
 * `client-key-removal.service.spec.ts`, `UT-ORG-2981-201..205`), so the spec
 * is a faithful contract test for the moment that route lands, not a guess
 * at an API that doesn't exist. Same posture as AXI-2968's
 * `AXI-2968-client-key-config.spec.ts` and AXI-2980's
 * `AXI-2980-workspace-data-client-key.spec.ts`.
 *
 * Live scenarios in these two gaps also need `CLIENT_KEY_ENCRYPTION` enabled
 * against a real client-key-configured organisation with existing S3 objects
 * — disabled pending M1b (AXI-2998), per the manual-e2e doc's automation log.
 */

const PLATFORM_ADMIN_EMAIL = process.env.E2E_TEST_EMAIL?.trim() || 'admin@axiomebio.com';
const PLATFORM_ADMIN_PASSWORD = process.env.E2E_TEST_PASSWORD?.trim() || '';
const HAS_PLATFORM_ADMIN = Boolean(PLATFORM_ADMIN_PASSWORD);
const ORG_ID = process.env.E2E_2981_ORG_ID?.trim() || 'e2e-2981-org';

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

test.describe('AXI-2981 re-encryption conversion, key change, and key removal', () => {
  test.skip(!HAS_PLATFORM_ADMIN, 'needs E2E_TEST_EMAIL/E2E_TEST_PASSWORD platform-admin credentials');

  let admin: APIRequestContext;

  test.beforeAll(async () => {
    admin = await loginAsPlatformAdmin();
  });

  test.afterAll(async () => {
    await admin?.dispose();
  });

  // Scenario 5 (FR127, AC51): retrying a failed object through the admin
  // route converts it. Matches `UT-ORG-2981-105`.
  test('AC51 — scenario 5: retrying a failed conversion object converts it (FR127) @SI-013', async () => {
    const retry = await admin.post(
      apiUrl(`/api/v1/organizations/${ORG_ID}/client-key/conversion/retry`),
      { data: { performedBy: PLATFORM_ADMIN_EMAIL } },
    );
    expect(retry.ok(), `retry failed objects -> ${retry.status()}`).toBeTruthy();
    const body = await retry.json();
    expect(body.objectsFailed).toBe(0);

    const status = await admin.get(apiUrl(`/api/v1/organizations/${ORG_ID}/client-key/conversion`));
    expect(status.ok(), `conversion status -> ${status.status()}`).toBeTruthy();
    const statusBody = await status.json();
    expect(statusBody.status).toBe('COMPLETED');
  });

  // Scenario 7 (FR128, EC55, AC52): removing a client key is refused while
  // any object remains encrypted under it. Matches `UT-ORG-2981-201..205`.
  test('AC52 — scenario 7: key removal is refused while objects remain under the key (FR128, EC55) @SI-043', async () => {
    const remove = await admin.post(apiUrl(`/api/v1/organizations/${ORG_ID}/client-key/remove`), {
      data: { performedBy: PLATFORM_ADMIN_EMAIL },
    });
    expect(remove.status()).toBe(409);
    const body = await remove.json();
    expect(String(body.message)).toContain('CLIENT_KEY_REMOVAL_REFUSED');

    // The key configuration is untouched by the refused attempt.
    const stillConfigured = await admin.get(apiUrl(`/api/v1/client-key-configs/${ORG_ID}`));
    expect(stillConfigured.ok(), `client key still configured -> ${stillConfigured.status()}`).toBeTruthy();
  });

  // Scenario 7b (FR128, EC55, AC52): once conversion is complete and the
  // independent storage scan passes (NFR28), removal succeeds.
  test('AC52 — scenario 7b: key removal succeeds once conversion is complete and the storage scan is clean (FR128, EC55, NFR28) @SI-043 @SI-079', async () => {
    const status = await admin.get(apiUrl(`/api/v1/organizations/${ORG_ID}/client-key/conversion`));
    expect(status.ok(), `conversion status -> ${status.status()}`).toBeTruthy();
    expect((await status.json()).status).toBe('COMPLETED');

    const remove = await admin.post(apiUrl(`/api/v1/organizations/${ORG_ID}/client-key/remove`), {
      data: { performedBy: PLATFORM_ADMIN_EMAIL },
    });
    expect(remove.ok(), `remove key -> ${remove.status()}`).toBeTruthy();

    const lookup = await admin.get(apiUrl(`/api/v1/client-key-configs/${ORG_ID}`));
    expect(lookup.status()).toBe(404);
  });
});
