import { expect, test, type APIResponse } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { PrivateProjectsWorld, type Actor } from '../AXI-2265/private-projects-fixtures';

/**
 * AXI-2638 (epic AXI-2630 — Investigator On Shared Principles New Path; FR22-FR25, L3) —
 * a caller holding `mapping:confirm_binding` (AXI-1221, FR44 — design note §13 flag F2) used to
 * be able to append a project-scoped canonical field to the project's own semantic-profile
 * extension through the data spec. The right is deliberately NOT held by the Investigator
 * (review round 1 bounce, BLOCKING 2) — FR22's Investigator use is an owner decision still
 * pending, same treatment as L6/L13, and is not settled by widening a permission here.
 *
 * AXI-2811 (epic AXI-2802 — FR75, AC57, OQ-11) RETIRED the write: the organization service
 * now answers 410 `project_extension_retired` unconditionally (after the same project-scope
 * check, before any body is inspected) and mints no revision. The replacement is the project's
 * ORGANIZATION profile variables page (`POST projects/:projectId/variables`,
 * `semantic_profile:edit_org_variables`) — a DIFFERENT permission, actor set and route, owned by
 * AXI-2803's spec, not this one. This spec therefore now proves the RETIREMENT itself (AXI-2816):
 * every scenario that used to assert the write succeeded or was validated now asserts the 410
 * refusal and that the project's semantic contract is left untouched by it — the write path is
 * gone, not merely re-gated. AXI-2638.4 (permission denial) is UNCHANGED: the gateway's
 * `@RequirePermission(mapping:confirm_binding)` guard still runs BEFORE the request ever reaches
 * the organization service's retirement check, so a caller without the right still gets a 403
 * naming it, never a 410.
 *
 * Scenarios: `axiome-docs/manual-e2e/AXI-2630-Profile-Extension.md` § AXI-2638
 * (4.1, 4.2, 4.3, 5.1, 5.2) — re-derived for the post-AXI-2811 truth.
 *
 * E2E CONTRACT — every route REAL on the gateway: sign-in, fixture workspace, throwaway
 * WORKSPACE roles holding exactly the rights a scenario needs, a project with its workspace's
 * default semantic profile. No double.
 *
 * Authored against the real gateway/org-service contract
 * (`apps/gateway/src/proxy/semantic-profiles.controller.ts#addExtension`,
 * `apps/organization-service/src/semantic-profiles/semantic-profiles.message.controller.ts#addExtension`).
 * Run live against a stack built from this branch (AXI-2816):
 * `npx playwright test tests/AXI-2630/AXI-2638-*`.
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 180_000 });

let world: PrivateProjectsWorld;
let editor: Actor;
const actors: Record<string, Actor> = {};
const RIGHT_SETS: Record<string, string[]> = {
  reader: ['project:read', 'sap:read'],
  binder: ['project:read', 'sap:read', 'mapping:confirm_binding'],
};

async function newProject(label: string): Promise<string> {
  // AXI-2647 fix (2026-11-18, running this spec for the first time per the coordinator's
  // ask): `PrivateProjectsWorld.create()`'s throwaway workspace has no `defaultProfileId`
  // policy set, so a project created with no explicit `semanticProfileId` gets `null` and
  // `addProfileExtension` 400s "Project has no semantic profile to extend" — the header
  // comment's "a project with its workspace's default semantic profile" contract needs an
  // explicit id until the fixture workspace itself carries a default. `immune_mediated` is a
  // real, stable platform profile id (`config/profiles/immune_mediated.json`); any valid
  // profile works here since this workspace sets no `allowedProfileIds` restriction.
  const res = await editor.api.post(apiUrl('/api/v1/projects'), {
    data: { name: `E2E AXI-2638 ${label} ${Date.now()}`, workspaceId: world.workspaceId, semanticProfileIds: ['immune_mediated'] },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (res.json() as Promise<{ id: string }>).then((b) => b.id);
}

async function expectRefusedFor(res: APIResponse, permission: string, what: string): Promise<void> {
  const text = await res.text();
  expect(res.status(), `${what}: ${text}`).toBe(403);
  expect(text, what).toContain(permission);
}

// AXI-2816: the one assertion every post-AXI-2811 scenario in this file shares — the write is
// GONE (410), naming its own retirement code, regardless of who calls it or what body they send.
async function expectRetired(res: APIResponse, what: string): Promise<void> {
  const text = await res.text();
  expect(res.status(), `${what}: ${text}`).toBe(410);
  expect(text, what).toContain('project_extension_retired');
}

interface SemanticContract { profile: { id: string; configVersion?: string }; canonicalFields: string[] }

async function contractOf(a: Actor, projectId: string): Promise<SemanticContract> {
  const res = await a.api.get(apiUrl(`/api/v1/projects/${projectId}/semantic-contract`));
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
}

test.beforeAll(async () => {
  world = await PrivateProjectsWorld.create();
  editor = await world.actor('editor');
  await world.addMember(editor, 'editor');
  for (const [label, permissions] of Object.entries(RIGHT_SETS)) {
    const roleId = await world.workspaceRole(`AXI-2638 ${label}`, permissions);
    actors[label] = await world.actor(label);
    await world.addMember(actors[label], { roleId });
  }
  await world.leaveWorkspace();
});

test.afterAll(async () => {
  for (const a of [editor, ...Object.values(actors)]) await a?.api.dispose();
  await world?.dispose();
});

test.describe('AXI-2638 per-project semantic-profile extension @SI-014 @SI-032', () => {
  test('AXI-2638.1 AXI-2811 a binder holding mapping:confirm_binding still gets 410 project_extension_retired; the contract is untouched @SI-014', async () => {
    // Arrange
    const projectId = await newProject('extend');
    const before = await contractOf(editor, projectId);

    // Act — the exact request that used to mint revision 1 (AC19)
    const res = await actors.binder.api.post(apiUrl(`/api/v1/semantic-profiles/projects/${projectId}/extensions`), {
      data: { packs: [{ registry_id: `canonical_fields.project.${projectId}.v1`, fields: [`project.${projectId}.custom_titer`] }] },
    });

    // Assert — retired, not merely denied: the permission that used to authorize this write is
    // held, and the call still never reaches a write.
    await expectRetired(res, 'POST extensions with mapping:confirm_binding (formerly AC19)');
    const after = await contractOf(editor, projectId);
    expect(after.canonicalFields).toEqual(before.canonicalFields);
    expect(after.profile.configVersion).toBe(before.profile.configVersion);
  });

  test('AXI-2638.2 AXI-2811 a second, back-to-back call is retired exactly like the first — no revision is ever minted to accumulate onto @SI-014', async () => {
    // Arrange
    const projectId = await newProject('revise');
    const before = await contractOf(editor, projectId);
    const first = await actors.binder.api.post(apiUrl(`/api/v1/semantic-profiles/projects/${projectId}/extensions`), {
      data: { packs: [{ registry_id: `canonical_fields.project.${projectId}.v1`, fields: [`project.${projectId}.field_one`] }] },
    });
    await expectRetired(first, 'POST extensions, first call (formerly revision 1)');

    // Act — the call that used to append a second field onto the first's revision (FR25)
    const second = await actors.binder.api.post(apiUrl(`/api/v1/semantic-profiles/projects/${projectId}/extensions`), {
      data: { packs: [{ registry_id: `canonical_fields.project.${projectId}.v2`, fields: [`project.${projectId}.field_two`] }] },
    });

    // Assert — still retired, and since no revision was ever minted by either call there is
    // nothing to accumulate: the contract matches the project's state before either call.
    await expectRetired(second, 'POST extensions, second call (formerly revision 2)');
    const after = await contractOf(editor, projectId);
    expect(after.canonicalFields).toEqual(before.canonicalFields);
  });

  test('AXI-2638.3 AXI-2811 retirement fires before the body is ever inspected — even a shadowing field gets 410, not the old 400 @SI-014', async () => {
    // Arrange
    const projectId = await newProject('shadow');
    const before = await contractOf(editor, projectId);

    // Act — names `arm`, a platform canonical field of the default profile, with no project
    // namespace: the exact body that used to trigger AC20's 400 shape/namespace/shadow refusal.
    const res = await actors.binder.api.post(apiUrl(`/api/v1/semantic-profiles/projects/${projectId}/extensions`), {
      data: { packs: [{ registry_id: `canonical_fields.project.${projectId}.v1`, fields: ['arm'] }] },
    });

    // Assert — 410, never the old 400: the scope check runs, then the route refuses
    // unconditionally, so a malformed/shadowing body gets the SAME refusal as a well-formed one
    // (AXI-2638.1). The platform field stays unchanged either way.
    await expectRetired(res, 'POST extensions with a shadowing field (formerly AC20)');
    const after = await contractOf(editor, projectId);
    expect(after.canonicalFields).toEqual(before.canonicalFields);
  });

  test('AXI-2638.4 AC19 without mapping:confirm_binding the write is refused naming the right; sap:read alone cannot write @SI-014', async () => {
    // Arrange
    const projectId = await newProject('denied');

    // Act
    const res = await actors.reader.api.post(apiUrl(`/api/v1/semantic-profiles/projects/${projectId}/extensions`), {
      data: { packs: [{ registry_id: `canonical_fields.project.${projectId}.v1`, fields: [`project.${projectId}.denied_field`] }] },
    });

    // Assert
    await expectRefusedFor(res, 'mapping:confirm_binding', 'POST extensions with sap:read only');
  });
});
