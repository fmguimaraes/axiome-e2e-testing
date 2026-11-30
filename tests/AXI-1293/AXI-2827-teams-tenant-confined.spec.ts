import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';
import { randomUUID } from 'crypto';
import { apiUrl } from '../../config/env';

/**
 * AXI-2827 (epic AXI-1293 — FR32, FR35, residual R10) — teams carry an owner organization
 * (the verified workspace's owner org, stamped server-side) and every `/api/v1/teams` route
 * is confined to it. Manual-e2e: `axiome-docs/manual-e2e/AXI-1293-Tenant-Segregation-Phase-3.md`
 * § AXI-2827 (SC-2827-1..3; SC-2827-4 dry-run is manual).
 *
 * API-only (no browser, no `setup` storageState — the AXI-1831 shape). Runs against a stack
 * serving AXI-2827 with `TENANCY_CHECK_MODE_TEAM_TENANT_SCOPE=enforce` on the gateway. Never the
 * shared demo stack or prod.
 *
 * Fixture (env, never committed):
 *  - E2E_2827_A_EMAIL / _A_PASSWORD / _A_WORKSPACE — plain USER, member of workspace A only;
 *  - E2E_2827_B_EMAIL / _B_PASSWORD / _B_WORKSPACE — plain USER, member of workspace B only,
 *    B owned by a different organization than A;
 *  - E2E_2827_ADMIN_EMAIL / _ADMIN_PASSWORD — platform role `ADMIN`.
 * Without them every test is skipped with that reason, never faked.
 */

const env = (name: string) => process.env[name]?.trim() || '';
const A = { email: env('E2E_2827_A_EMAIL'), password: env('E2E_2827_A_PASSWORD'), workspace: env('E2E_2827_A_WORKSPACE') };
const B = { email: env('E2E_2827_B_EMAIL'), password: env('E2E_2827_B_PASSWORD'), workspace: env('E2E_2827_B_WORKSPACE') };
const ADMIN = { email: env('E2E_2827_ADMIN_EMAIL'), password: env('E2E_2827_ADMIN_PASSWORD'), workspace: '' };
const CONFIGURED = [A.email, A.password, A.workspace, B.email, B.password, B.workspace, ADMIN.email, ADMIN.password].every(Boolean);
const SKIP = 'set E2E_2827_{A,B}_{EMAIL,PASSWORD,WORKSPACE} and E2E_2827_ADMIN_{EMAIL,PASSWORD} to a rehearsal stack serving AXI-2827 in enforce';

type Actor = typeof A;
type Team = { id: string; name: string; organizationId: string };

async function login(actor: Actor): Promise<APIRequestContext> {
  const anon = await apiRequest.newContext();
  const res = await anon.post(apiUrl('/api/v1/auth/login'), { data: { email: actor.email, password: actor.password } });
  expect(res.status(), `login ${actor.email}`).toBe(200);
  const { accessToken } = await res.json();
  await anon.dispose();
  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
  if (actor.workspace) headers['X-Workspace-Id'] = actor.workspace;
  return apiRequest.newContext({ extraHTTPHeaders: headers });
}

/** The gateway error body minus the per-request fields. */
async function refusalBody(res: { json: () => Promise<Record<string, unknown>> }) {
  const { path: _p, timestamp: _t, ...rest } = await res.json();
  return rest;
}

test.describe.serial('AXI-2827 teams: owner organization + tenant confinement (R10) @SI-010 @SI-011 @SI-002', () => {
  let asA: APIRequestContext;
  let asB: APIRequestContext;
  let asAdmin: APIRequestContext;
  let teamA: Team;
  let teamB: Team;
  const name = `AXI-2827 QA ${randomUUID().slice(0, 8)}`;

  test.beforeAll(async () => {
    test.skip(!CONFIGURED, SKIP);
    [asA, asB, asAdmin] = await Promise.all([login(A), login(B), login(ADMIN)]);
  });

  test.afterAll(async () => {
    if (!CONFIGURED) return;
    if (teamB) await asB.delete(apiUrl(`/api/v1/teams/${teamB.id}`));
    if (teamA) await asA.delete(apiUrl(`/api/v1/teams/${teamA.id}`));
    await Promise.all([asA?.dispose(), asB?.dispose(), asAdmin?.dispose()]);
  });

  test('SC-2827-1 (AC1): create stamps the verified workspace owner org; client org refused; names per org @SI-010 @SI-011 @SI-002', async () => {
    const created = await asA.post(apiUrl('/api/v1/teams'), { data: { name } });
    expect(created.status()).toBe(201);
    teamA = await created.json();
    expect(typeof teamA.organizationId).toBe('string');
    expect(teamA.organizationId.length).toBeGreaterThan(0);

    const forged = await asA.post(apiUrl('/api/v1/teams'), { data: { name: `${name} forged`, organizationId: randomUUID() } });
    expect(forged.status(), 'a client-supplied organizationId is refused by the body whitelist').toBe(400);

    const sameNameOtherTenant = await asB.post(apiUrl('/api/v1/teams'), { data: { name } });
    expect(sameNameOtherTenant.status(), 'same name in another organization is not a 409 oracle').toBe(201);
    teamB = await sameNameOtherTenant.json();
    expect(teamB.organizationId).not.toBe(teamA.organizationId);
  });

  test('SC-2827-1 (AC1): create without a verified workspace is refused 400 @SI-010', async () => {
    const anon = await apiRequest.newContext();
    const res = await anon.post(apiUrl('/api/v1/auth/login'), { data: { email: A.email, password: A.password } });
    const { accessToken } = await res.json();
    await anon.dispose();
    const headerless = await apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
    try {
      const created = await headerless.post(apiUrl('/api/v1/teams'), { data: { name: `${name} headerless` } });
      expect(created.status()).toBe(400);
      expect((await created.json()).message).toBe('X-Workspace-Id header is required');
    } finally {
      await headerless.dispose();
    }
  });

  test('SC-2827-2 (AC2): another tenant team is unlisted and every by-id route is 404 Team not found @SI-010 @SI-011', async () => {
    const list = await asB.get(apiUrl('/api/v1/teams'));
    expect(list.status()).toBe(200);
    const ids = ((await list.json()) as Team[]).map((t) => t.id);
    expect(ids).toContain(teamB.id);
    expect(ids).not.toContain(teamA.id);

    const genuineMiss = await asB.get(apiUrl(`/api/v1/teams/${randomUUID()}`));
    expect(genuineMiss.status()).toBe(404);
    const missBody = await refusalBody(genuineMiss);
    expect(missBody.message).toBe('Team not found');

    const attempts = [
      asB.get(apiUrl(`/api/v1/teams/${teamA.id}`)),
      asB.get(apiUrl(`/api/v1/teams/${teamA.id}/members`)),
      asB.patch(apiUrl(`/api/v1/teams/${teamA.id}`), { data: { name: 'pwned' } }),
      asB.delete(apiUrl(`/api/v1/teams/${teamA.id}`)),
    ];
    for (const res of await Promise.all(attempts)) {
      expect(res.status(), res.url()).toBe(404);
      expect(await refusalBody(res), `byte-identical to a genuine miss: ${res.url()}`).toEqual(missBody);
    }

    const stillThere = await asA.get(apiUrl(`/api/v1/teams/${teamA.id}`));
    expect(stillThere.status()).toBe(200);
    expect((await stillThere.json()).name, 'the refused PATCH wrote nothing').toBe(name);
  });

  test('SC-2827-3 (AC2): the owner tenant and the platform admin are never denied @SI-010 @SI-011', async () => {
    const list = await asA.get(apiUrl('/api/v1/teams'));
    expect(((await list.json()) as Team[]).map((t) => t.id)).toContain(teamA.id);
    expect((await asA.get(apiUrl(`/api/v1/teams/${teamA.id}/members`))).status()).toBe(200);

    const renamed = await asA.patch(apiUrl(`/api/v1/teams/${teamA.id}`), { data: { name: `${name} renamed` } });
    expect(renamed.status()).toBe(200);
    expect((await renamed.json()).name).toBe(`${name} renamed`);

    const adminList = await asAdmin.get(apiUrl('/api/v1/teams'));
    expect(adminList.status()).toBe(200);
    const adminIds = ((await adminList.json()) as Team[]).map((t) => t.id);
    expect(adminIds).toEqual(expect.arrayContaining([teamA.id, teamB.id]));
    expect((await asAdmin.get(apiUrl(`/api/v1/teams/${teamB.id}`))).status()).toBe(200);

    const removed = await asA.delete(apiUrl(`/api/v1/teams/${teamA.id}`));
    expect(removed.status()).toBe(204);
    expect((await asA.get(apiUrl(`/api/v1/teams/${teamA.id}`))).status()).toBe(404);
    teamA = undefined as unknown as Team;
  });
});
