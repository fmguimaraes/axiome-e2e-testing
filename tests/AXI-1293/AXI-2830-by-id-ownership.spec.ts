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
 * AXI-2830 (epic AXI-1293 — FR32/FR35, R10) — summaries, layout presets and
 * threshold/annotation writes confirm the target belongs to the caller's
 * tenant before acting. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-1293-Tenant-Segregation-Phase-3.md` § AXI-2830.
 *
 * API level, self-contained: a platform admin provisions two organizations,
 * two workspaces (A, B), one project + one summary in each, and one plain
 * member (platform role `USER`) per workspace.
 *
 * MODE. The resolved-foreign refusal is rolled out through the dry-run gate
 * (NFR6): `dry_run` (the shipped default) ADMITS and reports; `enforce` refuses
 * with the miss's own 404. Set `AXI_2830_TENANCY_MODE=enforce` when the stack
 * under test runs with all five checks flipped:
 *   TENANCY_CHECK_MODE_SUMMARY_BY_ID_SCOPE, _SUMMARY_LIST_SCOPE,
 *   _LAYOUT_PRESET_BY_ID_SCOPE, _LAYOUT_PRESET_LIST_SCOPE, _THRESHOLD_WRITE_SCOPE
 * Each cross-tenant test asserts EXACTLY the declared mode's outcome. The
 * unresolvable-owner 404s and the legitimate-caller 200s hold in every mode.
 *
 * Needs a stack running AXI-2830's gateway + organization-service. Never point
 * this at prod or the shared demo DB (it creates organizations and users).
 */

const MODE: 'dry_run' | 'enforce' = process.env.AXI_2830_TENANCY_MODE === 'enforce' ? 'enforce' : 'dry_run';
const PASSWORD = 'E2eUser!23';
const ORPHAN = '00000000-0000-4000-8000-000000000000';
const ORPHAN_SPEC = 'dvs_0000000000000000';
const LAYOUT_CONFIG = {
  columns: [{ widthRatio: 1 }, { widthRatio: 1 }],
  sections: [{ name: 'Title', row: 0, column: 0, required: true, allowedBlockTypes: ['text'] }],
  allowedFonts: ['Arial'],
};

let admin: APIRequestContext;
let memberA: APIRequestContext;
let memberB: APIRequestContext;
const t: Record<string, string> = {};

async function loginAs(email: string, password: string): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

/** Status + the refusal's message — the part of the body the guard controls. */
function shape(res: { status: number; body: any }): string {
  return JSON.stringify({ status: res.status, message: res.body?.message });
}

/** A cross-tenant attempt: `enforce` ⇒ byte-identical to the miss; `dry_run` ⇒ admitted (2xx). */
function expectCrossTenant(foreign: { status: number; body: any }, miss: { status: number; body: any }) {
  if (MODE === 'enforce') {
    expect(foreign.status).toBe(404);
    expect(shape(foreign)).toBe(shape(miss));
  } else {
    expect(foreign.status, 'dry_run admits (and reports) a resolved-foreign id').toBeLessThan(300);
  }
}

async function tenant(adminId: string, label: 'A' | 'B') {
  const org = await createOrganization(admin, adminId);
  const ws = await createWorkspace(admin, org, adminId);
  const user = await createUserInOrg(admin, org);
  // The member role taxonomy is viewer/sponsor_viewer/editor/approver/admin (no plain
  // 'member'); 'editor' is the non-admin role this fixture needs to exercise ownership.
  await send(admin, 'post', `/api/v1/workspaces/${ws}/members`, { userId: user.id, organizationId: org, role: 'editor' });
  const headers = { 'X-Workspace-Id': ws };
  const project = await send(admin, 'post', '/api/v1/projects', { name: `AXI-2830 ${label}`, workspaceId: ws }, { headers });
  const summary = await send(admin, 'post', '/api/v1/summaries', { title: `AXI-2830 ${label}`, projectId: project.id, workspaceId: ws });
  Object.assign(t, { [`org${label}`]: org, [`ws${label}`]: ws, [`project${label}`]: project.id, [`summary${label}`]: summary.id });
  return loginAs(user.email, PASSWORD);
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  admin = await roleContext('admin');
  const adminId = await whoAmI(admin);
  memberA = await tenant(adminId, 'A');
  memberB = await tenant(adminId, 'B');
});

test.afterAll(async () => {
  await Promise.all([admin?.dispose(), memberA?.dispose(), memberB?.dispose()]);
});

test.describe(`AXI-2830 S1 — summaries by id (${MODE}) @SI-016 @SI-010`, () => {
  test('AXI-2830 AC1 — a member reads and edits their OWN summary @SI-016', async () => {
    const own = await send(memberA, 'get', `/api/v1/summaries/${t.summaryA}`);
    expect(own.id).toBe(t.summaryA);
    await send(memberA, 'get', `/api/v1/summaries/${t.summaryA}/versions`);
    await send(memberA, 'patch', `/api/v1/summaries/${t.summaryA}`, { title: 'AXI-2830 A edited' });
  });

  test('AXI-2830 AC3 — a missing summary id is 404 `Summary not found` in every mode @SI-016', async () => {
    const miss = await attempt(memberA, 'get', `/api/v1/summaries/${ORPHAN}`);
    expect(miss.status).toBe(404);
    expect(miss.body?.message).toBe('Summary not found');
  });

  test('AXI-2830 AC1 AC3 — another tenant\'s summary (read + write) is the miss 404 under enforce @SI-016', async () => {
    const miss = await attempt(memberA, 'get', `/api/v1/summaries/${ORPHAN}`);
    expectCrossTenant(await attempt(memberA, 'get', `/api/v1/summaries/${t.summaryB}`), miss);
    expectCrossTenant(await attempt(memberA, 'get', `/api/v1/summaries/${t.summaryB}/audit-logs`), miss);
    expectCrossTenant(await attempt(memberA, 'patch', `/api/v1/summaries/${t.summaryB}/publish`), miss);
  });

  test('AXI-2830 AC1 — creating a summary in another tenant\'s project is refused under enforce @SI-016', async () => {
    const res = await attempt(memberA, 'post', '/api/v1/summaries', { title: 'x', projectId: t.projectB, workspaceId: t.wsA });
    if (MODE === 'enforce') {
      expect(res.status).toBe(404);
      expect(res.body?.message).toBe('Project not found');
    } else {
      // admitted, and the owner stamped is the PROJECT's workspace, never the forged body claim
      expect(res.status).toBeLessThan(300);
      expect(res.body?.workspaceId).toBe(t.wsB);
    }
  });

  test('AXI-2830 AC2 — the list ignores a client projectId as authority @SI-016', async () => {
    const listed = await send(memberA, 'get', `/api/v1/summaries?projectId=${t.projectB}`);
    const ids = (listed.data ?? []).map((s: any) => s.id);
    if (MODE === 'enforce') expect(ids).not.toContain(t.summaryB);
    else expect(ids).toContain(t.summaryB);
    const own = await send(memberA, 'get', `/api/v1/summaries?projectId=${t.projectA}`);
    expect((own.data ?? []).map((s: any) => s.id)).toContain(t.summaryA);
  });
});

test.describe(`AXI-2830 S2 — layout presets by id (${MODE}) @SI-018 @SI-010`, () => {
  test('AXI-2830 AC1 — a preset created with no body tenant is owned by the ACTIVE workspace @SI-018', async () => {
    const created = await send(
      memberA,
      'post',
      '/api/v1/layout-presets',
      { name: 'AXI-2830 A', scope: 'workspace', config: LAYOUT_CONFIG },
      { headers: { 'X-Workspace-Id': t.wsA } },
    );
    expect(created.workspaceId).toBe(t.wsA);
    t.presetA = created.id;
    await send(memberA, 'get', `/api/v1/layout-presets/${t.presetA}`);
    await send(memberA, 'patch', `/api/v1/layout-presets/${t.presetA}`, { name: 'AXI-2830 A edited' });
  });

  test('AXI-2830 AC1 — claiming a foreign active workspace on create is refused 404 (every mode) @SI-018', async () => {
    // RuleRunScopeAuthorizerService.assertWorkspaceMembership (reused here — see the
    // controller's "through the SAME membership check" comment) always answers a
    // non-member workspace claim with 404 'Workspace not found', never 403 — the same
    // doctrine `rule-runs.controller.spec.ts` UT-GW-RR-005 pins: a 403 would confirm the
    // workspace exists in another tenant.
    const res = await attempt(
      memberA,
      'post',
      '/api/v1/layout-presets',
      { name: 'x', scope: 'workspace', config: LAYOUT_CONFIG },
      { 'X-Workspace-Id': t.wsB },
    );
    expect(res.status).toBe(404);
    expect(res.body?.message).toBe('Workspace not found');
  });

  test('AXI-2830 AC3 — another tenant\'s preset (read + write) is the miss 404 under enforce @SI-018', async () => {
    const miss = await attempt(memberB, 'get', `/api/v1/layout-presets/${ORPHAN}`);
    expect(miss.status).toBe(404);
    expect(miss.body?.message).toBe('Layout preset not found');
    expectCrossTenant(await attempt(memberB, 'get', `/api/v1/layout-presets/${t.presetA}`), miss);
    expectCrossTenant(await attempt(memberB, 'get', `/api/v1/layout-presets/${t.presetA}/versions`), miss);
    expectCrossTenant(await attempt(memberB, 'patch', `/api/v1/layout-presets/${t.presetA}`, { name: 'hijack' }), miss);
  });

  test('AXI-2830 AC1 — a platform `system` preset is readable by every tenant, not writable by one @SI-018', async () => {
    const system = await send(admin, 'post', '/api/v1/layout-presets', { name: 'AXI-2830 system', scope: 'system', config: LAYOUT_CONFIG });
    await send(memberB, 'get', `/api/v1/layout-presets/${system.id}`);
    const write = await attempt(memberB, 'patch', `/api/v1/layout-presets/${system.id}`, { name: 'hijack' });
    if (MODE === 'enforce') expect(write.status).toBe(404);
    else expect(write.status).toBeLessThan(300);
  });

  test('AXI-2830 AC2 — the list ignores a client workspaceId as authority @SI-018', async () => {
    const listed = await send(memberB, 'get', `/api/v1/layout-presets?workspaceId=${t.wsA}`);
    const ids = (listed.data ?? []).map((p: any) => p.id);
    if (MODE === 'enforce') expect(ids).not.toContain(t.presetA);
    else expect(ids).toContain(t.presetA);
    const own = await send(memberA, 'get', `/api/v1/layout-presets?workspaceId=${t.wsA}`);
    expect((own.data ?? []).map((p: any) => p.id)).toContain(t.presetA);
  });
});

test.describe('AXI-2830 S3 — threshold / annotation writes on an unresolvable owner @SI-015 @SI-010', () => {
  test('AXI-2830 AC3 — a write naming a chart / threshold / annotation nobody owns is the miss 404 in every mode @SI-015', async () => {
    const create = await attempt(memberA, 'post', '/api/v1/thresholds', {
      visualizationSpecId: ORPHAN_SPEC,
      field: 'x',
      operator: '>',
      value: 1,
    });
    expect(shape(create)).toBe(JSON.stringify({ status: 404, message: 'Visualization spec not found' }));

    const archive = await attempt(memberA, 'post', `/api/v1/thresholds/${ORPHAN}/archive`);
    expect(shape(archive)).toBe(JSON.stringify({ status: 404, message: `Threshold ${ORPHAN} not found` }));

    const editNote = await attempt(memberA, 'post', `/api/v1/annotations/${ORPHAN}/edit`, { text: 'x' });
    expect(shape(editNote)).toBe(JSON.stringify({ status: 404, message: `Active annotation ${ORPHAN} not found` }));

    const note = await attempt(memberA, 'post', '/api/v1/annotations', {
      visualizationSpecId: ORPHAN_SPEC,
      text: 'x',
      author: 'e2e',
      target: { type: 'chart' },
    });
    expect(shape(note)).toBe(JSON.stringify({ status: 404, message: 'Visualization spec not found' }));
  });
});
