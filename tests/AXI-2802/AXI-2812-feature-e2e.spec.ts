import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { expect, test, request as apiRequest, type APIRequestContext, type Page } from '@playwright/test';
import { API_BASE_URL, BASE_URL } from '../../config/env';

const XLSX_FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'AXI-2810', 'two-sheets.xlsx');

/**
 * AXI-2812 (epic AXI-2802 — Semantic Profile Management, area A10): the FEATURE-LEVEL E2E
 * chain (AC70–AC72; AC73 is a documentation/traceability check, not a runtime scenario — see
 * `axiome-docs/manual-e2e/AXI-2802-Semantic-Profile-Management.md` § AXI-2812). Unlike the
 * per-area specs (AXI-2803..AXI-2811), this suite chains ACROSS areas in one run: seed →
 * copy/edit a profile → combine profiles on a project and a study → link a dataset → match →
 * read it back from a sibling surface. It is a cross-area smoke test, not a repeat of each
 * area's own exhaustive scenarios.
 *
 * E2E CONTRACT — the REAL pages in a real browser:
 *   - FRONT = `BASE_URL`: the branch's front-end on its own Vite (:5178, `CHOKIDAR_USEPOLLING=1`),
 *     never :5173;
 *   - API   = `API_BASE_URL`: the branch's backend sidecar (`axiome-axi2812-backend`, own
 *     RabbitMQ vhost `axi-2812`) whose organization AND user databases are the THROWAWAY
 *     `E2E_2812_DB` (default `axiome_axi2812`, a `pg_dump`/`pg_restore` clone of the demo
 *     database `axiome`, read only on the source).
 * Every product write goes through the UI or the branch's routes. The only SQL writes (on
 * `E2E_2812_DB` only, all undone in `afterAll`) are: one role admin's Mag4 membership is pointed
 * at (admin already holds `semantic_profile:manage_system`/`manage_access`/`read`/
 * `edit_org_variables` — only `create`/`update`/`archive` are added, unioned with the existing
 * set, exactly the AXI-2810 pattern) and an Investigator login the spec registers (there is no
 * standing Investigator login).
 */

const EMAIL = process.env.E2E_2812_EMAIL?.trim() || 'admin@cro-one.com';
const PASSWORD = process.env.E2E_2812_PASSWORD?.trim() || 'admin';
const STORY_DB = process.env.E2E_2812_DB?.trim() || 'axiome_axi2812';
const PG_CONTAINER = process.env.E2E_PG_CONTAINER ?? 'axiome-localhost';

if (!/^axiome_axi2812[a-z0-9_]*$/.test(STORY_DB)) throw new Error(`E2E_2812_DB must name a throwaway axiome_axi2812* database, got ${STORY_DB}`);
if (/:(3000|5173)$/.test(API_BASE_URL) || /:5173$/.test(BASE_URL)) throw new Error('AXI-2812 runs against the story sidecar and a worktree Vite, never the shared demo stack');

const WS = '8946e06a-4fe6-45ee-8d9a-58f7142e803a'; // Mag4
const WS_IO = '81bc7740-7dd0-45d6-9b8e-b7fdef861078'; // Public Datasets — IO Benchmarks (another organization)
const OTHER_WS = '3ec651af-a827-435b-8d67-8e4acd52ed7e'; // Plateforme Beacon — MIB v1 (another organization)
const RIAZ_PROJECT = 'ba5d1363-a7d3-485f-8907-6e046dfce514'; // Riaz 2017, immuno_oncology, IO Benchmarks
const RIAZ_DATASET = '5cc64377-1459-4bde-a7e2-65af8c29ef49';
const DEMO_2411 = '634d1c6d-4209-446a-aa0d-733d825c1fea'; // Mag4, immune_mediated_microbiota, finalised SAP
const DS_ORGANS = 'd111027c-e03b-48a7-9f2e-fe8282b24cf0'; // 03-organ-involvement.csv (Mag4), not yet linked
const FROZEN = 'immune_mediated';
const PAIR = ['immune_mediated', 'immune_mediated_microbiota']; // the one composable pair among the 5 seeded profiles
const INVESTIGATOR_ROLE_ID = '00000000-0000-0000-0000-000000000105';
const RUN = Date.now().toString(36);
const COPY_KEY = `e2e_2812_copy_${RUN}`;
const P = '/api/v1/semantic-profiles';
const PROFILE_PERMS = ['semantic_profile:create', 'semantic_profile:update', 'semantic_profile:archive'];
const INV_EMAIL = `axi2812-inv-${RUN}@axiome.local`;
const INV_PASSWORD = 'AXI2812-e2e-pw!';

let api: APIRequestContext;
let token: { access: string; refresh: string };
let orgId: string;
let membership: { id: string; roleId: string };
let editorRole: string | undefined;
let additionsKey: string;
const projects: { p?: string; p2?: string; r?: string } = {};
let investigator: { userId?: string; memberId?: string; access?: string; refresh?: string } = {};

// ─── helpers ─────────────────────────────────────────────────────────────────────────────────

function psql(statement: string): string[] {
  if (!STORY_DB.startsWith('axiome_axi2812')) throw new Error(`refusing SQL on ${STORY_DB}`);
  const out = execFileSync('docker', ['exec', '-i', PG_CONTAINER, 'psql', '-U', 'axiome', '-d', STORY_DB, '-v', 'ON_ERROR_STOP=1', '-At'], { input: statement, stdio: 'pipe' }).toString();
  return out.split('\n').map((l) => l.trim()).filter(Boolean);
}
const sql = (select: string) => psql(`SET search_path TO organization_svc; ${select}`).filter((l) => l !== 'SET');
const lit = (v: string) => {
  if (!/^[A-Za-z0-9_.:@+ -]+$/.test(v)) throw new Error(`unsafe literal: ${v}`);
  return `'${v}'`;
};

interface Answer { status: number; body: any }
async function call(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', p: string, data?: unknown, ws = WS): Promise<Answer> {
  const res = await api.fetch(`${API_BASE_URL}${p}`, { method, headers: { 'X-Workspace-Id': ws }, timeout: 60_000, ...(data === undefined ? {} : { data }) });
  const raw = await res.text();
  let body: any = raw;
  try { body = JSON.parse(raw); } catch { /* text */ }
  return { status: res.status(), body };
}

function makeRole(name: string, perms: string[]): string {
  const [id] = sql(
    `INSERT INTO user_svc.roles (id, name, description, permissions, scope, updated_at, created_by) ` +
      `VALUES (gen_random_uuid()::text, ${lit(name)}, 'AXI-2812 E2E', '${JSON.stringify(perms)}'::jsonb, 'WORKSPACE', now(), 'e2e:axi-2812') RETURNING id`,
  );
  return id;
}

async function pointMembershipAt(roleId: string): Promise<void> {
  sql(`UPDATE workspace_members SET role_id = ${lit(roleId)} WHERE id = ${lit(membership.id)}`);
  const [expected] = sql(`SELECT permissions::text FROM user_svc.roles WHERE id = ${lit(roleId)}`);
  const want = (JSON.parse(expected) as string[]).filter((p) => p.startsWith('semantic_profile:')).sort();
  await expect.poll(async () => {
    const me = await call('GET', '/api/v1/workspace-permissions/me');
    return ((me.body?.permissions ?? []) as string[]).filter((p) => p.startsWith('semantic_profile:')).sort();
  }, { timeout: 90_000, intervals: [2_000] }).toEqual(want);
}

async function newProject(name: string, profileIds: string[], ws = WS): Promise<string> {
  const created = await call('POST', '/api/v1/projects', { name, workspaceId: ws, semanticProfileIds: profileIds }, ws);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  return created.body.id;
}

async function login(email: string, password: string): Promise<{ access: string; refresh: string }> {
  const anon = await apiRequest.newContext();
  const res = await anon.post(`${API_BASE_URL}/api/v1/auth/login`, { data: { email, password } });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken, refreshToken } = await res.json();
  await anon.dispose();
  return { access: accessToken, refresh: refreshToken };
}

async function signIn(page: Page, ws = WS, as: { access: string; refresh: string } = token): Promise<void> {
  await page.addInitScript(([access, refresh, org, w]) => {
    localStorage.setItem('access_token', access);
    localStorage.setItem('refresh_token', refresh);
    localStorage.setItem('axiome-top-org', org);
    localStorage.setItem('axiome-active-workspace', w);
  }, [as.access, as.refresh, orgId, ws] as const);
}

const resolved = async (key: string, ws = WS) => {
  const r = await call('GET', `${P}/${key}/resolved`, undefined, ws);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
};

interface FieldMapping { sourceField: string; canonicalField: string | null; matchedAlias: string | null; status: string }
const fieldMappings = async (projectId: string, datasetId: string, ws = WS): Promise<FieldMapping[]> => {
  const r = await call('GET', `/api/v1/projects/${projectId}/datasets/${datasetId}/field-mappings`, undefined, ws);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
};

// ─── suite ───────────────────────────────────────────────────────────────────────────────────

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 240_000 });

test.beforeAll(async () => {
  token = await login(EMAIL, PASSWORD);
  api = await apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${token.access}` } });
  const [adminId] = sql(`SELECT id FROM user_svc.users WHERE email = ${lit(EMAIL)}`);
  [orgId] = sql(`SELECT owner_organization_id FROM workspaces WHERE id = ${lit(WS)}`);
  additionsKey = `additions_${orgId.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
  const [row] = sql(`SELECT id || '|' || role_id FROM workspace_members WHERE workspace_id = ${lit(WS)} AND user_id = ${lit(adminId)}`);
  const [id, roleId] = row.split('|');
  membership = { id, roleId };
  const [adminPerms] = sql(`SELECT permissions::text FROM user_svc.roles WHERE id = ${lit(roleId)}`);
  const admin: string[] = JSON.parse(adminPerms);
  editorRole = makeRole(`E2E 2812 profile editor ${RUN}`, Array.from(new Set([...admin, ...PROFILE_PERMS])));
  await pointMembershipAt(editorRole);

  // Investigator login — this throwaway database only.
  const reg = await api.post(`${API_BASE_URL}/api/v1/auth/register`, {
    data: { email: INV_EMAIL, password: INV_PASSWORD, firstName: 'AXI2812', lastName: 'Investigator' },
  });
  expect(reg.ok(), `register ${INV_EMAIL} → ${reg.status()}`).toBeTruthy();
  const [invUserId] = sql(`SELECT id FROM user_svc.users WHERE email = ${lit(INV_EMAIL)}`);
  const [memberId] = sql(
    `INSERT INTO workspace_members (id, workspace_id, user_id, organization_id, role, invited_by, role_id) ` +
      `VALUES (gen_random_uuid()::text, ${lit(WS)}, ${lit(invUserId)}, ${lit(orgId)}, 'viewer', 'e2e:axi-2812', ${lit(INVESTIGATOR_ROLE_ID)}) RETURNING id`,
  );
  investigator = { userId: invUserId, memberId };
  const loggedIn = await login(INV_EMAIL, INV_PASSWORD);
  investigator.access = loggedIn.access;
  investigator.refresh = loggedIn.refresh;
});

test.afterAll(async () => {
  test.setTimeout(240_000);
  for (const [key, id] of Object.entries(projects)) {
    if (id) await call('DELETE', `/api/v1/projects/${id}`, undefined, key === 'r' ? OTHER_WS : WS);
  }
  if (investigator.memberId) sql(`DELETE FROM workspace_members WHERE id = ${lit(investigator.memberId)}`);
  // Restore access to the pair in case 2812.9 left it revoked, then drop the copy and the role.
  await call('PUT', `${P}/access/${PAIR[1]}`, undefined, WS);
  await call('POST', `${P}/${COPY_KEY}/archive`, undefined, WS);
  if (membership) sql(`UPDATE workspace_members SET role_id = ${lit(membership.roleId)} WHERE id = ${lit(membership.id)}`);
  if (editorRole) sql(`DELETE FROM user_svc.roles WHERE id = ${lit(editorRole)}`);
  await api?.dispose();
});

test('AXI-2812.1 AC70 — seed twice is a no-op the second time @SI-014 @SI-010', async () => {
  const before = sql(`SELECT count(*) FROM semantic_profiles WHERE scope = 'system'`)[0];
  const first = await call('POST', `${P}/seed`);
  expect(first.status, JSON.stringify(first.body)).toBe(200);
  const second = await call('POST', `${P}/seed`);
  expect(second.status, JSON.stringify(second.body)).toBe(200);
  const after = sql(`SELECT count(*) FROM semantic_profiles WHERE scope = 'system'`)[0];
  expect(after).toBe(before);
});

test('AXI-2812.2 AC70 FR19 FR46 — copy a system profile into the organization @SI-014 @SI-010', async () => {
  const created = await call('POST', P, { key: COPY_KEY, displayName: `E2E AXI-2812 copy ${RUN}`, copyFrom: { profileId: FROZEN } });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const [src, copy] = await Promise.all([resolved(FROZEN), resolved(COPY_KEY)]);
  expect(copy.profile.version).toBe('1.0.0');
  expect(copy.canonicalFields.sort()).toEqual(src.canonicalFields.sort());
});

test('AXI-2812.3 AC70 FR49 FR63 — add a variable from a CSV sample and from an XLSX sample @SI-030 @SI-010 @SI-065', async ({ page }) => {
  await signIn(page);
  await page.goto(`${BASE_URL}/admin/semantic-profiles/${COPY_KEY}`);
  await expect(page.getByTestId('semantic-profile-detail')).toHaveAttribute('data-profile-id', COPY_KEY, { timeout: 30_000 });

  await page.getByTestId('semantic-profile-sample-open').click();
  await expect(page.getByTestId('sap-sample-drawer')).toBeVisible();
  await page.getByTestId('sap-sample-drawer').locator('input[type="file"]').setInputFiles({
    name: 'e2e-2812.csv', mimeType: 'text/csv', buffer: Buffer.from('e2e_2812_marker,patient_id\n1.0,P01\n2.0,P02\n'),
  });
  await expect(page.getByTestId('sap-sample-row-e2e_2812_marker')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('sap-sample-row-e2e_2812_marker-check').check();
  await page.getByTestId('sap-sample-add').click();
  await expect(page.getByTestId('sap-sample-drawer')).toHaveCount(0);
  await expect(page.getByTestId('semantic-profile-field-e2e_2812_marker')).toBeVisible();
  await page.getByTestId('semantic-profile-review').click();
  await expect(page.getByTestId('semantic-profile-save')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('semantic-profile-save').click();
  await expect(page.getByTestId('semantic-profile-notice')).toContainText('Saved version', { timeout: 30_000 });

  const xlsx = {
    name: 'two-sheets.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: fs.readFileSync(XLSX_FIXTURE),
  };
  await page.getByTestId('semantic-profile-sample-open').click();
  await expect(page.getByTestId('sap-sample-drawer')).toBeVisible();
  await page.getByTestId('sap-sample-drawer').locator('input[type="file"]').setInputFiles(xlsx);
  await expect(page.getByTestId('semantic-sheet-picker')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('semantic-sheet-picker-Data').click();
  await page.getByTestId('semantic-sheet-picker-confirm').click();
  await expect(page.getByTestId('sap-sample-row-il6_pg_ml')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('sap-sample-row-il6_pg_ml-check').check();
  await page.getByTestId('sap-sample-add').click();
  await expect(page.getByTestId('semantic-profile-field-il6_pg_ml')).toBeVisible();
  await page.getByTestId('semantic-profile-review').click();
  await expect(page.getByTestId('semantic-profile-save')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('semantic-profile-save').click();
  await expect(page.getByTestId('semantic-profile-notice')).toContainText('Saved version', { timeout: 30_000 });

  const r = await resolved(COPY_KEY);
  expect(r.canonicalFields).toContain('e2e_2812_marker');
  expect(r.canonicalFields).toContain('il6_pg_ml');
});

test('AXI-2812.4 AC70 FR41 FR46 FR63 — combine two profiles on a project and a study; link a dataset; both are matched @SI-014 @SI-013 @SI-002 @SI-030', async ({ page }) => {
  await signIn(page);
  await page.goto(`${BASE_URL}/projects/new`);
  await page.locator('input[placeholder="Enter project name"]').fill(`E2E AXI-2812 P ${RUN}`);
  if (await page.getByTestId('project-create-workspace-fixed').count() === 0) {
    await page.locator('select').filter({ has: page.locator('option', { hasText: 'Select a workspace' }) }).selectOption(WS);
  }
  await expect(page.getByTestId('semantic-profile-picker-select')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('semantic-profile-picker-select').selectOption(PAIR[0]);
  await page.getByTestId('semantic-profile-picker-add-another').click();
  await page.getByTestId(`semantic-profile-picker-checkbox-${PAIR[1]}`).check();
  await page.getByRole('button', { name: 'Create Project' }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+$/, { timeout: 30_000 });
  projects.p = page.url().split('/projects/')[1];
  const created = await call('GET', `/api/v1/projects/${projects.p}`);
  expect(created.body.semanticProfileIds?.slice().sort()).toEqual([...PAIR].sort());

  // Through the Investigator surface — same create route (`createStudyPayload`), the dialog is
  // a thin wrapper over it; exercised directly to avoid duplicating the dialog UI flow AXI-2811
  // already covers (owner scope note: this suite chains across areas, not re-proves each one).
  const invApi = await apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${investigator.access}` } });
  const invCreated = await invApi.fetch(`${API_BASE_URL}/api/v1/projects`, {
    method: 'POST', headers: { 'X-Workspace-Id': WS },
    data: { name: `E2E AXI-2812 Study ${RUN}`, workspaceId: WS, createdBy: investigator.userId, semanticProfileIds: PAIR },
  });
  expect(invCreated.status(), await invCreated.text()).toBe(201);
  const invBody = await invCreated.json();
  projects.p2 = invBody.id; // reused as the second project to delete; replaced by the real P2 in 2812.10
  expect((invBody.semanticProfileIds ?? []).slice().sort()).toEqual([...PAIR].sort());
  await invApi.dispose();

  const link = await call('POST', `/api/v1/projects/${projects.p}/datasets`, { datasetId: DS_ORGANS });
  expect(link.status, JSON.stringify(link.body)).toBe(201);
  const mapping = await fieldMappings(projects.p!, DS_ORGANS);
  const contract = await call('GET', `/api/v1/projects/${projects.p}/semantic-contract`);
  expect(contract.status, JSON.stringify(contract.body)).toBe(200);
  expect(contract.body.profile?.members ?? contract.body.profile?.id).toBeTruthy();
  const matchedFields = mapping.filter((m) => m.status === 'matched').map((m) => m.canonicalField as string);
  expect(matchedFields.length).toBeGreaterThan(0);
  for (const f of matchedFields) expect(contract.body.canonicalFields).toContain(f);
  // `matched ⊆ contract` is latently green on its own — matching is computed against the
  // contract, so it holds for a single profile too. Prove the COMBINED vocabulary directly:
  // the contract must expose BOTH profiles' canonical fields, including fields unique to the
  // second one ("both profiles' canonical fields are reachable, not just the first one's").
  const [firstProfile, secondProfile] = await Promise.all([resolved(PAIR[0]), resolved(PAIR[1])]);
  const contractFields: string[] = contract.body.canonicalFields;
  for (const f of firstProfile.canonicalFields as string[]) expect(contractFields).toContain(f);
  for (const f of secondProfile.canonicalFields as string[]) expect(contractFields).toContain(f);
  const onlyInSecond = (secondProfile.canonicalFields as string[]).filter((f) => !(firstProfile.canonicalFields as string[]).includes(f));
  expect(onlyInSecond.length, 'the second profile must add canonical fields the first lacks').toBeGreaterThan(0);
  for (const f of onlyInSecond) expect(contractFields).toContain(f);
});

test('AXI-2812.5 AC71 NFR2 — an existing finalised study on immune_mediated_microbiota keeps its readiness @SI-014 @SI-013 @SI-017', async () => {
  const [sapId, versionId] = sql(
    `SELECT s.id || '|' || v.id FROM saps s JOIN sap_versions v ON v.sap_id = s.id ` +
      `WHERE s.project_id = ${lit(DEMO_2411)} AND v.status = 'final' ORDER BY v.id LIMIT 1`,
  )[0].split('|');
  const qd = await call('GET', `/api/v1/projects/${DEMO_2411}/saps/${sapId}/versions/${versionId}/question-data`);
  expect(qd.status, JSON.stringify(qd.body)).toBe(200);
  expect(Array.isArray(qd.body.questions)).toBe(true);
  expect(qd.body.questions.length).toBeGreaterThan(0);
  for (const q of qd.body.questions) {
    expect(q.resolution, JSON.stringify(q)).toBeTruthy();
    expect(q.resolution.unmatched ?? []).toEqual([]);
  }
});

test('AXI-2812.6 AC71 NFR2 — an existing immuno_oncology project keeps its matched columns @SI-014 @SI-013', async () => {
  const mapping = await fieldMappings(RIAZ_PROJECT, RIAZ_DATASET, WS_IO);
  expect(mapping.length).toBeGreaterThan(0);
  const matched = mapping.filter((m) => m.status === 'matched');
  expect(matched.length, JSON.stringify(mapping)).toBeGreaterThan(0);
  const contract = await call('GET', `/api/v1/projects/${RIAZ_PROJECT}/semantic-contract`, undefined, WS_IO);
  expect(contract.status, JSON.stringify(contract.body)).toBe(200);
  expect(contract.body.profile?.key ?? contract.body.profile?.id).toBe('immuno_oncology');
});

test('AXI-2812.7 AC72 FR35 — cross-organization 404, never 403 @SI-014 @SI-002', async () => {
  // COPY_KEY (2812.2) is Mag4's own organization-scope copy, not granted to the OTHER
  // organization (WS_IO): read it from WS_IO and expect the same 404 as an unknown id
  // (no scope leak — never 403, which would confirm the id exists to an outsider).
  const fromOtherOrg = await call('GET', `${P}/${COPY_KEY}/resolved`, undefined, WS_IO);
  const unknown = await call('GET', `${P}/e2e_2812_unknown_${RUN}/resolved`, undefined, WS_IO);
  expect(fromOtherOrg.status).toBe(404);
  expect(fromOtherOrg.status).toBe(unknown.status);
});

test('AXI-2812.8 AC72 FR62 — a frozen profile\'s edit is refused @SI-014 @SI-010', async () => {
  const before = sql(`SELECT count(*) FROM semantic_profile_versions v JOIN semantic_profiles p ON p.id = v.profile_id WHERE p.key = ${lit(FROZEN)}`)[0];
  const refused = await call('POST', `${P}/${FROZEN}/versions`, { baseVersion: '1.0.0', manifest: { display_name: 'x' } });
  expect(refused.status, JSON.stringify(refused.body)).toBe(409);
  expect(JSON.stringify(refused.body)).toContain('frozen');
  const after = sql(`SELECT count(*) FROM semantic_profile_versions v JOIN semantic_profiles p ON p.id = v.profile_id WHERE p.key = ${lit(FROZEN)}`)[0];
  expect(after).toBe(before);
});

test('AXI-2812.9 AC72 FR69 — a revoke is refused while a project selects it; then succeeds once freed @SI-014 @SI-002', async () => {
  // PAIR[1] is selected by dozens of real projects in this demo-data clone (not just P) — the
  // revoke-while-selected REFUSAL is proven against it, naming P among the blockers.
  const blocked = await call('DELETE', `${P}/access/${PAIR[1]}`);
  expect(blocked.status, JSON.stringify(blocked.body)).toBe(409);
  expect(JSON.stringify(blocked.body)).toContain(projects.p!);

  // The round trip ("then succeeds once freed") is proven on a profile no project of this
  // organization selects (`oncology`, 0 selections in this clone) — freeing PAIR[1] of every
  // one of its dozens of real selecting projects is out of this suite's scope (it is itself a
  // non-regression fixture for other areas' E2E).
  const grant = await call('PUT', `${P}/access/oncology`);
  expect(grant.status, JSON.stringify(grant.body)).toBe(200);
  const revoked = await call('DELETE', `${P}/access/oncology`);
  expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
});

test('AXI-2812.10 AC72 FR72 — a project-level variable addition is seen by a sibling project only @SI-031 @SI-010', async ({ page }) => {
  await signIn(page);
  await page.goto(`${BASE_URL}/projects/${projects.p}/profile-variables`);
  await expect(page.getByTestId('project-variables-page')).toBeVisible({ timeout: 30_000 });
  const label = `E2E 2812 marker ${RUN}`;
  await page.getByTestId('profile-extension-new-field-label').fill(label);
  await page.getByTestId('profile-extension-add-field').click();
  // OQ-12 — this project uses only frozen profiles: confirm creating/reusing the organization's
  // additions profile (an in-app `alertdialog`, not a native `window.confirm`).
  const offer = page.getByTestId('project-variables-additions-accept');
  if (await offer.count()) await offer.click();
  await expect(page.getByTestId('project-variables-notice')).toContainText('Saved version', { timeout: 30_000 });
  const fieldKey = `e2e_2812_marker_${RUN}`.replace(/[^a-z0-9_]/g, '_'); // best-effort guess of the server's slug
  const additions = await resolved(additionsKey);
  const addedField = additions.canonicalFields.find((f: string) => additions.vocabulary?.[f] === label) ?? fieldKey;

  const sibling = await newProject(`E2E AXI-2812 P2 ${RUN}`, [...PAIR, additionsKey], WS);
  projects.p2 = sibling;
  const siblingVars = await call('GET', `${P}/projects/${sibling}/variables`);
  expect(siblingVars.status, JSON.stringify(siblingVars.body)).toBe(200);
  const siblingFields = (siblingVars.body.profiles ?? []).flatMap((pr: any) => (pr.fields ?? []).map((f: any) => f.field));
  expect(siblingFields).toContain(addedField);

  const other = await newProject(`E2E AXI-2812 R ${RUN}`, [FROZEN], OTHER_WS);
  projects.r = other;
  const otherVars = await call('GET', `${P}/projects/${other}/variables`, undefined, OTHER_WS);
  expect(otherVars.status, JSON.stringify(otherVars.body)).toBe(200);
  const otherFields = (otherVars.body.profiles ?? []).flatMap((pr: any) => (pr.fields ?? []).map((f: any) => f.field));
  expect(otherFields).not.toContain(addedField);
});
