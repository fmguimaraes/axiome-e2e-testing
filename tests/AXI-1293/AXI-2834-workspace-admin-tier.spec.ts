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
 * AXI-2834 (epic AXI-1293 — FR40 · AC17, residual R13) — workspace update, policy
 * update and restore sit on the workspace ADMIN tier (the tier DELETE already
 * required), not plain membership. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-1293-Tenant-Segregation-Phase-3.md` § AXI-2834.
 *
 * API level, self-contained (the AXI-2832 shape): a platform admin provisions one
 * organization + workspace with a workspace `admin`, a `viewer` and an `editor`
 * (all platform role `USER`), plus an outsider in a second organization. Every
 * refusal is followed by a read proving nothing was written.
 *
 * Needs a stack running AXI-2834's organization-service. Against an older build the
 * member tests fail (the member's write is admitted 200) — that red is the defect,
 * not a flake. Last-admin protection is AXI-2743 and is NOT asserted here. Never
 * point this at prod.
 */

const PASSWORD = 'E2eUser!23';
const ADMIN_REQUIRED = 'Workspace admin role required';

let platformAdmin: APIRequestContext;
let wsAdmin: APIRequestContext;
let viewer: APIRequestContext;
let editor: APIRequestContext;
let outsider: APIRequestContext;
let ws: string;
let originalName: string;

async function loginAs(email: string): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password: PASSWORD } });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

async function memberWithRole(orgId: string, role: string): Promise<APIRequestContext> {
  const user = await createUserInOrg(platformAdmin, orgId);
  await send(platformAdmin, 'post', `/api/v1/workspaces/${ws}/members`, {
    userId: user.id,
    organizationId: orgId,
    role,
  });
  return loginAs(user.email);
}

const readWorkspace = () => send(platformAdmin, 'get', `/api/v1/workspaces/${ws}`);
const readPolicy = () => send(platformAdmin, 'get', `/api/v1/workspaces/${ws}/policies`);

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  platformAdmin = await roleContext('admin');
  const adminId = await whoAmI(platformAdmin);
  const orgA = await createOrganization(platformAdmin, adminId);
  const orgB = await createOrganization(platformAdmin, adminId);
  ws = await createWorkspace(platformAdmin, orgA, adminId);
  originalName = (await readWorkspace()).name;
  wsAdmin = await memberWithRole(orgA, 'admin');
  viewer = await memberWithRole(orgA, 'viewer');
  editor = await memberWithRole(orgA, 'editor');
  outsider = await loginAs((await createUserInOrg(platformAdmin, orgB)).email);
});

test.afterAll(async () => {
  await Promise.all([platformAdmin, wsAdmin, viewer, editor, outsider].map((c) => c?.dispose()));
});

test.describe('AXI-2834 S1 — a plain member is refused update / policy update @SI-013 @SI-010', () => {
  test('AXI-2834 AC17 FR40 — a viewer cannot rename the workspace (403, name unchanged) @SI-013', async () => {
    const res = await attempt(viewer, 'patch', `/api/v1/workspaces/${ws}`, { name: 'Hijacked by viewer' });
    expect(res.status).toBe(403);
    expect(res.body?.message).toBe(ADMIN_REQUIRED);
    expect((await readWorkspace()).name).toBe(originalName);
  });

  test('AXI-2834 AC17 FR40 — an editor cannot rename or re-status (archive) the workspace via update (403) @SI-013', async () => {
    const res = await attempt(editor, 'patch', `/api/v1/workspaces/${ws}`, { name: 'Hijacked by editor', status: 'archived' });
    expect(res.status).toBe(403);
    expect(res.body?.message).toBe(ADMIN_REQUIRED);
    const after = await readWorkspace();
    expect(after.name).toBe(originalName);
    expect(after.status).toBe('active');
  });

  test('AXI-2834 AC17 FR40 — viewer and editor cannot change the workspace policy (403, policy unchanged) @SI-013', async () => {
    const before = await readPolicy();
    for (const member of [viewer, editor]) {
      const res = await attempt(member, 'patch', `/api/v1/workspaces/${ws}/policies`, {
        allowCrossOrgReuse: !before.allowCrossOrgReuse,
        sponsorModeEnabled: !before.sponsorModeEnabled,
      });
      expect(res.status).toBe(403);
      expect(res.body?.message).toBe(ADMIN_REQUIRED);
    }
    expect(await readPolicy()).toEqual(before);
  });

  test('AXI-2834 AC17 — an outsider gets 404 Workspace not found, never the role tier @SI-013', async () => {
    const update = await attempt(outsider, 'patch', `/api/v1/workspaces/${ws}`, { name: 'Hijacked by outsider' });
    const policy = await attempt(outsider, 'patch', `/api/v1/workspaces/${ws}/policies`, { allowCrossOrgReuse: true });
    for (const res of [update, policy]) {
      expect(res.status).toBe(404);
      expect(res.body?.message).toBe('Workspace not found');
    }
  });
});

test.describe('AXI-2834 S2 — a workspace admin still updates, re-policies and restores @SI-013 @SI-010', () => {
  test('AXI-2834 AC17 FR40 — the workspace admin renames the workspace (200) @SI-013', async () => {
    const renamed = `${originalName} (renamed by ws admin)`;
    await send(wsAdmin, 'patch', `/api/v1/workspaces/${ws}`, { name: renamed });
    expect((await readWorkspace()).name).toBe(renamed);
  });

  test('AXI-2834 AC17 FR40 — the workspace admin changes the policy (200) @SI-013', async () => {
    const before = await readPolicy();
    await send(wsAdmin, 'patch', `/api/v1/workspaces/${ws}/policies`, { allowCrossOrgReuse: !before.allowCrossOrgReuse });
    expect((await readPolicy()).allowCrossOrgReuse).toBe(!before.allowCrossOrgReuse);
  });

  test('AXI-2834 AC17 FR40 — after archive, a viewer cannot restore (403); the outsider gets the archived 404 @SI-013', async () => {
    await send(wsAdmin, 'delete', `/api/v1/workspaces/${ws}`);
    const byViewer = await attempt(viewer, 'patch', `/api/v1/workspaces/${ws}/restore`);
    expect(byViewer.status).toBe(403);
    expect(byViewer.body?.message).toBe(ADMIN_REQUIRED);
    const byOutsider = await attempt(outsider, 'patch', `/api/v1/workspaces/${ws}/restore`);
    expect(byOutsider.status).toBe(404);
    expect(byOutsider.body?.message).toBe('Archived workspace not found');
    expect((await attempt(platformAdmin, 'get', `/api/v1/workspaces/${ws}`)).status).toBe(404);
  });

  test('AXI-2834 AC17 FR40 — the workspace admin restores the archived workspace (200) @SI-013', async () => {
    await send(wsAdmin, 'patch', `/api/v1/workspaces/${ws}/restore`);
    expect((await readWorkspace()).status).toBe('active');
  });

  test('AXI-2834 AC17 — a platform admin (exact ADMIN, not a member) updates and re-policies (200) @SI-013 @SI-010', async () => {
    const renamed = `${originalName} (renamed by platform admin)`;
    await send(platformAdmin, 'patch', `/api/v1/workspaces/${ws}`, { name: renamed });
    expect((await readWorkspace()).name).toBe(renamed);
    const before = await readPolicy();
    await send(platformAdmin, 'patch', `/api/v1/workspaces/${ws}/policies`, { sponsorModeEnabled: !before.sponsorModeEnabled });
    expect((await readPolicy()).sponsorModeEnabled).toBe(!before.sponsorModeEnabled);
  });
});
