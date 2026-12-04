import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';
import {
  roleContext,
  send,
  attempt,
  whoAmI,
  createOrganization,
  createUserInOrg,
  createWorkspace,
} from '../AXI-1425/collaboration-fixtures';

/**
 * AXI-2836 (epic AXI-1293 — HDS G10, residual R18). `WorkspaceGuard`'s
 * `workspace_membership` refusal (a caller's `X-Workspace-Id` header names a
 * workspace they are not a member of) now writes a DURABLE audit row through
 * the existing event-store audit mechanism, on top of the pre-existing
 * ephemeral `Logger.warn`. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-1293-Tenant-Segregation-Phase-3.md` § AXI-2836.
 *
 * API-only. A platform admin provisions two organizations/workspaces/members
 * (tenant A, tenant B); member A then sends `X-Workspace-Id: <wsB>` to a
 * workspace-scoped route it does not belong to, is refused 404, and the
 * refusal is confirmed durably recorded via the admin-only
 * `GET /audit-logs/admin/cross-tenant` route (AXI-2720).
 *
 * Needs a stack running AXI-2836's gateway + organization-service + event
 * service. Never point this at prod or the shared demo DB (it creates
 * organizations and users).
 */

const PASSWORD = 'E2eUser!23';
const AUDIT_RESOURCE = 'tenancy_refusal';
const AUDIT_ACTION = 'cross_tenant_access_refused';
const AUDIT_BURST_ACTION = 'cross_tenant_access_refused_burst';
const AUDIT_CHECK_ID = 'workspace_membership';
/** AXI-2836 round-2 N1 — the audit-logs controller's inline membership refusal. */
const AUDIT_LOG_MEMBERSHIP_CHECK_ID = 'audit_log_workspace_membership';
/** Default rate-limit window (`DEFAULT_REFUSAL_AUDIT_WINDOW_MS`) + slack for the timer and the async write. */
const BURST_FLUSH_WAIT_MS = 60_000 + 20_000;
/** How long the admin audit-log read is polled for the async durable write to land. */
const POLL_TIMEOUT_MS = 15_000;
const POLL_INTERVAL_MS = 500;

let admin: APIRequestContext;
let memberA: APIRequestContext;
let memberAId: string;
let memberB: APIRequestContext;
let memberBId: string;
const t: Record<string, string> = {};

async function loginAs(email: string, password: string): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

async function tenant(adminId: string, label: 'A' | 'B') {
  const org = await createOrganization(admin, adminId);
  const ws = await createWorkspace(admin, org, adminId);
  const user = await createUserInOrg(admin, org);
  await send(admin, 'post', `/api/v1/workspaces/${ws}/members`, { userId: user.id, organizationId: org, role: 'editor' });
  Object.assign(t, { [`org${label}`]: org, [`ws${label}`]: ws, [`user${label}`]: user.id });
  return { api: await loginAs(user.email, PASSWORD), userId: user.id };
}

/**
 * Admin-only cross-tenant audit read (AXI-2720). Review bounce B4 — this used
 * to read page 1 UNFILTERED and guess the response shape; both were latent
 * bugs:
 *  - unfiltered meant every call to THIS function (including the admin read
 *    itself, which is its own audited action) was mixed into the page-1
 *    window, so a late assertion could silently miss a row pushed off page 1.
 *  - `res.data ?? res.items ?? res` never matched the real gateway response
 *    (`audit-logs.controller.ts`'s `getAuditLogsCrossTenant` forwards
 *    event-service's `{ logs, total }` verbatim) — it happened to still find
 *    rows only because `res` itself is truthy and iterable-shaped enough for
 *    `.filter` not to throw, not because the shape was read correctly.
 *
 * Passes `action`/`resource`/`resourceId`/`userId` as real query params (the
 * route's own `GetAuditLogsQueryDto` supports all four), so the server does
 * the filtering and this helper reads the ACTUAL `{ logs, total }` shape.
 */
async function readRefusalAuditRows(userId: string, checkId: string, action = AUDIT_ACTION): Promise<any[]> {
  const qs = new URLSearchParams({
    action,
    resource: AUDIT_RESOURCE,
    resourceId: checkId,
    userId,
    limit: '100',
  }).toString();
  const res = await send(admin, 'get', `/api/v1/audit-logs/admin/cross-tenant?${qs}`);
  return res.logs ?? [];
}

async function pollForRefusalRow(
  userId: string,
  checkId: string,
  minCount = 1,
  action = AUDIT_ACTION,
  timeoutMs = POLL_TIMEOUT_MS,
): Promise<any[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const rows = await readRefusalAuditRows(userId, checkId, action);
    if (rows.length >= minCount || Date.now() > deadline) return rows;
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  admin = await roleContext('admin');
  const adminId = await whoAmI(admin);
  const a = await tenant(adminId, 'A');
  const b = await tenant(adminId, 'B');
  memberA = a.api;
  memberAId = a.userId;
  memberB = b.api;
  memberBId = b.userId;
});

test.afterAll(async () => {
  await Promise.all([admin?.dispose(), memberA?.dispose(), memberB?.dispose()]);
});

test.describe('AXI-2836 S1 — a refused cross-tenant attempt is durably audited (AC1, HDS G10) @SI-010 @SI-013', () => {
  test('AC1 — a workspace_membership refusal on a foreign workspace header is recorded durably @SI-010 @SI-013', async () => {
    const res = await attempt(memberA, 'get', '/api/v1/projects', undefined, { 'X-Workspace-Id': t.wsB });

    expect(res.status).toBe(404);

    const rows = await pollForRefusalRow(memberAId, AUDIT_CHECK_ID);
    expect(rows.length, 'exactly one immediate durable row names this actor + checkId').toBe(1);
    // Round-2 advisory 2 — assert the recorded FACTS, not a truthy fallback
    // chain (`resourceId` is always the check id, so a `?? resourceId`
    // fallback could never fail).
    const { changes } = rows[0];
    expect(rows[0].resourceId).toBe(AUDIT_CHECK_ID);
    expect(changes.firstTargetId, 'the target is the foreign workspace named in the header').toBe(t.wsB);
    expect(changes.distinctTargetIds).toEqual([t.wsB]);
    expect(changes.distinctTargetCount).toBe(1);
    expect(changes.route, 'the route folds in the HTTP method (bounce A2)').toMatch(/^GET \S*projects$/);
    expect(changes.totalInWindow).toBe(1);
  });
});

test.describe('AXI-2836 S2 — a burst of refusals is suppressed, not flooded (AC2) @SI-010 @SI-013', () => {
  test('AC2 — five rapid refusals from the same actor/route write exactly one immediate row @SI-010 @SI-013', async () => {
    // Review bounce B4 — S1 above already opened and left-open the
    // `(workspace_membership, memberA, <route>)` bucket inside the SAME 60s
    // rate-limit window. Reusing memberA/wsB here would land every one of
    // these five refusals in S1's already-open bucket, writing ZERO new
    // rows regardless of whether the rate-limit/aggregation logic is
    // correct — a vacuous pass. memberB probing wsA is a DIFFERENT actor
    // (the bucket key is `[checkId, actorUserId, route]`), so this opens
    // its own, fresh bucket and is a real assertion.
    const before = await readRefusalAuditRows(memberBId, AUDIT_CHECK_ID);

    const attempts = Array.from({ length: 5 }, () =>
      attempt(memberB, 'get', '/api/v1/projects', undefined, { 'X-Workspace-Id': t.wsA }),
    );
    const results = await Promise.all(attempts);
    for (const r of results) expect(r.status).toBe(404);

    // Round-2 advisory 3 — poll until the immediate row has landed (a
    // `<= 1` bound alone would also pass with ZERO rows, i.e. with the writer
    // unwired), then give any wrongly-unsuppressed extra writes time to land
    // and assert EXACTLY one — still well inside the 60s window, so this is
    // the within-window suppression half of AC2 (S4 asserts the burst row).
    await pollForRefusalRow(memberBId, AUDIT_CHECK_ID, before.length + 1);
    await new Promise((r) => setTimeout(r, 3_000));
    const after = await readRefusalAuditRows(memberBId, AUDIT_CHECK_ID);

    expect(after.length - before.length, 'a burst within the rate-limit window writes exactly one immediate row, never five').toBe(1);
  });
});

test.describe('AXI-2836 S3 — an audit-log read naming a foreign workspace is durably audited (AC1, round-2 N1) @SI-010', () => {
  test('AC1 — a non-member audit-log read is refused 404 and recorded under audit_log_workspace_membership @SI-010', async () => {
    // Before round 2 this inline membership refusal (audit-logs.controller.ts
    // validateMembership) threw a bare 404 without ever reaching the writer.
    const res = await attempt(memberA, 'get', `/api/v1/audit-logs?workspaceId=${t.wsB}`);

    expect(res.status).toBe(404);

    const rows = await pollForRefusalRow(memberAId, AUDIT_LOG_MEMBERSHIP_CHECK_ID);
    expect(rows.length, 'exactly one durable row for this actor + checkId').toBe(1);
    expect(rows[0].changes.firstTargetId).toBe(t.wsB);
    expect(rows[0].changes.route).toMatch(/^GET \S*audit-logs$/);
  });
});

test.describe('AXI-2836 S4 — the burst is summarized by ONE aggregate row when the window closes (AC2) @SI-010 @SI-013', () => {
  // Waits out the default 60s rate-limit window opened by S2's burst.
  test.describe.configure({ timeout: BURST_FLUSH_WAIT_MS + 30_000 });

  test('AC2 — S2\'s five refusals produce exactly one burst row with the full window total @SI-010 @SI-013', async () => {
    const rows = await pollForRefusalRow(memberBId, AUDIT_CHECK_ID, 1, AUDIT_BURST_ACTION, BURST_FLUSH_WAIT_MS);

    expect(rows.length, 'exactly one burst row for this actor + checkId').toBe(1);
    const { changes } = rows[0];
    expect(changes.totalInWindow, 'the FULL window total, including the immediate row\'s refusal').toBe(5);
    expect(changes.firstTargetId).toBe(t.wsA);
    expect(changes.distinctTargetIds).toEqual([t.wsA]);
    expect(changes.distinctTargetCount).toBe(1);
  });
});

