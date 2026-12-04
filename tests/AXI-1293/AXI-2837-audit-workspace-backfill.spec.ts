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
 * AXI-2837 (epic AXI-1293 — residual R16). Historical audit rows with a null
 * `workspaceId` are stamped with the platform scope `__platform__` plus a
 * `workspaceScopeBackfill` marker by event-service at BOOT, before any
 * listener starts; the column is then required. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-1293-Tenant-Segregation-Phase-3.md` § AXI-2837.
 *
 * PRECONDITION (harness, not this spec — no API can write a null-scope row,
 * DEF-6 closed the only writer): before event-service boots, the shared
 * store's `audit_logs` holds two legacy rows of resource
 * `axi2837_legacy_seed` — `resourceId` `legacy-null` (`workspace_id: null`)
 * and `legacy-missing` (no `workspace_id` field) — chained and hashed over a
 * null scope, as a pre-AXI-1289 writer stored them. The manual-e2e section
 * has the exact seed. Never point this at prod or the shared demo DB.
 */

const PASSWORD = 'E2eUser!23';
const SEED_RESOURCE = 'axi2837_legacy_seed';
const PLATFORM_SCOPE = '__platform__';
const BACKFILL_RULE = 'platform_scope_not_derivable';

let admin: APIRequestContext;
let member: APIRequestContext;
let memberWorkspace: string;

async function loginAs(email: string, password: string): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

/** Admin-only cross-tenant read (AXI-2720), filtered server-side to the seeded resource. */
async function seededRows(): Promise<any[]> {
  const qs = new URLSearchParams({ resource: SEED_RESOURCE, limit: '100' }).toString();
  const res = await send(admin, 'get', `/api/v1/audit-logs/admin/cross-tenant?${qs}`);
  return res.logs ?? [];
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  admin = await roleContext('admin');
  const adminId = await whoAmI(admin);
  const org = await createOrganization(admin, adminId);
  memberWorkspace = await createWorkspace(admin, org, adminId);
  const user = await createUserInOrg(admin, org);
  await send(admin, 'post', `/api/v1/workspaces/${memberWorkspace}/members`, {
    userId: user.id,
    organizationId: org,
    role: 'editor',
  });
  member = await loginAs(user.email, PASSWORD);
});

test.afterAll(async () => {
  await Promise.all([admin?.dispose(), member?.dispose()]);
});

test.describe('AXI-2837 S1 — legacy null-scope rows are stamped platform scope with a marker (AC2, AC3) @SI-012', () => {
  test('AC2 — both legacy rows (null and missing scope) read back as __platform__ with the backfill marker @SI-012', async () => {
    const rows = await seededRows();

    expect(rows.length, 'precondition: the harness seeded 2 legacy rows before boot').toBe(2);
    expect(rows.map((r) => r.resourceId).sort()).toEqual(['legacy-missing', 'legacy-null']);
    for (const row of rows) {
      expect(row.workspaceId).toBe(PLATFORM_SCOPE);
      expect(row.workspaceScopeBackfill?.rule).toBe(BACKFILL_RULE);
      expect(row.workspaceScopeBackfill?.version).toBe(1);
      expect(Number.isNaN(Date.parse(row.workspaceScopeBackfill?.backfilledAt))).toBe(false);
    }
  });

  test('AC3 — no audit row served by the store has a null workspaceId @SI-012', async () => {
    const res = await send(admin, 'get', '/api/v1/audit-logs/admin/cross-tenant?limit=100');

    expect(res.total).toBeGreaterThanOrEqual(2);
    for (const row of res.logs) expect(row.workspaceId, `row ${row.id}`).toEqual(expect.any(String));
  });
});

test.describe('AXI-2837 S2 — the hash chain still verifies after the backfill (AC2) @SI-012', () => {
  test('AC2 — the cross-tenant chain, which includes the backfilled rows, verifies @SI-012', async () => {
    const result = await send(admin, 'get', '/api/v1/audit-logs/admin/cross-tenant/verify');

    expect(result.valid).toBe(true);
    expect(result.totalEntries).toBeGreaterThanOrEqual(2);
  });
});

test.describe('AXI-2837 S3 — platform-scoped rows stay out of every tenant read (AC2) @SI-012 @SI-010', () => {
  test('AC2 — a workspace member never sees the backfilled rows in their own audit read @SI-012 @SI-010', async () => {
    const qs = new URLSearchParams({ resource: SEED_RESOURCE, limit: '100' }).toString();
    const own = await send(member, 'get', `/api/v1/audit-logs?${qs}`);

    expect(own.logs ?? []).toEqual([]);
  });

  test('AC2 — a workspace member naming the platform scope is refused 404 @SI-012 @SI-010', async () => {
    const res = await attempt(member, 'get', `/api/v1/audit-logs?workspaceId=${PLATFORM_SCOPE}`);

    expect(res.status).toBe(404);
  });
});
