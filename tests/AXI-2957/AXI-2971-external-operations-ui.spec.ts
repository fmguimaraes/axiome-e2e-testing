import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';

/**
 * AXI-2971 (epic AXI-2957, I) — external operations UI for clients and
 * admins, with Funnel 13 events. FR75-83, FR88, FR90, FR97, FR105, FR110,
 * FR115, FR127, FR128/EC55; AC23, AC26, AC31, AC32; SI-031. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-2957-External-Image-Execution.md` § AXI-2971.
 *
 * AUTHORED, NOT RUN against a live stack. Every route under test
 * (`/external-operations/*`, `/external-operations/all`,
 * `/external-operations/flagged-for-mismatch`, `/external-operations/usage/*`,
 * `/tenant-storage/reencryption/*`) and every front page
 * (`/external-operations`, `/admin/external-operations*`,
 * `/admin/reencryption`) exist only on this story's unmerged branch — the
 * running local demo stack mounts the PRIMARY `axiome-back`/`axiome-front`
 * checkouts (main), not this worktree, so every one of these calls 404s
 * there today (same structural reason AXI-2963/AXI-2970/AXI-2981's specs in
 * this same doc give). Running `npx playwright test` against the demo stack
 * confirmed this: every non-`test.skip` assertion below fails with a 404,
 * not a real server verdict — recorded honestly as "authored, not run", not
 * `e2e-pass`. Once C2/K/G/J/M2/I's branches are merged, this spec runs for
 * real with no changes beyond seeding the env vars below.
 */

const BASE = '/api/v1/external-operations';
const PLATFORM_ADMIN_EMAIL = process.env.E2E_TEST_EMAIL?.trim() || 'admin@axiomebio.com';
const PLATFORM_ADMIN_PASSWORD = process.env.E2E_TEST_PASSWORD?.trim() || '';
const HAS_PLATFORM_ADMIN = Boolean(PLATFORM_ADMIN_PASSWORD);

// A workspace member with `external_operation:submit`/`:run`/`:view` but no
// platform-admin role — seeded fixture, same shape as AXI-2970's member fixture.
const MEMBER_EMAIL = process.env.E2E_2971_MEMBER_EMAIL?.trim() || 'member-a@e2e-2971.test';
const MEMBER_PASSWORD = process.env.E2E_2971_MEMBER_PASSWORD?.trim() || '';
const HAS_MEMBER = Boolean(MEMBER_PASSWORD);
const WORKSPACE_ID = process.env.E2E_2971_WORKSPACE_ID?.trim() || '';
const HAS_WORKSPACE = Boolean(WORKSPACE_ID);

// A PENDING_VETTING ext.* version the member just submitted — seeded by
// scenario 1 itself when the fixtures above are present.
let submittedId = '';

async function login(email: string, password: string): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email} -> ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

test.describe('AXI-2971 external operations UI — client submit/run/rerun (@SI-030)', () => {
  test.skip(!HAS_MEMBER || !HAS_WORKSPACE, 'needs E2E_2971_MEMBER_PASSWORD + E2E_2971_WORKSPACE_ID');

  let member: APIRequestContext;

  test.beforeAll(async () => {
    if (!HAS_MEMBER || !HAS_WORKSPACE) return;
    member = await login(MEMBER_EMAIL, MEMBER_PASSWORD);
  });

  test.afterAll(async () => {
    await member?.dispose();
  });

  // Scenario 1 (FR75, AC23): submit an image for vetting; the response is the
  // PENDING_VETTING record with a server-built operationId, never a client one.
  test('scenario 1 — submitting an image starts vetting (AC23)', async () => {
    const res = await member.post(
      apiUrl(`${BASE}/workspaces/${WORKSPACE_ID}/submit`),
      {
        data: {
          name: 'e2e-2971-probe',
          version: '1.0.0',
          manifest: { entrypoint: 'run.py' },
          imageDigest: 'sha256:' + '0'.repeat(64),
          baseImageVersion: 'python-3.11-slim',
          hostClassId: 'cpu-standard',
        },
      },
    );
    expect(res.ok(), `submit -> ${res.status()}`).toBeTruthy();
    const body = await res.json();
    expect(body.status).toBe('PENDING_VETTING');
    expect(body.operationId).toMatch(/^ext\./);
    submittedId = body.id;
  });

  // Scenario 2 (FR76): the client reads its own submission's per-stage
  // vetting report.
  test('scenario 2 — reading a submission shows its vetting report', async () => {
    test.skip(!submittedId, 'depends on scenario 1');
    const res = await member.get(
      apiUrl(`${BASE}/workspaces/${WORKSPACE_ID}/${submittedId}`),
    );
    expect(res.ok(), `get -> ${res.status()}`).toBeTruthy();
    const body = await res.json();
    expect(body.vettingReport).toBeTruthy();
    expect(Array.isArray(body.vettingReport.stages)).toBe(true);
  });

  // Scenario 3 (FR79, FR81, AC31): running and then cancelling an APPROVED
  // operation is covered at the unit level (UT-FE-EXTOP-9018..9020) — a live
  // run needs an APPROVED (not merely submitted) version, which this spec
  // does not advance to without the admin half below.
  test.skip(
    'scenario 3 — run then cancel an approved operation (covered by UT-FE-EXTOP-9018..9020)',
    async () => {
      /* intentionally empty — see the comment above */
    },
  );
});

test.describe('AXI-2971 external operations UI — admin governance, mismatches, usage, re-encryption (@SI-030, @SI-031)', () => {
  test.skip(!HAS_PLATFORM_ADMIN, 'needs E2E_TEST_EMAIL/E2E_TEST_PASSWORD platform-admin credentials');

  let admin: APIRequestContext;

  test.beforeAll(async () => {
    admin = await login(PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD);
  });

  test.afterAll(async () => {
    await admin?.dispose();
  });

  // Scenario 4 (FR25, FR77, AC26): the cross-organisation governance queue
  // and approve act. EC26/AC19 are enforced server-side
  // (`VettingApprovalGate`) — covered by UT-EXTOP-2971-010..016, not here.
  test('scenario 4 — the admin queue lists every organisation\'s submissions', async () => {
    const res = await admin.get(apiUrl(`${BASE}/all`));
    expect(res.ok(), `list-all -> ${res.status()}`).toBeTruthy();
    const body = await res.json();
    expect(Array.isArray(body.items)).toBe(true);
  });

  // Scenario 5 (FR88): the cross-organisation mismatch reader.
  test('scenario 5 — the mismatch reader lists every version flagged MISMATCH', async () => {
    const res = await admin.get(apiUrl(`${BASE}/flagged-for-mismatch`));
    expect(res.ok(), `flagged-for-mismatch -> ${res.status()}`).toBeTruthy();
    const body = await res.json();
    expect(Array.isArray(body.items)).toBe(true);
  });

  // Scenario 6 (SI-031, FR90): setting then reading back an organisation's
  // ext.* usage quota — this story's own admin UI caller of K's routes.
  test('scenario 6 — admin sets then reads an organisation\'s usage quota', async () => {
    test.skip(!HAS_WORKSPACE, 'needs E2E_2971_WORKSPACE_ID (reused as the organisation id fixture)');
    const setRes = await admin.put(apiUrl(`${BASE}/usage/quotas/${WORKSPACE_ID}`), {
      data: { maxConcurrentRuns: 4 },
    });
    expect(setRes.ok(), `set quota -> ${setRes.status()}`).toBeTruthy();
    const getRes = await admin.get(apiUrl(`${BASE}/usage/quotas/${WORKSPACE_ID}`));
    expect(getRes.ok(), `get quota -> ${getRes.status()}`).toBeTruthy();
    const body = await getRes.json();
    expect(body.maxConcurrentRuns).toBe(4);
  });

  // Scenario 7 (SI-031, FR127): the re-encryption admin surface M2 deferred
  // here — status read is the thinnest call; retry/remove-key are
  // destructive and covered instead by UT-EXTOP-2971-017..020.
  test('scenario 7 — admin reads an organisation\'s conversion job status', async () => {
    test.skip(!HAS_WORKSPACE, 'needs E2E_2971_WORKSPACE_ID (reused as the organisation id fixture)');
    const res = await admin.get(apiUrl(`/api/v1/tenant-storage/reencryption/${WORKSPACE_ID}/status`));
    expect(res.ok(), `status -> ${res.status()}`).toBeTruthy();
    expect(Array.isArray(await res.json())).toBe(true);
  });

  // Scenario 8 (FR90/FR127 — platform governance): a non-platform-admin is
  // refused 403 on both admin surfaces this story adds.
  test('scenario 8 — a non-platform-admin is refused 403 on the admin queue and re-encryption status', async () => {
    test.skip(!HAS_MEMBER, 'needs E2E_2971_MEMBER_PASSWORD (a workspace member, not a platform admin)');
    test.skip(!HAS_WORKSPACE, 'needs E2E_2971_WORKSPACE_ID');
    const member = await login(MEMBER_EMAIL, MEMBER_PASSWORD);

    const queueRes = await member.get(apiUrl(`${BASE}/all`));
    expect(queueRes.status()).toBe(403);

    const statusRes = await member.get(
      apiUrl(`/api/v1/tenant-storage/reencryption/${WORKSPACE_ID}/status`),
    );
    expect(statusRes.status()).toBe(403);

    await member.dispose();
  });
});
