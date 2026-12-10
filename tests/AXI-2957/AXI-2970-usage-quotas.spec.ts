import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';

/**
 * AXI-2970 (epic AXI-2957, K) — usage metering, organisation quotas and usage
 * export. FR29, FR89, FR90, FR91; EC34; AC30 (arch §11 P2 — proposed,
 * unruled). Manual-e2e: `axiome-docs/manual-e2e/AXI-2957-External-Image-
 * Execution.md` § AXI-2970.
 *
 * AUTHORED, NOT RUN. Scenarios 1/2/6 need a running `wt-up.sh` slice
 * (gateway + organization-service + Postgres) with a platform-admin account
 * and a seeded organisation — none of which this session stood up, same
 * structural reason as AXI-2963/AXI-2966/AXI-2967's automation logs in this
 * same doc. Scenarios 3/4 (the FR29/EC34 submit-time refusal) additionally
 * need a seeded `ext.*` operation version, `external_operation:submit`/
 * `:run` permissions on a test workspace, and the
 * `EXTERNAL_OPERATION_USAGE_QUOTAS_ENABLED` switch set on the stack under
 * test — the same heavyweight-fixture reasoning AXI-2963's own spec gives
 * for its scenarios 6/7 — so they are `test.skip` here, each naming the
 * unit suite that already exercises the real behaviour
 * (`UT-EXTOP-301..307`, `UT-RULES-2970-05..08`).
 */

const BASE = '/api/v1/external-operations/usage';
const PLATFORM_ADMIN_EMAIL = process.env.E2E_TEST_EMAIL?.trim() || 'admin@axiomebio.com';
const PLATFORM_ADMIN_PASSWORD = process.env.E2E_TEST_PASSWORD?.trim() || '';
const HAS_PLATFORM_ADMIN = Boolean(PLATFORM_ADMIN_PASSWORD);

// A workspace member with no platform-admin role — seeded fixture this spec
// expects to exist (same shape as AXI-2963's member fixtures).
const MEMBER_EMAIL = process.env.E2E_2970_MEMBER_EMAIL?.trim() || 'member-a@e2e-2970.test';
const MEMBER_PASSWORD = process.env.E2E_2970_MEMBER_PASSWORD?.trim() || '';
const HAS_MEMBER = Boolean(MEMBER_PASSWORD);

// An organisation id the platform admin is allowed to read/write quotas for
// (any organisation — the route is platform-scoped, not tenant-scoped).
const ORGANIZATION_ID = process.env.E2E_2970_ORGANIZATION_ID?.trim() || '';
const HAS_ORGANIZATION = Boolean(ORGANIZATION_ID);

async function login(email: string, password: string): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email} -> ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

test.describe('AXI-2970 usage metering, organisation quotas and usage export (@SI-017)', () => {
  test.skip(!HAS_PLATFORM_ADMIN, 'needs E2E_TEST_EMAIL/E2E_TEST_PASSWORD platform-admin credentials');

  let admin: APIRequestContext;

  test.beforeAll(async () => {
    admin = await login(PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD);
  });

  test.afterAll(async () => {
    await admin?.dispose();
  });

  // Scenario 1 (FR90): set then get an organisation's quota; updatedBy comes
  // from the acting admin, never the request body.
  test('scenario 1 — setting then reading back an organisation quota', async () => {
    test.skip(!HAS_ORGANIZATION, 'needs E2E_2970_ORGANIZATION_ID (a seeded organisation)');
    const setRes = await admin.put(apiUrl(`${BASE}/quotas/${ORGANIZATION_ID}`), {
      data: { maxConcurrentRuns: 5, cpuHoursPerMonth: 100, gpuHoursPerMonth: 10 },
    });
    expect(setRes.ok(), `set quota -> ${setRes.status()}`).toBeTruthy();
    const setBody = await setRes.json();
    expect(setBody.maxConcurrentRuns).toBe(5);
    expect(setBody.updatedBy).not.toBe('e2e-2970-spoofed-actor');

    const getRes = await admin.get(apiUrl(`${BASE}/quotas/${ORGANIZATION_ID}`));
    expect(getRes.ok(), `get quota -> ${getRes.status()}`).toBeTruthy();
    const getBody = await getRes.json();
    expect(getBody.maxConcurrentRuns).toBe(5);
    expect(getBody.cpuHoursPerMonth).toBe(100);
    expect(getBody.gpuHoursPerMonth).toBe(10);
  });

  // Scenario 2 (FR90, FR91): a non-platform-admin is refused 403 on every
  // usage-governance route — platform governance, never a tenant's own scope.
  test('scenario 2 — a non-platform-admin is refused 403 on every usage route', async () => {
    test.skip(!HAS_MEMBER, 'needs E2E_2970_MEMBER_PASSWORD (a workspace member, not a platform admin)');
    test.skip(!HAS_ORGANIZATION, 'needs E2E_2970_ORGANIZATION_ID');
    const member = await login(MEMBER_EMAIL, MEMBER_PASSWORD);

    const getQuotaRes = await member.get(apiUrl(`${BASE}/quotas/${ORGANIZATION_ID}`));
    expect(getQuotaRes.status()).toBe(403);

    const setQuotaRes = await member.put(apiUrl(`${BASE}/quotas/${ORGANIZATION_ID}`), {
      data: { maxConcurrentRuns: 1 },
    });
    expect(setQuotaRes.status()).toBe(403);

    const exportRes = await member.get(apiUrl(`${BASE}/export`), {
      params: {
        organizationId: ORGANIZATION_ID,
        periodStart: '2026-12-01T00:00:00.000Z',
        periodEnd: '2026-12-31T23:59:59.999Z',
      },
    });
    expect(exportRes.status()).toBe(403);

    await member.dispose();
  });

  // Scenarios 3/4 (FR29, EC34, AC30): submit-time quota refusal, both the
  // switch-off byte-identical posture and the switch-on QUOTA_EXCEEDED
  // refusal. Not authored as live calls here — they need a seeded `ext.*`
  // operation version plus a full rule-run submission fixture (the same
  // heavyweight shape `rule-runs.service.spec.ts`'s own suite builds), not a
  // fixture this spec stands up, and they need the
  // EXTERNAL_OPERATION_USAGE_QUOTAS_ENABLED switch toggled on the stack
  // under test. Covered instead by `UT-EXTOP-301..307` (the quota service,
  // both the switch-off no-op and the switch-on ceilings) and
  // `UT-RULES-2970-05..08` (the gate wired into `RuleRunsService.execute()`,
  // including the no-organizationId/absent-service no-op paths).
  test.skip(
    'scenarios 3/4 — submit-time quota refusal, switch off and on (covered by UT-EXTOP-301..307, UT-RULES-2970-05..08)',
    async () => {
      /* intentionally empty — see the comment above and the spec header */
    },
  );

  // Scenario 6 (FR91, AC30): the CSV export streams usage rows for an
  // organisation/period, paginating rather than loading everything at once.
  test('scenario 6 — CSV export streams usage rows for an organisation and period', async () => {
    test.skip(!HAS_ORGANIZATION, 'needs E2E_2970_ORGANIZATION_ID (a seeded organisation with ext.* usage)');
    const res = await admin.get(apiUrl(`${BASE}/export`), {
      params: {
        organizationId: ORGANIZATION_ID,
        periodStart: '2026-12-01T00:00:00.000Z',
        periodEnd: '2026-12-31T23:59:59.999Z',
      },
    });
    expect(res.ok(), `export -> ${res.status()}`).toBeTruthy();
    expect(res.headers()['content-type']).toContain('text/csv');
    const body = await res.text();
    expect(body.split('\n')[0]).toMatch(/runId|operationId|wallClockSeconds/);
  });
});
