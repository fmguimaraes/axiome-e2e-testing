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
 * AXI-2720 (epic AXI-2716, FR28/FR35) — audit and event-store reads confined to
 * the caller's tenancy, plus a named, audited admin path for genuine cross-tenant
 * reads. Manual-e2e: `axiome-docs/manual-e2e/AXI-2716-Tenant-Segregation-Phase-1b.md`
 * § AXI-2720.
 *
 * API level, self-contained: a platform admin provisions two fresh organizations
 * + workspaces + a tenant-A member through the public API.
 *
 * Scope note (NFR6/AC15 pattern, same as AXI-2717's own section): this spec
 * proves the DRY-RUN-MODE observable behaviour of the ADMIN checks (fires and
 * is logged, request still succeeds — "legitimate access survives"), the
 * PRE-EXISTING always-enforced cross-tenant membership refusal (FR35/AC13),
 * and the non-admin no-workspaceId chain verification refused in every mode
 * (review-gate fix — outside NFR6's dry-run clause, zero legitimate callers). The `enforce`-mode
 * flip itself needs `TENANCY_CHECK_MODE_<ID>=enforce` set on the SERVER
 * process, which this harness does not control; that half is proven at the
 * unit level with a real `TenancyDryRunGate` + stubbed mode resolver
 * (`axiome-back/UT.md` — `UT-GW-272012`..`272016`).
 */

const PASSWORD = 'E2eUser!23';

let admin: APIRequestContext;
let adminId: string;
let orgA: string;
let orgB: string;
let wsA: string;
let wsB: string;
let userA: { id: string; email: string };
let asUserA: APIRequestContext;

async function loginAs(email: string, password: string): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  admin = await roleContext('admin');
  adminId = await whoAmI(admin);
  orgA = await createOrganization(admin, adminId);
  orgB = await createOrganization(admin, adminId);
  wsA = await createWorkspace(admin, orgA, adminId);
  wsB = await createWorkspace(admin, orgB, adminId);
  userA = await createUserInOrg(admin, orgA);
  await send(admin, 'post', `/api/v1/workspaces/${wsA}/members`, {
    userId: userA.id,
    organizationId: orgA,
    role: 'viewer',
  });
  asUserA = await loginAs(userA.email, PASSWORD);
});

test.afterAll(async () => {
  await Promise.all([admin?.dispose(), asUserA?.dispose()]);
});

test('AXI-2720 FR35 AC13 — tenant A reading tenant B workspace chain by id is refused @SI-012 @SI-010', async () => {
  // Act — the cross-tenant negative test: A's member names B's workspace explicitly.
  const res = await attempt(asUserA, 'get', `/api/v1/audit-logs/verify?workspaceId=${wsB}`);

  // Assert — pre-existing membership check (unaffected by this story's dry-run checks).
  expect(res.status).toBe(404);
});

test('AXI-2720 FR35 AC13 — tenant A reading tenant B export by id is refused @SI-012 @SI-010', async () => {
  const res = await attempt(asUserA, 'get', `/api/v1/audit-logs/export?workspaceId=${wsB}`);
  expect(res.status).toBe(404);
});

test('AXI-2720 FR28 FR35 — a non-admin verifying with no workspaceId is refused 403 in every mode @SI-012 @SI-010', async () => {
  // Review-gate fix: a pre-existing all-tenant leak with zero legitimate
  // callers, so it is refused outright (not dry-run) — the outcome does not
  // depend on any TENANCY_CHECK_MODE_* value. Never forwarded as "all tenants".
  const res = await attempt(asUserA, 'get', '/api/v1/audit-logs/verify');
  expect(res.status).toBe(403);
  expect(res.body).not.toHaveProperty('valid');
});

test('AXI-2720 FR28 — a non-admin verifying their OWN workspace chain still succeeds @SI-012 @SI-010', async () => {
  const res = await attempt(asUserA, 'get', `/api/v1/audit-logs/verify?workspaceId=${wsA}`);
  expect(res.status).toBe(200);
  expect(res.body).toHaveProperty('valid');
});

test('AXI-2720 FR28 bullet 3 — the named admin cross-tenant audit-log path is admin-only and works @SI-012 @SI-010', async () => {
  // Act — a non-admin is refused.
  const denied = await attempt(asUserA, 'get', '/api/v1/audit-logs/admin/cross-tenant');
  expect(denied.status).toBe(403);

  // Act — the admin succeeds.
  const allowed = await send(admin, 'get', '/api/v1/audit-logs/admin/cross-tenant');
  expect(allowed).toHaveProperty('logs');
});

test('AXI-2720 FR28 bullet 3 — the named admin cross-tenant verify path is admin-only and works @SI-012 @SI-010', async () => {
  const denied = await attempt(asUserA, 'get', '/api/v1/audit-logs/admin/cross-tenant/verify');
  expect(denied.status).toBe(403);

  const allowed = await send(admin, 'get', '/api/v1/audit-logs/admin/cross-tenant/verify');
  expect(allowed).toHaveProperty('valid');
});

test('AXI-2720 FR28 bullet 3 — the named admin cross-tenant organization audit-log path is admin-only and works @SI-013 @SI-010', async () => {
  const denied = await attempt(asUserA, 'get', '/api/v1/organizations/audit-logs/admin/cross-tenant');
  expect(denied.status).toBe(403);

  const allowed = await send(admin, 'get', '/api/v1/organizations/audit-logs/admin/cross-tenant');
  expect(allowed).toHaveProperty('data');
});
