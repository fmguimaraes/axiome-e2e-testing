import { test, expect } from '@playwright/test';
import { RuleFamilyWorld, send } from '../AXI-1991/harness/world';
import { workspaceHeader } from '../AXI-1400/harness/api';

/**
 * AXI-3389 (epic AXI-2913; bug; SI-002 SI-017) — on a database built by migrations only, the
 * bootstrap admin's own workspace membership held the legacy `admin` role with no `roleId`, and
 * the legacy fallback map deliberately does NOT grant `semantic_profile:create` (OQ-17: only the
 * ORGANIZATION-scope "Super Admin" role does). Nothing ever created that role, so
 * `POST /api/v1/semantic-profiles` always returned 403 for everyone, on every fresh install.
 *
 * REVIEW ROUND 2 (B1): the first fix overwrote `workspace_members.role_id` with the Super
 * Admin role's id, which REPLACED the creator's full legacy Admin grant with Super Admin's much
 * smaller one — a bootstrap admin who could create a semantic profile could no longer, e.g.,
 * create a project. Round 2 kept the membership's `roleId` null and instead gave the creator an
 * ORGANIZATION-scope ASSIGNED-role grant of "Super Admin" (`user_role_assignments`, visible
 * through `GET /users/:id/roles`), unioned onto the workspace-derived permission set.
 *
 * REVIEW ROUND 2 (B2): the seeded Super Admin role was also missing `semantic_profile:read` — the
 * permission the detail, catalog, config and policy reads are gated on. Scenario 3389-5 below
 * exercises that gate (`GET /semantic-profiles/:id/detail`), but it does NOT prove B2: the creator
 * also holds `semantic_profile:read` through the ordinary workspace Admin set, so it stays green
 * without the Super Admin grant. B2 itself is proved by back `UT-USER-273802` (live database).
 * B2 is UNCHANGED by round 3 below.
 *
 * REVIEW ROUND 2, BOUNCE #2 (ROUND 3): round 2's own fix is REMOVED, not patched again — it had
 * two defects of its own. R2-1 (correctness): `user_role_assignments` is one row per
 * `(user, role)`, so the ASSIGNED-grant write only ever took for the FIRST organization a
 * platform admin created a workspace in. R2-2 (SECURITY, proven live): the organization-grant
 * union trusted `user_role_assignments.organizationId`, a value settable through the EXISTING
 * `POST /users/:id/roles` body with no enforced cross-organization guard
 * (`role_assign_foreign_organization` is `dry_run`-only) — an org-A admin could grant an org-B
 * member elevated workspace permissions in org-B. Round 3 deletes the `user_role_assignments`
 * write/read mechanism entirely; the platform-admin grant is now a pure function of the caller's
 * OWN verified JWT role (`isPlatformAdminRole`) plus a lookup, BY FIXED ID, of the seeded Super
 * Admin role's own declared permissions — no assignment row to read, so scenario 3389-2 below
 * (which asserted that row's visibility through `GET /users/:id/roles`) no longer has a mechanism
 * to assert and is REMOVED. Scenarios 3389-1/3389-3/3389-4/3389-5/3389-6 are unaffected — none of
 * them read or assert `user_role_assignments`.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md`, section AXI-3389.
 *
 * STATUS: AUTHORED, NOT RUN. It writes an organization, a workspace, a project and an
 * organization semantic profile, so it needs an isolated stack (never prod or the shared demo):
 *   API_BASE_URL=<...> npx playwright test tests/AXI-2913/AXI-3389-*
 */

/** The workspace API never serves a null `roleId`: it falls back to the seeded role of the enum. */
const SEEDED_ADMIN_ROLE_ID = '00000000-0000-0000-0000-000000000104';

let world: RuleFamilyWorld;
let organizationId: string;
let workspaceId: string;
let profileId: string;

test.describe.serial('AXI-3389 bootstrap admin can create an organization semantic profile @SI-002 @SI-017', () => {
  test.beforeAll(async () => {
    world = await RuleFamilyWorld.create();
    organizationId = await world.organization('AXI-3389');
    // Created as `world.admin` — the suite's bootstrap platform admin, the same actor a fresh
    // install's `BOOTSTRAP_ADMIN_EMAIL` seeds (AdminBootstrapService).
    workspaceId = await world.workspace('AXI-3389', organizationId);
  });

  test.afterAll(async () => {
    await world.dispose();
  });

  test("3389-1 — the creator membership stays the ordinary Admin role (B1 fix, never the Super Admin id)", async () => {
    const res = await send(world.admin, 'get', `/api/v1/workspaces/${workspaceId}`);
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    const self = (res.json.members ?? []).find((m: { userId: string }) => m.userId === world.adminUserId);
    expect(self, 'the creator is a member of the workspace it just created').toBeTruthy();
    expect(self.role, 'the legacy enum stays the authoritative admin tier').toBe('admin');
    expect(
      self.roleId,
      "AXI-3389 review round 2 (B1): the membership must stay the Admin role — overwriting it with " +
        'the Super Admin role id is exactly the regression that replaced the creator\'s full Admin ' +
        'grant with Super Admin\'s much smaller one',
    ).toBe(SEEDED_ADMIN_ROLE_ID);
  });

  // 3389-2 REMOVED (round 3): it asserted an ORGANIZATION-scope "Super Admin" entry visible
  // through `GET /users/:id/roles` — the `user_role_assignments` mechanism round 3 deletes
  // entirely (R2-1/R2-2). The platform-admin grant is now a pure function of the caller's JWT
  // role plus a by-id role-permissions lookup; there is no assignment row left to assert here.

  test('3389-3 — a project still creates (an ORDINARY Admin right — proves the B1 regression did not recur)', async () => {
    const projectId = await world.project('AXI-3389', workspaceId);
    expect(projectId, 'project creation uses an Admin-level right the Super Admin grant does not itself carry').toBeTruthy();
  });

  test('3389-4 — POST /semantic-profiles succeeds for the bootstrap admin on a fresh workspace (FR59)', async () => {
    const res = await send(
      world.admin,
      'post',
      '/api/v1/semantic-profiles',
      { key: `axi3389-profile-${Date.now()}`, displayName: 'AXI-3389 fixture profile' },
      workspaceHeader(workspaceId),
    );
    expect(
      res.status,
      `expected 201, got ${res.status}: ${JSON.stringify(res.json)} — a 403 here means the ` +
        "Super Admin role's permissions were not unioned onto this platform-admin caller",
    ).toBe(201);
    profileId = res.json.id;
    expect(profileId).toBeTruthy();
  });

  test("3389-5 — GET /semantic-profiles/:id/detail succeeds (gated on semantic_profile:read)", async () => {
    const res = await send(
      world.admin,
      'get',
      `/api/v1/semantic-profiles/${profileId}/detail`,
      undefined,
      workspaceHeader(workspaceId),
    );
    expect(
      res.status,
      `expected 200, got ${res.status}: ${JSON.stringify(res.json)} — a 403 here means ` +
        'the creator holds semantic_profile:read neither as workspace Admin nor as Super Admin',
    ).toBe(200);
    expect(res.json.id ?? res.json.profile?.id).toBe(profileId);
  });

  test("3389-6 — the organization's catalogue now lists the created profile", async () => {
    const res = await send(world.admin, 'get', '/api/v1/semantic-profiles', undefined, workspaceHeader(workspaceId));
    expect(res.status, JSON.stringify(res.json)).toBe(200);
    const keys = (res.json.profiles ?? res.json ?? []).map((p: { key?: string }) => p.key);
    expect(keys.some((k: string) => k?.startsWith('axi3389-profile-'))).toBe(true);
  });
});
