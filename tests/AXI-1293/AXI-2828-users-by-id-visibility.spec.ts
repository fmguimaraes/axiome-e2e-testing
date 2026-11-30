import { execFileSync } from 'node:child_process';
import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';
import {
  roleContext,
  attempt,
  createOrganization,
  createUserInOrg,
  whoAmI,
} from '../AXI-1425/collaboration-fixtures';

/**
 * AXI-2828 (epic AXI-1293 — FR32, FR35, residual R10) — the six by-id user routes answer only
 * for a target the caller can SEE (self, a shared organization or workspace, or the platform
 * admin); anyone else gets the 404 of a miss. Clear-ownership additionally needs admin authority
 * over `:orgId`, which must be owned by `:id`. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-1293-Tenant-Segregation-Phase-3.md` § AXI-2828.
 *
 * API level, self-contained (the AXI-2832 shape): a platform admin provisions two organizations
 * and three plain users through the public API.
 *
 * Both checks roll out through the dry-run gate (NFR6). This spec asserts the ENFORCED contract,
 * so the stack under test must run the gateway with
 *   TENANCY_CHECK_MODE_USER_BY_ID_VISIBILITY=enforce
 *   TENANCY_CHECK_MODE_USER_CLEAR_OWNERSHIP_AUTHORITY=enforce
 * Against a dry_run gateway (the default) the S2 refusals are admitted — that red is the mode,
 * not a flake. Never point this at prod.
 *
 * Organization ownership (`organizations.owner_id`) has NO API writer — it exists only on legacy
 * rows — so the one positive clear-ownership test seeds it directly in the throwaway stack's
 * Postgres (`AXI2828_PG_CONTAINER` = the container name). Without it that test is skipped, and
 * the run is then NOT a full pass.
 */

const PASSWORD = 'E2eUser!23';
const NOT_FOUND_USER = 'User not found';
const NOT_FOUND_ORG = 'Organization not found';
const PG_CONTAINER = process.env.AXI2828_PG_CONTAINER?.trim();

const READS = [
  (id: string) => `/api/v1/users/extended/${id}`,
  (id: string) => `/api/v1/users/${id}/login-history`,
  (id: string) => `/api/v1/users/${id}/roles`,
  (id: string) => `/api/v1/users/${id}/teams`,
  (id: string) => `/api/v1/users/${id}/organizations/owned`,
];
const clearPath = (userId: string, orgId: string) =>
  `/api/v1/users/${userId}/organizations/${orgId}/clear-ownership`;

let admin: APIRequestContext;
let memberA1: APIRequestContext;
let memberB: APIRequestContext;
let orgA: string;
let a1: { id: string; email: string };
let a2: { id: string; email: string };
let b: { id: string; email: string };

async function loginAs(email: string): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password: PASSWORD } });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

/** Status + the refusal's message, the part of the body the check controls. */
function shape(res: { status: number; body: any }): string {
  return JSON.stringify({ status: res.status, message: res.body?.message });
}

function seedOwner(organizationId: string, ownerId: string): void {
  const sql = `UPDATE organization_svc.organizations SET owner_id = '${ownerId}' WHERE id = '${organizationId}'`;
  execFileSync('docker', ['exec', PG_CONTAINER!, 'psql', '-U', 'axiome', '-d', 'axiome', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  admin = await roleContext('admin');
  const adminId = await whoAmI(admin);
  orgA = await createOrganization(admin, adminId);
  const orgB = await createOrganization(admin, adminId);
  a1 = await createUserInOrg(admin, orgA);
  a2 = await createUserInOrg(admin, orgA);
  b = await createUserInOrg(admin, orgB);
  memberA1 = await loginAs(a1.email);
  memberB = await loginAs(b.email);
});

test.afterAll(async () => {
  await Promise.all([admin?.dispose(), memberA1?.dispose(), memberB?.dispose()]);
});

test.describe('AXI-2828 S1 — a caller who can see the target is never denied @SI-010', () => {
  test('AC1 — a same-organization member reads a colleague on all five by-id reads @SI-010', async () => {
    for (const path of READS) {
      const res = await attempt(memberA1, 'get', path(a2.id));
      expect(res.status, path(a2.id)).toBe(200);
    }
  });

  test('AC1 — a member reads their OWN record on all five by-id reads @SI-010', async () => {
    for (const path of READS) {
      const res = await attempt(memberB, 'get', path(b.id));
      expect(res.status, path(b.id)).toBe(200);
    }
  });

  test('AC1 — the platform admin reads a user of any organization @SI-010', async () => {
    for (const path of READS) {
      const res = await attempt(admin, 'get', path(b.id));
      expect(res.status, path(b.id)).toBe(200);
    }
  });

  test('AC1 — the list and the by-id routes agree: every user A1 lists is readable by id @SI-010', async () => {
    const list = await attempt(memberA1, 'get', '/api/v1/users/extended/list?page=1&limit=100');
    expect(list.status).toBe(200);
    const ids: string[] = (list.body?.data ?? []).map((u: any) => String(u.id));
    expect(ids).toEqual(expect.arrayContaining([a1.id, a2.id]));
    expect(ids).not.toContain(b.id);
    for (const id of ids) {
      expect((await attempt(memberA1, 'get', `/api/v1/users/extended/${id}`)).status, id).toBe(200);
    }
  });
});

test.describe('AXI-2828 S2 — a cross-organization caller gets the 404 of a miss @SI-010', () => {
  test('AC2 — a member of another organization is refused 404 on all five by-id reads @SI-010', async () => {
    for (const path of READS) {
      const res = await attempt(memberB, 'get', path(a2.id));
      expect(res.status, path(a2.id)).toBe(404);
      expect(res.body?.message, path(a2.id)).toBe(NOT_FOUND_USER);
    }
  });

  test('AC2 — the refusal is identical to a miss on a user id that does not exist @SI-010', async () => {
    const missing = crypto.randomUUID();
    for (const path of READS) {
      const refused = await attempt(memberB, 'get', path(a2.id));
      const miss = await attempt(memberB, 'get', path(missing));
      expect(shape(refused), path(a2.id)).toBe(shape(miss));
    }
  });

  test('AC2 AC3 — a cross-organization clear-ownership is refused 404 and changes nothing @SI-010', async () => {
    const res = await attempt(memberB, 'post', clearPath(a2.id, orgA));
    expect(res.status).toBe(404);
    expect(res.body?.message).toBe(NOT_FOUND_USER);
  });
});

test.describe('AXI-2828 S3 — clear-ownership needs admin authority over an org :id owns @SI-010', () => {
  test('AC3 — a same-organization member with no admin authority is refused 404 @SI-010', async () => {
    const res = await attempt(memberA1, 'post', clearPath(a2.id, orgA));
    expect(res.status).toBe(404);
    expect(res.body?.message).toBe(NOT_FOUND_ORG);
  });

  test('AC3 — even the platform admin cannot clear an org the :id user does not own @SI-010', async () => {
    const res = await attempt(admin, 'post', clearPath(b.id, orgA));
    expect(res.status).toBe(404);
    expect(res.body?.message).toBe(NOT_FOUND_ORG);
  });

  test('AC3 — the platform admin clears an org the :id user owns; it leaves their owned list @SI-010', async () => {
    test.skip(!PG_CONTAINER, 'organization ownership has no API writer — set AXI2828_PG_CONTAINER to seed it');
    seedOwner(orgA, a2.id);
    const owned = await attempt(admin, 'get', `/api/v1/users/${a2.id}/organizations/owned`);
    expect(owned.body.map((o: any) => o.id)).toContain(orgA);
    // A1 sees A2 but holds no authority over orgA — still refused with ownership in place.
    expect((await attempt(memberA1, 'post', clearPath(a2.id, orgA))).status).toBe(404);

    const res = await attempt(admin, 'post', clearPath(a2.id, orgA));

    expect(res.status).toBeLessThan(300);
    const after = await attempt(admin, 'get', `/api/v1/users/${a2.id}/organizations/owned`);
    expect(after.body.map((o: any) => o.id)).not.toContain(orgA);
  });
});
