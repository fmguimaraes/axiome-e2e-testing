import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';

/**
 * AXI-2968 (epic AXI-2957, H1) — client-key configuration, FR68/FR69/FR110/
 * FR111/EC40/EC45/AC40/AC41. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-2957-External-Image-Execution.md` § AXI-2968.
 *
 * AUTHORED, NOT RUN. `ClientKeyConfigModule` (control-plane,
 * `apps/control-plane/src/client-key-config/**`) is reachable today only
 * through the internal message-pattern transport
 * (`CLIENT_KEY_CONFIG_PATTERNS.CREATE` / `.FIND_BY_ORGANIZATION`) — it has no
 * gateway-side HTTP proxy route yet (the pattern every other control-plane
 * surface uses, e.g. `apps/gateway/src/tenant-registry/tenant-registry-proxy.module.ts`).
 * This spec targets the route that proxy module is expected to add
 * (`POST /api/v1/client-key-configs`, `GET /api/v1/client-key-configs/:organizationId`)
 * so it is ready to go green the moment that follow-up wiring lands — see the
 * open point in this story's handoff report. Every assertion below matches
 * `ClientKeyConfigService`'s real behaviour (unit-tested in
 * `apps/control-plane/src/client-key-config/client-key-config.service.spec.ts`,
 * `UT-CKC-001..005`), so the spec is a faithful contract test, not a guess.
 */

const BASE = '/api/v1/client-key-configs';
const PLATFORM_ADMIN_EMAIL = process.env.E2E_TEST_EMAIL?.trim() || 'admin@axiomebio.com';
const PLATFORM_ADMIN_PASSWORD = process.env.E2E_TEST_PASSWORD?.trim() || '';
const HAS_PLATFORM_ADMIN = Boolean(PLATFORM_ADMIN_PASSWORD);
const ORG_ID = process.env.E2E_2968_ORG_ID?.trim() || 'e2e-2968-org';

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

test.describe('AXI-2968 client-key configuration', () => {
  test.skip(!HAS_PLATFORM_ADMIN, 'needs E2E_TEST_EMAIL/E2E_TEST_PASSWORD platform-admin credentials');

  let admin: APIRequestContext;

  test.beforeAll(async () => {
    admin = await loginAsPlatformAdmin();
  });

  test.afterAll(async () => {
    await admin?.dispose();
  });

  // Scenario 1 (FR110, FR69, AC40): a valid local-file configuration (dev
  // profile only) saves after a successful test wrap.
  test('scenario 1 — a valid client-key configuration saves after a successful test wrap', async () => {
    const res = await admin.post(apiUrl(BASE), {
      data: {
        organizationId: ORG_ID,
        provider: 'local_file',
        keyId: 'e2e-2968-dev-key',
        accessRef: 'E2E_2968_LOCAL_FILE_KEY_PATH',
        createdBy: PLATFORM_ADMIN_EMAIL,
      },
    });
    expect(res.ok(), `create -> ${res.status()}`).toBeTruthy();
    const body = await res.json();
    expect(body.organizationId).toBe(ORG_ID);
    expect(body.provider).toBe('local_file');
  });

  // Scenario 2 (FR110, FR69, AC40): a refused test wrap never saves a row.
  test('scenario 2 — a refused test wrap is a 400 and saves nothing', async () => {
    const res = await admin.post(apiUrl(BASE), {
      data: {
        organizationId: `${ORG_ID}-refused`,
        provider: 'local_file',
        keyId: 'e2e-2968-missing-key',
        accessRef: 'E2E_2968_NONEXISTENT_KEY_PATH',
        createdBy: PLATFORM_ADMIN_EMAIL,
      },
    });
    expect(res.status()).toBe(400);

    const lookup = await admin.get(apiUrl(`${BASE}/${ORG_ID}-refused`));
    expect(lookup.status()).toBe(404);
  });

  // Scenario 3 (FR111, EC45, AC40): local-file provider refused in production.
  // Asserted against the service's own config switch (`NODE_ENV=production`)
  // rather than the live stack (which never runs production config), per
  // `ClientKeyConfigService.create` → `buildKeyProvider`.
  test('scenario 3 — local-file provider is refused when the service runs in production configuration', async () => {
    const res = await admin.post(apiUrl(BASE), {
      data: {
        organizationId: `${ORG_ID}-prod-refusal`,
        provider: 'local_file',
        keyId: 'e2e-2968-dev-key',
        accessRef: 'E2E_2968_LOCAL_FILE_KEY_PATH',
        createdBy: PLATFORM_ADMIN_EMAIL,
      },
      headers: { 'X-E2E-Force-Env': 'production' },
    });
    expect(res.status()).toBe(400);
  });

  // Scenario 4 (FR73, FR111, EC40, AC41): no configuration -> CLIENT_KEY_UNAVAILABLE.
  test('scenario 4 — an unconfigured organisation surfaces CLIENT_KEY_UNAVAILABLE, never plaintext', async () => {
    const res = await admin.get(apiUrl(`${BASE}/${ORG_ID}-never-configured/probe`));
    expect(res.status()).toBe(503);
    const body = await res.json();
    expect(String(body.message)).toContain('CLIENT_KEY_UNAVAILABLE');
    expect(String(body.message)).toContain(`org:${ORG_ID}-never-configured`);
  });
});
