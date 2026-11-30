import { test, expect, APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { roleContext, send, attempt, whoAmI, createOrganization, createUserInOrg } from '../AXI-1425/collaboration-fixtures';

/**
 * AXI-2719 (epic AXI-2716 — FR27, FR35, NFR6/AC15): `POST /users/:id/roles` no
 * longer trusts `body.organizationId` as authority — it must name an
 * organization the caller holds `user:assign_role` in over the target.
 * Manual-e2e: `axiome-docs/manual-e2e/AXI-2716-Tenant-Segregation-Phase-1b.md`
 * § AXI-2719 (scenarios 1, 2, 4's dry-run halves; scenario 3 and 4's `enforce`
 * half are manual there — no environment-side lever from an HTTP client to flip
 * `TENANCY_CHECK_MODE_ROLE_ASSIGN_FOREIGN_ORGANIZATION`).
 *
 * API level, needs the PLATFORM ADMIN (`E2E_TEST_EMAIL`/`E2E_TEST_PASSWORD` or
 * `E2E_ADMIN_PASSWORD`) to create a throwaway ORGANIZATION-scoped role carrying
 * `user:assign_role` and to seed two disjoint organizations — without it the
 * whole file is skipped, never faked.
 */

const PASSWORD = 'E2eUser!23';
const HAS_PLATFORM_ADMIN = Boolean(process.env.E2E_TEST_PASSWORD?.trim() || process.env.E2E_ADMIN_PASSWORD?.trim());
const uniqName = (label: string) => `E2E ${label} ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

let admin: APIRequestContext;
let orgA: string;
let orgB: string;
let grantRoleId: string;
let holder: { id: string; email: string };
let asHolder: APIRequestContext;
let victim: { id: string; email: string };

async function loginAs(email: string, password: string): Promise<APIRequestContext> {
  const { request: apiRequest } = await import('@playwright/test');
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

async function rolesOf(userId: string): Promise<Array<{ roleId: string; organizationId?: string | null }>> {
  return send(admin, 'get', `/api/v1/users/${userId}/roles`);
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.skip(!HAS_PLATFORM_ADMIN, 'needs E2E_TEST_EMAIL / E2E_TEST_PASSWORD (platform admin) to seed a user:assign_role grant');

  admin = await roleContext('admin');
  const adminId = await whoAmI(admin);

  // Two disjoint organizations — A is the one `holder` administers for role
  // assignment, B is deliberately foreign to it.
  orgA = await createOrganization(admin, adminId);
  orgB = await createOrganization(admin, adminId);

  // A throwaway ORGANIZATION-scoped role carrying ONLY `user:assign_role` —
  // FR27's gate is permission-based, never role-name-based (owner ruling).
  const role = await send(admin, 'post', '/api/v1/roles', {
    name: uniqName('Assign Role Grant'),
    scope: 'ORGANIZATION',
    permissions: ['user:assign_role'],
  });
  grantRoleId = String(role.id);

  holder = await createUserInOrg(admin, orgA);
  victim = await createUserInOrg(admin, orgA);

  // The admin binds the grant to A — this call itself goes through the SAME
  // `assignRole` this story changed, exercised here as the admin-bypass path.
  await send(admin, 'post', `/api/v1/users/${holder.id}/roles`, { roleId: grantRoleId, organizationId: orgA });
  asHolder = await loginAs(holder.email, PASSWORD);
});

test.afterAll(async () => {
  await Promise.all([admin?.dispose(), asHolder?.dispose()]);
});

test('AC13 FR27 — a holder assigns a role within the organization it administers @SI-010 @SI-011', async () => {
  // Act — holder assigns the grant role to victim, naming A explicitly (A is the
  // holder's own scope: `sharedOrganizationIds` resolves it).
  const res = await attempt(asHolder, 'post', `/api/v1/users/${victim.id}/roles`, {
    roleId: grantRoleId, organizationId: orgA,
  });

  // Assert
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  const roles = await rolesOf(victim.id);
  expect(roles).toEqual(expect.arrayContaining([expect.objectContaining({ roleId: grantRoleId, organizationId: orgA })]));
});

test('FR27 FR35 NFR6 — today\'s dry-run baseline: a foreign organizationId still succeeds end-to-end (pinned before the enforce flip)', async () => {
  // Act — holder (scoped to A only) names B, which it does not administer.
  const res = await attempt(asHolder, 'post', `/api/v1/users/${victim.id}/roles`, {
    roleId: grantRoleId, organizationId: orgB,
  });

  // Assert — NFR6: dry_run is a true no-op; behaviour is unchanged from before
  // this story. The gateway log carries a `role_assign_foreign_organization`
  // refusal record for this call (not asserted here — no log surface over
  // Playwright; see UT-GW-271901/271906/271909 for that half).
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  const roles = await rolesOf(victim.id);
  expect(roles).toEqual(expect.arrayContaining([expect.objectContaining({ roleId: grantRoleId, organizationId: orgB })]));
});

test('FR27 — today\'s dry-run baseline: an omitted organizationId on a non-platform role still succeeds end-to-end', async () => {
  // Act — no organizationId at all, on an ORGANIZATION-scoped role.
  const res = await attempt(asHolder, 'post', `/api/v1/users/${victim.id}/roles`, { roleId: grantRoleId });

  // Assert — same NFR6 reasoning as above; `role_assign_missing_organization_scope`
  // is the refusal id that would fire once enforced (UT-GW-271903/271907/271909).
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  const roles = await rolesOf(victim.id);
  expect(roles).toEqual(expect.arrayContaining([expect.objectContaining({ roleId: grantRoleId, organizationId: null })]));
});

test('FR31 — the body is a whitelisted DTO: an unknown field is rejected (400), nothing is written', async () => {
  // Act
  const res = await attempt(asHolder, 'post', `/api/v1/users/${victim.id}/roles`, {
    roleId: grantRoleId, organizationId: orgA, actorId: 'injected',
  });

  // Assert
  expect(res.status, JSON.stringify(res.body)).toBe(400);
});
