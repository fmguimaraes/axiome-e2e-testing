import { expect, test } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { PrivateProjectsWorld } from '../AXI-2265/private-projects-fixtures';

/**
 * AXI-2547 (epic AXI-2733 — Human-Guided FR75, AC69, EC40; SAP FR81, AC47; owner ruling D40,
 * OQ71, 2026-11-26) — the LAST story of the suggestion track. `sap:suggested_questions` is
 * seeded on NO role by default (AXI-2539) and stays that way FOREVER by design (D40): there is
 * no migration that grants it automatically once the suggestion-quality guards land. The
 * deliverable is that it is GRANTABLE through the normal role/permission admin surface
 * (`POST`/`PATCH /api/v1/roles` — the same endpoint `EditRoleModal.tsx` calls) and that a holder
 * then passes (BUG-98: before this story no workspace role held it at all, so the only way to
 * exercise the "ON" path — e.g. for AXI-2561's kill-switch test — was a platform-admin bypass,
 * which proves nothing about the permission itself).
 *
 * This spec grants/revokes the permission on a THROWAWAY custom workspace role (never the
 * seeded Investigator row — no shared-state cleanup needed) and proves the full chain flips:
 * `GET /workspace-permissions/me` (what the front-end block/Plan-tab section reads,
 * `hasSuggestedQuestionsCapability` — unit-tested in `suggestedQuestions.test.ts`
 * UT-INVESTIGATOR-9118/9119 and `ProjectSapSuggestedQuestions.test.tsx` UT-FE-ADMIN-8553/8555)
 * and `POST .../opening-templates/suggestions` (the endpoint itself) both refuse without the
 * permission and both admit a holder. No dataset ingestion is needed — `OpeningScopedDataset`
 * only checks `dataset.datasetId`/`columns` shape before stamping; the suggestion CONTENT is out
 * of this story's scope (AXI-2541-2545/2593 own suggestion quality).
 *
 * "The Questions page" named by EC40/AC69 is AXI-2545 (status: not yet built as of this story) —
 * not exercised here; see `axiome-docs/manual-e2e/AXI-2733-Suggested-Questions-Gate.md`.
 *
 * Self-provisioned (AXI-2267/AXI-2561 precedent): a fresh throwaway workspace, no seeded role
 * touched, nothing shared with another spec.
 */

const SUGGESTIONS_PATH = '/api/v1/guided-analysis/opening-templates/suggestions';
const ME_PATH = '/api/v1/workspace-permissions/me';
const SUGGESTED_QUESTIONS_PERMISSION = 'sap:suggested_questions';

test.describe.configure({ mode: 'serial', timeout: 120_000 });

let world: PrivateProjectsWorld;
let roleId: string;
let member: { userId: string; api: import('@playwright/test').APIRequestContext };
let projectId: string;

test.beforeAll(async () => {
  world = await PrivateProjectsWorld.create();
  // Starts WITHOUT the permission — mirrors today's Investigator role (BUG-98's default state),
  // granted through `GUIDED_ANALYSIS_VIEW` only, like the Investigator holds view by default.
  roleId = await world.workspaceRole('AXI-2547 base', ['guided_analysis:view']);
  member = await world.actor('member');
  await world.addMember(member, { roleId });
  const proj = await world.admin.post(apiUrl('/api/v1/projects'), {
    data: { name: 'AXI-2547 fixture project', workspaceId: world.workspaceId },
    headers: { 'X-Workspace-Id': world.workspaceId },
  });
  expect(proj.ok(), await proj.text()).toBe(true);
  projectId = (await proj.json()).id;
});

test.afterAll(async () => {
  await world?.dispose();
});

function suggestBody() {
  return { projectId, dataset: { datasetId: '00000000-0000-0000-0000-00000000bad5', columns: [] } };
}

async function grantPermission(): Promise<void> {
  const res = await world.admin.patch(apiUrl(`/api/v1/roles/${roleId}`), {
    data: { permissions: ['guided_analysis:view', SUGGESTED_QUESTIONS_PERMISSION] },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

async function revokePermission(): Promise<void> {
  const res = await world.admin.patch(apiUrl(`/api/v1/roles/${roleId}`), {
    data: { permissions: ['guided_analysis:view'] },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

test.describe('AXI-2547 — sap:suggested_questions is grantable and flips the block/endpoint @SI-011 @SI-001 @SI-010', () => {
  test('AC2547.1 — AC69/EC40: without the permission, GET workspace-permissions/me omits it and the endpoint refuses', async () => {
    const me = await (await member.api.get(apiUrl(ME_PATH))).json();
    expect(me.permissions).not.toContain(SUGGESTED_QUESTIONS_PERMISSION);

    const res = await member.api.post(apiUrl(SUGGESTIONS_PATH), { data: suggestBody() });
    expect(res.status()).toBe(403);
  });

  test('AC2547.2 — D40/BUG-98: the normal role admin surface (PATCH /roles/:id) grants it, and a holder passes', async () => {
    await grantPermission();

    await expect
      .poll(async () => {
        const me = await (await member.api.get(apiUrl(ME_PATH))).json();
        return me.permissions as string[];
      }, { message: 'workspace-permissions/me must reflect the saved role grant', timeout: 15_000 })
      .toContain(SUGGESTED_QUESTIONS_PERMISSION);

    await expect
      .poll(
        async () => (await member.api.post(apiUrl(SUGGESTIONS_PATH), { data: suggestBody() })).status(),
        { message: 'the suggestions endpoint must admit a holder of sap:suggested_questions', timeout: 15_000 },
      )
      .toBe(200);
  });

  test('AC2547.3 — revoking through the same surface refuses again (fail closed, no automatic re-grant)', async () => {
    await revokePermission();

    await expect
      .poll(async () => {
        const me = await (await member.api.get(apiUrl(ME_PATH))).json();
        return me.permissions as string[];
      }, { message: 'workspace-permissions/me must drop the revoked grant', timeout: 15_000 })
      .not.toContain(SUGGESTED_QUESTIONS_PERMISSION);

    await expect
      .poll(
        async () => (await member.api.post(apiUrl(SUGGESTIONS_PATH), { data: suggestBody() })).status(),
        { message: 'the suggestions endpoint must refuse once revoked', timeout: 15_000 },
      )
      .toBe(403);
  });

  test('AC2547.4 — a second grant+revoke cycle on the SAME role id is idempotent (no stuck cache, no leaked grant)', async () => {
    await grantPermission();
    await expect
      .poll(async () => (await member.api.post(apiUrl(SUGGESTIONS_PATH), { data: suggestBody() })).status(), {
        timeout: 15_000,
      })
      .toBe(200);

    await revokePermission();
    await expect
      .poll(async () => (await member.api.post(apiUrl(SUGGESTIONS_PATH), { data: suggestBody() })).status(), {
        timeout: 15_000,
      })
      .toBe(403);
  });
});
