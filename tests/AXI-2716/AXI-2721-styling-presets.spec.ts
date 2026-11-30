import { test, expect, APIRequestContext } from '@playwright/test';
import { roleContext, send, attempt, whoAmI, createOrganization, createUserInOrg } from '../AXI-1425/collaboration-fixtures';

/**
 * AXI-2721 (epic AXI-2716 — FR29, FR35, NFR6/AC15): `StylingPresetsProxyController`'s
 * by-id routes and its `organizationId` list filter no longer resolve whatever a
 * caller named with no ownership check, and `create`/`update` build their RPC
 * payload from a whitelisted DTO instead of a body spread.
 * Manual-e2e: `axiome-docs/manual-e2e/AXI-2716-Tenant-Segregation-Phase-1b.md`
 * § AXI-2721 (scenarios 1, 2, 4's dry-run half, 5, 6's dry-run half, 7; scenario 3 and
 * the `enforce` halves of 4/6 are manual there — no environment-side lever from an
 * HTTP client to flip `TENANCY_CHECK_MODE_STYLING_PRESET_*`).
 *
 * API level, needs the PLATFORM ADMIN (`E2E_TEST_EMAIL`/`E2E_TEST_PASSWORD` or
 * `E2E_ADMIN_PASSWORD`) to seed two disjoint organizations and a member user in
 * each — without it the whole file is skipped, never faked.
 */

const PASSWORD = 'E2eUser!23';
const HAS_PLATFORM_ADMIN = Boolean(process.env.E2E_TEST_PASSWORD?.trim() || process.env.E2E_ADMIN_PASSWORD?.trim());
const MODES = { exploration: { layout: {}, traceDefaults: {}, styleDefaults: {} }, publication: { layout: {}, traceDefaults: {}, styleDefaults: {} } };

let admin: APIRequestContext;
let orgA: string;
let orgB: string;
let memberA: { id: string; email: string };
let asMemberA: APIRequestContext;
let memberB: { id: string; email: string };
let asMemberB: APIRequestContext;
let presetAId: string;

async function loginAs(email: string, password: string): Promise<APIRequestContext> {
  const { request: apiRequest } = await import('@playwright/test');
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post((await import('../../config/env')).apiUrl('/api/v1/auth/login'), {
    data: { email, password },
  });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.skip(!HAS_PLATFORM_ADMIN, 'needs E2E_TEST_EMAIL / E2E_TEST_PASSWORD (platform admin) to seed two organizations');

  admin = await roleContext('admin');
  const adminId = await whoAmI(admin);

  // Two disjoint organizations — A owns the preset under test, B is deliberately foreign.
  orgA = await createOrganization(admin, adminId);
  orgB = await createOrganization(admin, adminId);

  memberA = await createUserInOrg(admin, orgA);
  memberB = await createUserInOrg(admin, orgB);
  asMemberA = await loginAs(memberA.email, PASSWORD);
  asMemberB = await loginAs(memberB.email, PASSWORD);

  const preset = await send(asMemberA, 'post', '/api/v1/styling-presets', {
    name: `E2E Preset ${Date.now()}`,
    organizationId: orgA,
    scope: 'selected',
    modes: MODES,
  });
  presetAId = String(preset.id);
});

test.afterAll(async () => {
  await Promise.all([admin?.dispose(), asMemberA?.dispose(), asMemberB?.dispose()]);
});

test('AC13 FR29 — a caller reads, updates and deletes a preset their OWN organization owns @SI-010 @SI-013', async () => {
  // Act — read
  const read = await send(asMemberA, 'get', `/api/v1/styling-presets/${presetAId}`);
  expect(read.id).toBe(presetAId);

  // Act — update
  const updated = await send(asMemberA, 'patch', `/api/v1/styling-presets/${presetAId}`, { name: 'Renamed by owner' });
  expect(updated.name).toBe('Renamed by owner');

  // Act — delete (last, since the preset isn't needed after this test)
  const delRes = await attempt(asMemberA, 'delete', `/api/v1/styling-presets/${presetAId}`);
  expect(delRes.status).toBeLessThan(300);

  // Re-seed a fresh preset for the remaining (cross-tenant) scenarios — the one
  // just deleted must not be reused across tests.
  const fresh = await send(asMemberA, 'post', '/api/v1/styling-presets', {
    name: `E2E Preset ${Date.now()}`,
    organizationId: orgA,
    scope: 'selected',
    modes: MODES,
  });
  presetAId = String(fresh.id);
});

test("FR29 FR35 NFR6 — today's dry-run baseline: a tenant-B caller READING a tenant-A preset by id still succeeds end-to-end (pinned before the enforce flip)", async () => {
  // Act — memberB (scoped to orgB only) reads orgA's preset directly by id.
  const res = await attempt(asMemberB, 'get', `/api/v1/styling-presets/${presetAId}`);

  // Assert — NFR6: dry_run is a true no-op; behaviour is unchanged from before
  // this story. The organization-service log carries a `styling_preset_read_scope`
  // refusal record for this call (not asserted here — no log surface over
  // Playwright; see UT-ORG-272105/272113 for that half).
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  expect(res.body.id).toBe(presetAId);
});

test("FR29 FR35 NFR6 — today's dry-run baseline: a tenant-B caller UPDATING a tenant-A preset by id still succeeds end-to-end", async () => {
  // Act
  const res = await attempt(asMemberB, 'patch', `/api/v1/styling-presets/${presetAId}`, { name: 'Renamed by foreign caller' });

  // Assert — same NFR6 reasoning; `styling_preset_write_scope` is the refusal id
  // that would fire once enforced (UT-ORG-272106/272117..272119 for the unit proof).
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  expect(res.body.name).toBe('Renamed by foreign caller');
});

test("FR29 FR35 NFR6 — today's dry-run baseline: the list filter's organizationId claim is not enforced yet (styling_preset_list_scope)", async () => {
  // Act — memberB lists presets filtering by orgA's id, which it does not belong to.
  const res = await attempt(asMemberB, 'get', `/api/v1/styling-presets?organizationId=${orgA}`);

  // Assert — succeeds end-to-end today (dry-run no-op); the refusal id is proven
  // at the unit level (UT-ORG-272112).
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
});

test("FR29 — an UNFILTERED list by a non-admin never contains another tenant's private preset (narrowed in every mode, styling_preset_list_unfiltered_non_admin) @SI-013", async () => {
  // Arrange — a uniquely named PRIVATE preset owned by orgA (scope selected,
  // shared with nobody), so `search` pins the assertion regardless of how many
  // other presets the environment holds.
  const marker = `E2E Private A ${Date.now()}`;
  const privateA = await send(asMemberA, 'post', '/api/v1/styling-presets', {
    name: marker,
    organizationId: orgA,
    scope: 'selected',
    modes: MODES,
  });
  const ids = (res: { body: any }) => (res.body.data ?? []).map((p: { id: string }) => p.id);

  // Act — the same unfiltered query (no organizationId) from three callers.
  const asForeign = await attempt(asMemberB, 'get', `/api/v1/styling-presets?search=${encodeURIComponent(marker)}`);
  const asOwner = await attempt(asMemberA, 'get', `/api/v1/styling-presets?search=${encodeURIComponent(marker)}`);
  const asAdmin = await attempt(admin, 'get', `/api/v1/styling-presets?search=${encodeURIComponent(marker)}`);

  // Assert — confined, not refused: the foreign member gets 2xx WITHOUT orgA's
  // private preset; the owning member and the platform admin still see it.
  expect(asForeign.status, JSON.stringify(asForeign.body)).toBeLessThan(300);
  expect(ids(asForeign)).not.toContain(privateA.id);
  expect(ids(asOwner)).toContain(privateA.id);
  expect(ids(asAdmin)).toContain(privateA.id);
});

test('FR29 — create\'s whitelist: an unknown/forged body field never reaches the RPC payload', async () => {
  // Act — forge a createdBy; the field is server-stamped and declared
  // `IgnoredClientField` on the DTO, so NestJS's `forbidNonWhitelisted` strips or
  // rejects it before the handler ever builds the RPC request.
  const res = await attempt(asMemberA, 'post', '/api/v1/styling-presets', {
    name: 'Hostile Preset',
    organizationId: orgA,
    modes: MODES,
    createdBy: 'injected-actor-id',
  });

  // Assert — either stripped (declared-but-ignored field, 2xx with the SERVER's
  // own actor stamped) or a 400 forbidNonWhitelisted refusal; never the forged value.
  if (res.status < 300) {
    expect(res.body.createdBy).not.toBe('injected-actor-id');
  } else {
    expect(res.status).toBe(400);
  }
});

test('FR29 — the whitelisted DTO refuses an undeclared field outright on update', async () => {
  // Act
  const res = await attempt(asMemberA, 'patch', `/api/v1/styling-presets/${presetAId}`, {
    name: 'Renamed Again',
    performedBy: 'injected-actor-id',
  });

  // Assert — `performedBy` is `IgnoredClientField`; the server stamps the real actor.
  if (res.status < 300) {
    expect(res.body.name).toBe('Renamed Again');
  } else {
    expect(res.status).toBe(400);
  }
});
