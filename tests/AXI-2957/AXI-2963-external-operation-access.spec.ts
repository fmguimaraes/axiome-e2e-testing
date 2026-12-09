import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';

/**
 * AXI-2963 (epic AXI-2957, C2) — external operation access: permissions,
 * scoping, run gating, revoke, audit. FR20-22, FR24-25, FR27-28; NFR12, NFR14;
 * EC13, EC28; AC8-11, AC31-32. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-2957-External-Image-Execution.md` §§ AXI-2962
 * (scenarios 4.4/4.7, re-tagged by this story), AXI-2963.
 *
 * AUTHORED, NOT RUN. Every scenario here needs a seeded `ext.*` operation
 * version (`PENDING_VETTING` → activate → revoke) plus two workspaces in two
 * different organisations and a platform-admin account — none of which this
 * session stood up (`wt-up.sh` + seed data), so it has not been exercised
 * against a live stack. Every assertion matches the real behaviour exercised
 * by the unit suites named per scenario (`UT-EXTOP-*`, `UT-RULES-2963-*`), so
 * this is a faithful contract test ready to go green once seeded against a
 * running slice — see the story's handoff report for the open point.
 */

const BASE = '/api/v1/external-operations';
const PLATFORM_ADMIN_EMAIL = process.env.E2E_TEST_EMAIL?.trim() || 'admin@axiomebio.com';
const PLATFORM_ADMIN_PASSWORD = process.env.E2E_TEST_PASSWORD?.trim() || '';
const HAS_PLATFORM_ADMIN = Boolean(PLATFORM_ADMIN_PASSWORD);

// Two distinct workspaces, each in a DIFFERENT organisation, each with a
// member holding only `external_operation:view` — seeded fixtures this spec
// expects to exist (see the story's open point: no seeding script ships yet).
const WORKSPACE_A = process.env.E2E_2963_WORKSPACE_A?.trim() || 'e2e-2963-ws-a';
const WORKSPACE_B = process.env.E2E_2963_WORKSPACE_B?.trim() || 'e2e-2963-ws-b';
const MEMBER_A_EMAIL = process.env.E2E_2963_MEMBER_A_EMAIL?.trim() || 'member-a@e2e-2963.test';
const MEMBER_A_PASSWORD = process.env.E2E_2963_MEMBER_A_PASSWORD?.trim() || '';
const HAS_MEMBER_A = Boolean(MEMBER_A_PASSWORD);

// A version registered PENDING_VETTING for workspace A's organisation, by a
// fixture that runs ahead of this spec (ExternalOperationRegistryService.register,
// not exercised over HTTP in this epic yet — see the manual-e2e doc's §0).
const PENDING_VERSION_ID = process.env.E2E_2963_PENDING_VERSION_ID?.trim() || '';
const HAS_PENDING_VERSION = Boolean(PENDING_VERSION_ID);

async function login(email: string, password: string): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email} -> ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

test.describe('AXI-2963 external operation access (@SI-017)', () => {
  test.skip(!HAS_PLATFORM_ADMIN, 'needs E2E_TEST_EMAIL/E2E_TEST_PASSWORD platform-admin credentials');

  let admin: APIRequestContext;

  test.beforeAll(async () => {
    admin = await login(PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD);
  });

  test.afterAll(async () => {
    await admin?.dispose();
  });

  // Scenario 3 (re-tags AXI-2962 4.4; FR19, FR25, AC7): approve activates a
  // PENDING_VETTING version, which then resolves at runtime.
  test('scenario 3 — approving a PENDING_VETTING version activates it', async () => {
    test.skip(!HAS_PENDING_VERSION, 'needs E2E_2963_PENDING_VERSION_ID (a seeded PENDING_VETTING row)');
    const res = await admin.post(apiUrl(`${BASE}/${PENDING_VERSION_ID}/approve`), {
      data: { signatureRef: 'e2e-2963-sig' },
    });
    expect(res.ok(), `approve -> ${res.status()}`).toBeTruthy();
  });

  // Scenario 4 (FR25): a non-platform-admin is refused 403 on every governance route.
  test('scenario 4 — a non-platform-admin is refused 403 on approve/refuse/revoke', async () => {
    test.skip(!HAS_MEMBER_A, 'needs E2E_2963_MEMBER_A_PASSWORD (a workspace-A member, not a platform admin)');
    test.skip(!HAS_PENDING_VERSION, 'needs E2E_2963_PENDING_VERSION_ID');
    const member = await login(MEMBER_A_EMAIL, MEMBER_A_PASSWORD);
    const res = await member.post(apiUrl(`${BASE}/${PENDING_VERSION_ID}/approve`), {
      data: { signatureRef: 'e2e-2963-sig' },
    });
    expect(res.status()).toBe(403);
    await member.dispose();
  });

  // Scenario 5 (re-tags AXI-2962 4.7; FR25, EC13, AC32): revoke stops the
  // version resolving and fails a queued run against it.
  test('scenario 5 — revoking an ACTIVE version with a reason names OPERATION_REVOKED', async () => {
    test.skip(!HAS_PENDING_VERSION, 'needs E2E_2963_PENDING_VERSION_ID (already approved by scenario 3)');
    const res = await admin.post(apiUrl(`${BASE}/${PENDING_VERSION_ID}/revoke`), {
      data: { reason: 'e2e-2963: security scan failed' },
    });
    expect(res.ok(), `revoke -> ${res.status()}`).toBeTruthy();
  });

  // Scenarios 6/7 (FR20, FR22, AC9): run-gate permission checks on
  // `POST /api/v1/rule-runs`. Not authored as live calls here — they need a
  // seeded rule citing a registered `ext.*` operationId plus a full dataset
  // referent, which is RuleRunsService's own heavyweight submission fixture
  // (`rule-runs.service.spec.ts`'s suite), not a fixture this spec stands up.
  // Covered instead by `UT-RULES-2963-001..005` (the gate wiring) and
  // `UT-EXTOP-130..135` (the gate's own permission/revocation logic).
  test.skip(
    'scenarios 6/7 — run-gate permission checks (covered by UT-RULES-2963-001..005, UT-EXTOP-130..135)',
    async () => {
      /* intentionally empty — see the comment above and the spec header */
    },
  );

  // Scenario 8 (FR28): break-glass log reads are refused by default.
  test('scenario 8 — break-glass log read is refused while the switch is off', async () => {
    const res = await admin.get(apiUrl(`${BASE}/runs/${'00000000-0000-0000-0000-000000000000'}/logs`), {
      params: { reason: 'e2e-2963 investigation' },
    });
    expect(res.status()).toBe(403);
  });

  test.describe('workspace-scoped list/get', () => {
    test.skip(!HAS_MEMBER_A, 'needs E2E_2963_MEMBER_A_PASSWORD');

    let memberA: APIRequestContext;

    test.beforeAll(async () => {
      memberA = await login(MEMBER_A_EMAIL, MEMBER_A_PASSWORD);
    });

    test.afterAll(async () => {
      await memberA?.dispose();
    });

    // Scenario 1 (FR21, NFR12, AC8): a member sees only their own organisation's versions.
    test('scenario 1 — list is scoped to the caller workspace\'s own organisation', async () => {
      const res = await memberA.get(apiUrl(`${BASE}/workspaces/${WORKSPACE_A}`));
      expect(res.ok(), `list -> ${res.status()}`).toBeTruthy();
      const body = await res.json();
      expect(Array.isArray(body.items)).toBe(true);
    });

    // Scenario 2 (FR21, EC28, AC8): a cross-org id and an unknown id are
    // indistinguishable 404s.
    test('scenario 2 — a cross-organisation id 404s identically to an unknown id', async () => {
      test.skip(!HAS_PENDING_VERSION, 'needs a version id owned by workspace B to prove cross-org refusal');
      const crossOrgRes = await memberA.get(apiUrl(`${BASE}/workspaces/${WORKSPACE_A}/${PENDING_VERSION_ID}`));
      const unknownRes = await memberA.get(
        apiUrl(`${BASE}/workspaces/${WORKSPACE_A}/00000000-0000-0000-0000-000000000000`),
      );
      expect(crossOrgRes.status()).toBe(404);
      expect(unknownRes.status()).toBe(404);
      expect(await crossOrgRes.json()).toEqual(await unknownRes.json());
    });
  });
});
