import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';
import {
  roleContext,
  send,
  attempt,
  whoAmI,
  createOrganization,
  createUserInOrg,
} from '../AXI-1425/collaboration-fixtures';

/**
 * AXI-2829 (epic AXI-1293 — FR32/FR35; debt `ClientsProxyController` +
 * `SitesProxyController`) — the host organization of a client relationship and the
 * organization of a site are derived server-side; a caller outside it gets the same 404
 * as a miss, and a site capability counts only in the organization it was granted in.
 * Manual-e2e: `axiome-docs/manual-e2e/AXI-1293-Tenant-Segregation-Phase-3.md` § AXI-2829.
 *
 * API level, self-contained: a platform admin provisions orgs A/B/C, a plain member uA of
 * A holding an ORGANIZATION role with every `site:*` capability bound to A, client
 * relationships A→C and B→C, and one site in each of A and B.
 *
 * Needs a gateway running AXI-2829 with BOTH checks enforced:
 *   TENANCY_CHECK_MODE_CLIENT_HOST_ORGANIZATION_SCOPE=enforce
 *   TENANCY_CHECK_MODE_SITE_ORGANIZATION_SCOPE=enforce
 * Under the default `dry_run` (or an older build) the cross-tenant tests go red with a
 * 200 — that red is the posture, not a flake. Never point this at prod.
 */

const PASSWORD = 'E2eUser!23';
const ORPHAN = '00000000-0000-4000-8000-000000000000';
const SITE_CAPABILITIES = ['site:read', 'site:create', 'site:update', 'site:archive', 'site:assign'];

let admin: APIRequestContext;
let member: APIRequestContext;
let orgA: string;
let orgB: string;
let relA: string;
let relB: string;
let siteA: string;
let siteB: string;

const hdr = (org: string) => ({ 'X-Organization-Id': org });
const uniq = (label: string) => `E2E 2829 ${label} ${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function loginAs(email: string, password: string): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

/** Status + message — the part of the refusal the gateway controls. */
const shape = (res: { status: number; body: any }) => ({ status: res.status, message: res.body?.message });

async function createSite(org: string): Promise<string> {
  const site = await send(admin, 'post', '/api/v1/sites', { name: uniq('Site'), isManualEntry: true }, { headers: hdr(org) });
  return site.id;
}

async function grantSiteRoleInOrg(userId: string, organizationId: string): Promise<void> {
  const role = await send(admin, 'post', '/api/v1/roles', {
    name: uniq('Site Steward'),
    scope: 'ORGANIZATION',
    permissions: SITE_CAPABILITIES,
  });
  await send(admin, 'post', `/api/v1/users/${userId}/roles`, { roleId: role.id, organizationId }, { expectStatus: 204 });
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  admin = await roleContext('admin');
  const adminId = await whoAmI(admin);
  [orgA, orgB] = [await createOrganization(admin, adminId), await createOrganization(admin, adminId)];
  const orgC = await createOrganization(admin, adminId);
  const userA = await createUserInOrg(admin, orgA);
  await grantSiteRoleInOrg(userA.id, orgA);
  relA = (await send(admin, 'post', '/api/v1/clients', { hostOrganizationId: orgA, clientOrganizationId: orgC })).id;
  relB = (await send(admin, 'post', '/api/v1/clients', { hostOrganizationId: orgB, clientOrganizationId: orgC })).id;
  [siteA, siteB] = [await createSite(orgA), await createSite(orgB)];
  member = await loginAs(userA.email, PASSWORD);
});

test.afterAll(async () => {
  await Promise.all([admin?.dispose(), member?.dispose()]);
});

test.describe('AXI-2829 S1 — a member of the host organization keeps its clients @SI-010', () => {
  test('AXI-2829 AC1 — by-host, filtered list, by-id and audit trail of an own relationship are 200 @SI-010', async () => {
    const byHost = await send(member, 'get', `/api/v1/clients/by-host/${orgA}`);
    expect(byHost.map((r: any) => r.id)).toContain(relA);
    await send(member, 'get', `/api/v1/clients?hostOrganizationId=${orgA}`);
    expect((await send(member, 'get', `/api/v1/clients/${relA}`)).id).toBe(relA);
    await send(member, 'get', `/api/v1/clients/${relA}/audit-logs`);
  });
});

test.describe('AXI-2829 S2 — another host\'s client relationship is a miss @SI-010', () => {
  test('AXI-2829 AC3 — GET a foreign relationship is 404, identical to an orphan id @SI-010', async () => {
    const foreign = await attempt(member, 'get', `/api/v1/clients/${relB}`);
    const orphan = await attempt(member, 'get', `/api/v1/clients/${ORPHAN}`);
    expect(shape(foreign)).toEqual({ status: 404, message: 'Client relationship not found' });
    expect(shape(foreign)).toEqual(shape(orphan));
  });

  test('AXI-2829 AC3 — PATCH/DELETE/audit-logs on a foreign relationship are 404 and it is unchanged @SI-010', async () => {
    for (const [method, path, body] of [
      ['patch', `/api/v1/clients/${relB}`, { notes: 'cross-tenant write' }],
      ['delete', `/api/v1/clients/${relB}`, undefined],
      ['get', `/api/v1/clients/${relB}/audit-logs`, undefined],
    ] as const) {
      const res = await attempt(member, method, path, body);
      expect(shape(res), `${method} ${path}`).toEqual({ status: 404, message: 'Client relationship not found' });
    }
    const after = await send(admin, 'get', `/api/v1/clients/${relB}`);
    expect(after.status).toBe('active');
    expect(after.notes ?? null).toBeNull();
  });

  test('AXI-2829 AC1 — naming a foreign host (by-host, filter, create) is 404 Host organization not found @SI-010', async () => {
    const expected = { status: 404, message: 'Host organization not found' };
    expect(shape(await attempt(member, 'get', `/api/v1/clients/by-host/${orgB}`))).toEqual(expected);
    expect(shape(await attempt(member, 'get', `/api/v1/clients?hostOrganizationId=${orgB}`))).toEqual(expected);
    expect(shape(await attempt(member, 'post', '/api/v1/clients', { hostOrganizationId: orgB, clientOrganizationId: orgA }))).toEqual(expected);
  });

  test('AXI-2829 AC1 — an unfiltered client listing by a non-admin is 400 @SI-010', async () => {
    expect(shape(await attempt(member, 'get', '/api/v1/clients'))).toEqual({
      status: 400,
      message: 'hostOrganizationId is required',
    });
  });
});

test.describe('AXI-2829 S3 — the site capability is checked in the target organization @SI-010', () => {
  test('AXI-2829 AC2 — list, read and edit sites in the organization the role is bound to @SI-010', async () => {
    const list = await send(member, 'get', '/api/v1/sites', undefined, { headers: hdr(orgA) });
    expect(JSON.stringify(list)).toContain(siteA);
    const site = await send(member, 'get', `/api/v1/sites/${siteA}`, undefined, { headers: hdr(orgA) });
    const edited = await send(
      member,
      'patch',
      `/api/v1/sites/${siteA}`,
      { description: 'edited by its own org', expectedVersion: site.version },
      { headers: hdr(orgA) },
    );
    expect(edited.description).toBe('edited by its own org');
  });

  test('AXI-2829 AC2 — naming organization B in the header is 403 for list, create and match @SI-010', async () => {
    const list = await attempt(member, 'get', '/api/v1/sites', undefined, hdr(orgB));
    expect(shape(list)).toEqual({ status: 403, message: "Capability 'site:read' required" });
    const create = await attempt(member, 'post', '/api/v1/sites', { name: uniq('Intrusion') }, hdr(orgB));
    expect(shape(create)).toEqual({ status: 403, message: "Capability 'site:create' required" });
    const match = await attempt(member, 'post', '/api/v1/sites/match-for-upload', { values: ['x'] }, hdr(orgB));
    expect(match.status).toBe(403);
  });
});

test.describe('AXI-2829 S4 — a site by id: the organization comes from the site, not the header @SI-010', () => {
  test('AXI-2829 AC3 — GET a foreign site (own header) is 404, identical to an orphan id @SI-010', async () => {
    const foreign = await attempt(member, 'get', `/api/v1/sites/${siteB}`, undefined, hdr(orgA));
    const orphan = await attempt(member, 'get', `/api/v1/sites/${ORPHAN}`, undefined, hdr(orgA));
    expect(shape(foreign)).toEqual({ status: 404, message: 'Site not found' });
    expect(shape(foreign)).toEqual(shape(orphan));
  });

  test('AXI-2829 AC3 — writes and audit read on a foreign site are 404 and it is unchanged @SI-010', async () => {
    const before = await send(admin, 'get', `/api/v1/sites/${siteB}`, undefined, { headers: hdr(orgB) });
    for (const [method, path, body] of [
      ['patch', `/api/v1/sites/${siteB}`, { description: 'cross-tenant', expectedVersion: before.version }],
      ['post', `/api/v1/sites/${siteB}/archive`, { expectedVersion: before.version }],
      ['get', `/api/v1/sites/${siteB}/audit-logs`, undefined],
      ['delete', `/api/v1/sites/${siteB}`, undefined],
    ] as const) {
      const res = await attempt(member, method, path, body, hdr(orgA));
      expect(shape(res), `${method} ${path}`).toEqual({ status: 404, message: 'Site not found' });
    }
    const after = await send(admin, 'get', `/api/v1/sites/${siteB}`, undefined, { headers: hdr(orgB) });
    expect({ version: after.version, status: after.status }).toEqual({ version: before.version, status: before.status });
  });

  test('AXI-2829 AC1 — the exact platform ADMIN still reads the foreign site and relationship @SI-010', async () => {
    expect((await send(admin, 'get', `/api/v1/sites/${siteB}`, undefined, { headers: hdr(orgA) })).id).toBe(siteB);
    expect((await send(admin, 'get', `/api/v1/clients/${relB}`)).id).toBe(relB);
  });
});
