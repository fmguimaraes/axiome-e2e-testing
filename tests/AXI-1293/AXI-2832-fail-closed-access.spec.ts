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
 * AXI-2832 (epic AXI-1293 — FR38/AC16, residual R12) — the graph and provenance
 * access checks fail CLOSED on an owner they cannot resolve, and the platform-admin
 * bypass is the exact `ADMIN` only. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-1293-Tenant-Segregation-Phase-3.md` § AXI-2832.
 *
 * API level, self-contained (the AXI-2720 shape): a platform admin provisions one
 * organization + workspace + a plain member (platform role `USER`) through the
 * public API. Read-only GETs after setup.
 *
 * What is NOT here, and where it is proven instead: a REAL foreign entity staying
 * 403 and a member still reading their OWN dataset need an uploaded dataset — the
 * organization-service live-DB spec `graph/__livedb__/fail-closed-access.livedb-spec.ts`
 * (UT-GRAPH-283242/283243) proves both against real rows.
 *
 * Needs a stack running AXI-2832's organization-service. Against an older build the
 * S1 tests fail (the orphan is admitted 200) — that red is the defect, not a flake.
 * Never point this at prod.
 */

const PASSWORD = 'E2eUser!23';
const ORPHAN = '00000000-0000-4000-8000-000000000000';
const NOT_FOUND = 'Entity not found';

let admin: APIRequestContext;
let member: APIRequestContext;
let wsA: string;

async function loginAs(email: string, password: string): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

/** Status + the refusal's message, the part of the body the guard controls. */
function refusalShape(res: { status: number; body: any }): string {
  return JSON.stringify({ status: res.status, message: res.body?.message });
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  admin = await roleContext('admin');
  const adminId = await whoAmI(admin);
  const orgA = await createOrganization(admin, adminId);
  wsA = await createWorkspace(admin, orgA, adminId);
  const userA = await createUserInOrg(admin, orgA);
  await send(admin, 'post', `/api/v1/workspaces/${wsA}/members`, {
    userId: userA.id,
    organizationId: orgA,
    role: 'admin', // the WORKSPACE role spelled like the old lowercase check — must not bypass
  });
  member = await loginAs(userA.email, PASSWORD);
});

test.afterAll(async () => {
  await Promise.all([admin?.dispose(), member?.dispose()]);
});

test.describe('AXI-2832 S1 — an unresolvable owner is refused 404, byte-identical @SI-016', () => {
  test('AXI-2832 AC1 AC3 — an orphan SavedView id is refused to a member (was: 200 empty edges) @SI-016', async () => {
    const res = await attempt(member, 'get', `/api/v1/graph/edges/SavedView/${ORPHAN}`);
    expect(res.status).toBe(404);
    expect(res.body?.message).toBe(NOT_FOUND);
  });

  test('AXI-2832 AC1 — an entity type with no owner resolver is refused (was: its edges returned) @SI-016', async () => {
    const res = await attempt(member, 'get', `/api/v1/graph/edges/RuleRunResult/${ORPHAN}`);
    expect(res.status).toBe(404);
  });

  test('AXI-2832 AC1 — an Object.prototype key as entity type is the same 404, never a 403/500 @SI-016', async () => {
    const res = await attempt(member, 'get', `/api/v1/graph/edges/constructor/${wsA}`);
    expect(res.status).toBe(404);
  });

  test('AXI-2832 AC1 AC3 — an orphan ChartArtifact lineage is refused @SI-016', async () => {
    const res = await attempt(member, 'get', `/api/v1/graph/lineage/ChartArtifact/${ORPHAN}`);
    expect(res.status).toBe(404);
  });

  test('AXI-2832 AC1 — an orphan provenance scope is refused, not checked against the supplied workspace @SI-016', async () => {
    const res = await attempt(
      member,
      'get',
      `/api/v1/workflows/provenance/stamp?workspaceId=${wsA}&scopeType=dataset_version&scopeId=${ORPHAN}`,
    );
    expect(res.status).toBe(404);
  });

  test('AXI-2832 AC1 — a run scope (no owner resolver) is refused on the projection @SI-016', async () => {
    const res = await attempt(
      member,
      'get',
      `/api/v1/workflows/provenance/projection?workspaceId=${wsA}&scopeType=run&scopeId=x&lens=run`,
    );
    expect(res.status).toBe(404);
  });

  test('AXI-2832 AC1 — every unresolvable case returns the same status and message @SI-016', async () => {
    const shapes = await Promise.all([
      attempt(member, 'get', `/api/v1/graph/edges/SavedView/${ORPHAN}`),
      attempt(member, 'get', `/api/v1/graph/edges/RuleRunResult/${ORPHAN}`),
      attempt(member, 'get', `/api/v1/graph/edges/constructor/${wsA}`),
      attempt(member, 'get', `/api/v1/workflows/provenance/stamp?workspaceId=${wsA}&scopeType=dataset_version&scopeId=${ORPHAN}`),
    ]);
    expect(new Set(shapes.map(refusalShape)).size).toBe(1);
  });
});

test.describe('AXI-2832 S2 — legitimate callers survive; only the exact ADMIN bypasses @SI-016', () => {
  test('AXI-2832 AC1 — the tenantless DataviewTemplate catalog stays readable to a member @SI-016', async () => {
    const res = await attempt(member, 'get', `/api/v1/graph/edges/DataviewTemplate/any-template?direction=outgoing`);
    expect(res.status).toBe(200);
  });

  test('AXI-2832 AC2 — the platform admin (ADMIN) is admitted without owner resolution @SI-016', async () => {
    const res = await attempt(admin, 'get', `/api/v1/graph/edges/SavedView/${ORPHAN}`);
    expect(res.status).toBe(200);
    expect(res.body?.edges ?? []).toEqual([]);
  });

  test('AXI-2832 AC2 — a WORKSPACE admin (lowercase admin) is not a platform admin @SI-016', async () => {
    const res = await attempt(member, 'get', `/api/v1/graph/edges/SavedView/${ORPHAN}`);
    expect(res.status).toBe(404);
  });
});
