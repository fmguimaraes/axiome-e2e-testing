import { execFileSync } from 'child_process';
import { expect, test, request as apiRequest, type APIRequestContext, type Page, type Request } from '@playwright/test';
import { API_BASE_URL, BASE_URL } from '../../config/env';
import { silenceTours } from '../AXI-1904/harness/tours';

/**
 * AXI-2814 (epic AXI-2802 — Semantic Profile Management, area A11; owner ruling 12): field clashes
 * between combined profiles are resolved at selection — keep one definition, or rename definitions
 * into project fields — instead of refused. Scenarios: `axiome-docs/manual-e2e/AXI-2802-Semantic-
 * Profile-Management.md` § AXI-2814 (2814.1–2814.7).
 *
 * E2E CONTRACT — the REAL pickers in a real browser:
 *   - FRONT = `BASE_URL`: the branch's front-end on its own Vite (5174+, own cacheDir), never :5173;
 *   - API   = `API_BASE_URL`: the branch's backend sidecar (`axiome-axi2814-backend`, own RabbitMQ
 *     vhost `axi-2814`) whose organization AND user databases are the THROWAWAY `E2E_2814_DB`
 *     (default `axiome_axi2814`, a pg_dump/pg_restore clone of the demo database).
 * Every product write goes through the UI or the branch's routes. Every clashing pair of SYSTEM
 * profiles also claims a header token for two fields (refused before A12; since AXI-2815 those ask
 * instead, but some pairs still carry an override re-point), so the combination that
 * SAVES is two organization profiles this spec creates through the CRUD routes, defining `visit_<run>`
 * with different labels and disjoint header aliases. The only SQL writes (on `E2E_2814_DB` only, all
 * undone in `afterAll` except 2814.7's hold, released through the product): one role admin's Mag4
 * membership is pointed at (the seeded Admin role does not hold `semantic_profile:create/update`, as
 * in AXI-2810), the Investigator membership + project grant of a login the spec registers (no Investigator login
 * exists otherwise, as in AXI-2811), and 2814.7's hold — the seed run that sets it is proven by
 * UT-SRV2-2814-060..064; a live seed would rewrite the platform's system profiles.
 */

const EMAIL = process.env.E2E_2814_EMAIL?.trim() || 'admin@cro-one.com';
const PASSWORD = process.env.E2E_2814_PASSWORD?.trim() || 'admin';
const STORY_DB = process.env.E2E_2814_DB?.trim() || 'axiome_axi2814';
const PG_CONTAINER = process.env.E2E_PG_CONTAINER ?? 'axiome-localhost';

if (!/^axiome_axi2814[a-z0-9_]*$/.test(STORY_DB)) throw new Error(`E2E_2814_DB must name a throwaway axiome_axi2814* database, got ${STORY_DB}`);
if (/:(3000|5173)$/.test(API_BASE_URL) || /:5173$/.test(BASE_URL)) throw new Error('AXI-2814 runs against the story sidecar and a worktree Vite, never the shared demo stack');

const WS = '8946e06a-4fe6-45ee-8d9a-58f7142e803a'; // Mag4
const INVESTIGATOR_ROLE_ID = '00000000-0000-0000-0000-000000000105';
const RUN = Date.now().toString(36);
const P = '/api/v1/semantic-profiles';
const A = `axi2814_a_${RUN}`;
const B = `axi2814_b_${RUN}`;
const VISIT = `visit_${RUN}`;
const A_SCORE = `a_score_${RUN}`;
const B_SCORE = `b_score_${RUN}`;
const LABEL = { a: 'Visit (A)', b: 'Study visit (B)' };
const RENAMED = 'b_visit';
const INV_EMAIL = `axi2814-inv-${RUN}@axiome.local`;
const INV_PASSWORD = 'AXI2814-e2e-pw!';
const KEEP_A = { field: VISIT, choice: 'keep', profileId: A };
const KEEP_B = { field: VISIT, choice: 'keep', profileId: B };

let api: APIRequestContext;
let token: { access: string; refresh: string };
let orgId: string;
let membership: { id: string; roleId: string } | undefined;
let editorRole: string | undefined;
const projects: Record<string, string | undefined> = {};
const investigator: { userId?: string; memberId?: string; grantId?: string; session?: { access: string; refresh: string } } = {};

// ─── helpers ─────────────────────────────────────────────────────────────────────────────────

function psql(statement: string): string[] {
  if (!STORY_DB.startsWith('axiome_axi2814')) throw new Error(`refusing SQL on ${STORY_DB}`);
  const out = execFileSync('docker', ['exec', '-i', PG_CONTAINER, 'psql', '-U', 'axiome', '-d', STORY_DB, '-v', 'ON_ERROR_STOP=1', '-At'], { input: statement, stdio: 'pipe' }).toString();
  return out.split('\n').map((l) => l.trim()).filter(Boolean);
}
const sql = (select: string) => psql(`SET search_path TO organization_svc; ${select}`).filter((l) => l !== 'SET');
const lit = (v: string) => {
  if (!/^[A-Za-z0-9_.:@+ -]+$/.test(v)) throw new Error(`unsafe literal: ${v}`);
  return `'${v}'`;
};

interface Answer { status: number; body: any }
async function call(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', p: string, data?: unknown, as: APIRequestContext = api): Promise<Answer> {
  const res = await as.fetch(`${API_BASE_URL}${p}`, { method, headers: { 'X-Workspace-Id': WS }, timeout: 60_000, ...(data === undefined ? {} : { data }) });
  const raw = await res.text();
  let body: any = raw;
  try { body = JSON.parse(raw); } catch { /* text */ }
  return { status: res.status(), body };
}

async function login(email: string, password: string): Promise<{ access: string; refresh: string }> {
  const anon = await apiRequest.newContext();
  const res = await anon.post(`${API_BASE_URL}/api/v1/auth/login`, { data: { email, password } });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken, refreshToken } = await res.json();
  await anon.dispose();
  return { access: accessToken, refresh: refreshToken };
}

async function signIn(page: Page, as: { access: string; refresh: string } = token, activeProject?: string): Promise<void> {
  await page.addInitScript(([access, refresh, org, w, p]) => {
    localStorage.setItem('access_token', access);
    localStorage.setItem('refresh_token', refresh);
    localStorage.setItem('axiome-top-org', org);
    localStorage.setItem('axiome-active-workspace', w);
    if (p) localStorage.setItem('axiome-active-project', p);
  }, [as.access, as.refresh, orgId, WS, activeProject ?? ''] as const);
}

/** One organization profile of one own pack: canonical fields, labels and header aliases. */
async function orgProfile(key: string, fields: Record<string, { label: string; aliases: string[] }>, baseVersion: string | null): Promise<Answer> {
  const own = `${key}__fields`;
  return call('POST', `${P}/${key}/versions`, {
    baseVersion,
    manifest: { packs: [own] },
    registries: [
      { registry_id: `canonical_fields.${own}.v1`, fields: Object.keys(fields) },
      { registry_id: `vocabulary.${own}.v1`, labels: Object.fromEntries(Object.entries(fields).map(([f, s]) => [f, s.label])) },
      { registry_id: `aliases.${own}.v1`, entries: Object.fromEntries(Object.entries(fields).map(([f, s]) => [f, s.aliases])) },
    ],
  });
}

const versionsOf = (key: string) => sql(`SELECT v.version FROM semantic_profile_versions v JOIN semantic_profiles p ON p.id = v.profile_id WHERE p.key = ${lit(key)} ORDER BY v.created_at`);
const extensionRevisions = (projectId: string) => sql(`SELECT count(*) FROM project_semantic_profile_extensions WHERE project_id = ${lit(projectId)}`)[0];
const project = async (id: string) => {
  const r = await call('GET', `/api/v1/projects/${id}`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
};
const contract = async (id: string) => {
  const c = await call('GET', `/api/v1/projects/${id}/semantic-contract`);
  expect(c.status, JSON.stringify(c.body)).toBe(200);
  return c.body;
};
async function createProject(name: string, ids: string[], resolutions?: unknown[]): Promise<Answer> {
  return call('POST', '/api/v1/projects', { name, workspaceId: WS, semanticProfileIds: ids, ...(resolutions ? { semanticProfileResolutions: resolutions } : {}) });
}

/** Ticks `first` then `second` in the shared FR46 picker. */
async function tickPair(page: Page, first: string, second: string): Promise<void> {
  await expect(page.getByTestId('semantic-profile-picker-select')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('semantic-profile-picker-select').selectOption(first);
  await page.getByTestId('semantic-profile-picker-add-another').click();
  await page.getByTestId(`semantic-profile-picker-checkbox-${second}`).check();
}

/** Points admin's Mag4 membership at a role, then waits until the gateway (60 s cache) serves it. */
async function pointMembershipAt(roleId: string): Promise<void> {
  sql(`UPDATE workspace_members SET role_id = ${lit(roleId)} WHERE id = ${lit(membership!.id)}`);
  const [expected] = sql(`SELECT permissions::text FROM user_svc.roles WHERE id = ${lit(roleId)}`);
  const want = (JSON.parse(expected) as string[]).filter((x) => x.startsWith('semantic_profile:')).sort();
  await expect.poll(async () => {
    const me = await call('GET', '/api/v1/workspace-permissions/me');
    return ((me.body?.permissions ?? []) as string[]).filter((x) => x.startsWith('semantic_profile:')).sort();
  }, { timeout: 90_000, intervals: [2_000] }).toEqual(want);
}

const isCreate = (r: Request) => r.url().endsWith('/api/v1/projects') && r.method() === 'POST';
const isProfilePatch = (id: string) => (r: Request) => r.url().endsWith(`/api/v1/projects/${id}/profile`) && r.method() === 'PATCH';

// ─── suite ───────────────────────────────────────────────────────────────────────────────────

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 180_000 });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  token = await login(EMAIL, PASSWORD);
  api = await apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${token.access}` } });
  await silenceTours(token.access);
  [orgId] = sql(`SELECT owner_organization_id FROM workspaces WHERE id = ${lit(WS)}`);
  const [adminId] = sql(`SELECT id FROM user_svc.users WHERE email = ${lit(EMAIL)}`);
  const [row] = sql(`SELECT id || '|' || role_id FROM workspace_members WHERE workspace_id = ${lit(WS)} AND user_id = ${lit(adminId)}`);
  const [id, roleId] = row.split('|');
  membership = { id, roleId };
  const [adminPerms] = sql(`SELECT permissions::text FROM user_svc.roles WHERE id = ${lit(roleId)}`);
  const perms = Array.from(new Set([...(JSON.parse(adminPerms) as string[]), 'semantic_profile:create', 'semantic_profile:update']));
  [editorRole] = sql(
    `INSERT INTO user_svc.roles (id, name, description, permissions, scope, updated_at, created_by) ` +
      `VALUES (gen_random_uuid()::text, ${lit(`E2E 2814 profile editor ${RUN}`)}, 'AXI-2814 E2E', '${JSON.stringify(perms)}'::jsonb, 'WORKSPACE', now(), 'e2e:axi-2814') RETURNING id`,
  );
  await pointMembershipAt(editorRole!);
  for (const [key, name] of [[A, 'A'], [B, 'B']] as const) {
    const created = await call('POST', P, { key, displayName: `E2E 2814 ${name} ${RUN}` });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
  }
  const a = await orgProfile(A, { [VISIT]: { label: LABEL.a, aliases: [`visit_a_${RUN}`] }, [A_SCORE]: { label: 'A score', aliases: [`a_score_hdr_${RUN}`] } }, null);
  expect(a.status, JSON.stringify(a.body)).toBe(201);
  const b = await orgProfile(B, { [VISIT]: { label: LABEL.b, aliases: [`visit_b_${RUN}`] }, [B_SCORE]: { label: 'B score', aliases: [`b_score_hdr_${RUN}`] } }, null);
  expect(b.status, JSON.stringify(b.body)).toBe(201);
});

test.afterAll(async () => {
  test.setTimeout(180_000);
  if (investigator.grantId) sql(`DELETE FROM project_access_grants WHERE id = ${lit(investigator.grantId)}`);
  if (investigator.memberId) sql(`DELETE FROM workspace_members WHERE id = ${lit(investigator.memberId)}`);
  for (const id of Object.values(projects)) if (id) await call('DELETE', `/api/v1/projects/${id}`);
  if (membership) sql(`UPDATE workspace_members SET role_id = ${lit(membership.roleId)} WHERE id = ${lit(membership.id)}`);
  if (editorRole) sql(`DELETE FROM user_svc.roles WHERE id = ${lit(editorRole)}`);
  await api?.dispose();
});

test('AXI-2814.1 AC74 FR83 FR84 — the create picker lists the clash with each definition; Create waits for a choice @SI-030 @SI-031 @SI-010 @SI-014', async ({ page }) => {
  const check = await call('POST', `${P}/combination`, { profileIds: [A, B] });
  expect(check.status, JSON.stringify(check.body)).toBe(200);
  expect(check.body.composes).toBe(false);
  expect(check.body.clashes.map((c: any) => [c.field, [...c.profileIds].sort()])).toEqual([[VISIT, [A, B].sort()]]);
  expect(Object.fromEntries(check.body.clashes[0].definitions.map((d: any) => [d.profileId, d.label]))).toEqual({ [A]: LABEL.a, [B]: LABEL.b });
  expect(check.body.issues.map((i: any) => [i.rule, i.key])).toEqual([['field-clash', VISIT]]);

  await signIn(page);
  await page.goto(`${BASE_URL}/projects/new`);
  await page.locator('input[placeholder="Enter project name"]').fill(`E2E AXI-2814 P1 ${RUN}`);
  await tickPair(page, A, B);
  const clash = page.getByTestId(`field-clash-${VISIT}`);
  await expect(clash).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId(`field-clash-${VISIT}-definition-${A}`)).toContainText(`“${LABEL.a}”`);
  await expect(page.getByTestId(`field-clash-${VISIT}-definition-${B}`)).toContainText(`“${LABEL.b}”`);
  for (const id of [`keep-${A}`, `keep-${B}`, `rename-keep-${A}`, `rename-keep-${B}`, 'rename-all']) {
    await expect(page.getByTestId(`field-clash-${VISIT}-${id}`)).toBeEnabled();
  }
  await expect(page.getByTestId('field-clash-unresolved')).toHaveText(`Still to choose: ${VISIT}`);
  await expect(page.getByTestId('project-create-submit')).toBeDisabled();

  await page.getByTestId(`field-clash-${VISIT}-keep-${A}`).check();
  await expect(page.getByTestId('field-clash-unresolved')).toHaveCount(0);
  await expect(page.getByTestId('project-create-submit')).toBeEnabled({ timeout: 30_000 });

  const [req] = await Promise.all([page.waitForRequest(isCreate), page.getByTestId('project-create-submit').click()]);
  expect(req.postDataJSON().semanticProfileResolutions).toEqual([KEEP_A]);
  await page.waitForURL(/\/projects\/[0-9a-f-]+$/, { timeout: 30_000 });
  projects.p1 = page.url().split('/').pop()!;
});

test('AXI-2814.2 AC75 NFR11 — the kept definition is served; [B, A] with the same choice is the same identity; no choice is refused @SI-014 @SI-013 @SI-010', async () => {
  const p1 = await project(projects.p1!);
  expect(new Set(p1.semanticProfileIds)).toEqual(new Set([A, B]));
  expect(p1.semanticProfileResolutions).toEqual([KEEP_A]);
  expect(p1.semanticProfileClashPending).toBe(false);
  const c1 = await contract(projects.p1!);
  expect(c1.fallbackMode).toBe(false);
  expect(c1.profile.members).toEqual([A, B].sort());
  expect(c1.vocabulary[VISIT]).toBe(LABEL.a);
  expect(c1.canonicalFields).toEqual(expect.arrayContaining([VISIT, A_SCORE, B_SCORE]));

  const p2 = await createProject(`E2E AXI-2814 P2 ${RUN}`, [B, A], [KEEP_A]);
  expect(p2.status, JSON.stringify(p2.body)).toBe(201);
  projects.p2 = p2.body.id;
  expect((await contract(projects.p2!)).profile.configVersion).toBe(c1.profile.configVersion);

  const keepB = await createProject(`E2E AXI-2814 P2b ${RUN}`, [A, B], [KEEP_B]);
  expect(keepB.status, JSON.stringify(keepB.body)).toBe(201);
  projects.p2b = keepB.body.id;
  const cb = await contract(projects.p2b!);
  expect(cb.vocabulary[VISIT]).toBe(LABEL.b);
  expect(cb.profile.configVersion).not.toBe(c1.profile.configVersion);

  const name = `E2E AXI-2814 refused ${RUN}`;
  const refused = await createProject(name, [A, B]);
  expect(refused.status, JSON.stringify(refused.body)).toBe(400);
  expect(String(refused.body.message)).toContain('profile_combination_refused');
  expect(refused.body.errors).toEqual([expect.objectContaining({ rule: 'field-clash', key: VISIT })]);
  expect(sql(`SELECT count(*) FROM projects WHERE name = ${lit(name)}`)[0]).toBe('0');
});

test('AXI-2814.3 AC76 EC27 FR85 — Settings renames B\'s definition into a project field; no profile or extension is written @SI-030 @SI-014 @SI-013', async ({ page }) => {
  const versionsBefore = { a: versionsOf(A), b: versionsOf(B) };
  const extBefore = extensionRevisions(projects.p1!);
  await signIn(page);
  await page.goto(`${BASE_URL}/projects/${projects.p1}/settings`);
  await expect(page.getByTestId(`field-clash-${VISIT}-keep-${A}`)).toBeChecked({ timeout: 30_000 });
  // The stored choice, unchanged, is not a change: Save only appears once something differs.
  await expect(page.getByTestId('project-settings-general-save')).toHaveCount(0);

  await page.getByTestId(`field-clash-${VISIT}-rename-keep-${A}`).check();
  await page.getByTestId(`field-clash-${VISIT}-rename-key-${B}`).fill(RENAMED);
  await page.getByTestId(`field-clash-${VISIT}-rename-label-${B}`).fill('B visit');
  await expect(page.getByTestId(`field-clash-${VISIT}-rename-${B}`)).toContainText(`project.${projects.p1}.${RENAMED}`);
  await expect(page.getByTestId('project-settings-general-save')).toBeEnabled({ timeout: 30_000 });
  const [req] = await Promise.all([page.waitForRequest(isProfilePatch(projects.p1!)), page.getByTestId('project-settings-general-save').click()]);
  const rename = { field: VISIT, choice: 'rename', renames: [{ profileId: B, key: RENAMED, label: 'B visit' }] };
  const sent = req.postDataJSON();
  expect(new Set(sent.profileIds)).toEqual(new Set([A, B]));
  expect(sent.resolutions).toEqual([rename]);
  expect(sent.profileId).toBeUndefined();

  await expect.poll(async () => (await project(projects.p1!)).semanticProfileResolutions, { timeout: 30_000 }).toEqual([rename]);
  const c = await contract(projects.p1!);
  const served = `project.${projects.p1}.${RENAMED}`;
  expect(c.canonicalFields).toEqual(expect.arrayContaining([VISIT, served]));
  expect(c.vocabulary[VISIT]).toBe(LABEL.a);
  expect(c.vocabulary[served]).toBe('B visit');
  // B's aliases travel with the renamed field — the served contract carries no alias map; proven by UT-SRV2-2814-045.
  expect({ a: versionsOf(A), b: versionsOf(B) }).toEqual(versionsBefore);
  expect(extensionRevisions(projects.p1!)).toBe(extBefore);
  const [superseded] = sql(`SELECT choice || '|' || superseded_reason FROM project_semantic_profile_resolutions WHERE project_id = ${lit(projects.p1!)} AND superseded_at IS NOT NULL`);
  expect(superseded).toBe('keep|replaced');

  // EC27 — a renamed key that is already a field of the combined profiles is refused, named.
  const taken = await call('PATCH', `/api/v1/projects/${projects.p1}/profile`, {
    profileIds: [A, B],
    resolutions: [{ field: VISIT, choice: 'rename', renames: [{ profileId: B, key: B_SCORE, label: 'B visit' }] }],
  });
  expect(taken.status, JSON.stringify(taken.body)).toBe(400);
  expect(taken.body.errors.map((e: any) => e.rule)).toContain('field-clash-rename-key-taken');
  expect((await project(projects.p1!)).semanticProfileResolutions).toEqual([rename]);
});

test('AXI-2814.4 FR84 FR46 — the Investigator New study and Settings pickers offer the same choices @SI-030 @SI-032 @SI-031', async ({ page }) => {
  const anon = await apiRequest.newContext();
  const reg = await anon.post(`${API_BASE_URL}/api/v1/auth/register`, { data: { email: INV_EMAIL, password: INV_PASSWORD, firstName: 'AXI2814', lastName: 'Investigator' } });
  expect(reg.ok(), `register → ${reg.status()} ${await reg.text()}`).toBeTruthy();
  await anon.dispose();
  [investigator.userId] = sql(`SELECT id FROM user_svc.users WHERE email = ${lit(INV_EMAIL)}`);
  [investigator.memberId] = sql(`INSERT INTO workspace_members (id, workspace_id, user_id, organization_id, role, invited_by, role_id) VALUES ` +
    `(gen_random_uuid()::text, ${lit(WS)}, ${lit(investigator.userId!)}, ${lit(orgId)}, 'viewer', 'e2e:axi-2814', ${lit(INVESTIGATOR_ROLE_ID)}) RETURNING id`);
  [investigator.grantId] = sql(`INSERT INTO project_access_grants (id, project_id, user_id, level, granted_by, granted_at) VALUES ` +
    `(gen_random_uuid()::text, ${lit(projects.p2!)}, ${lit(investigator.userId!)}, 'editor', 'e2e:axi-2814', now()) RETURNING id`);
  investigator.session = await login(INV_EMAIL, INV_PASSWORD);
  await silenceTours(investigator.session.access);

  await signIn(page, investigator.session, projects.p2);
  await page.goto(`${BASE_URL}/investigator/home`);
  await page.getByTestId('investigator-project-select').click({ timeout: 30_000 });
  await page.getByTestId('investigator-new-study').click();
  await page.getByTestId('new-study-name').fill(`E2E AXI-2814 study ${RUN}`);
  await tickPair(page, A, B);
  await expect(page.getByTestId(`field-clash-${VISIT}`)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('new-study-create')).toBeDisabled();
  await page.getByTestId(`field-clash-${VISIT}-keep-${A}`).check();
  await expect(page.getByTestId('new-study-create')).toBeEnabled({ timeout: 30_000 });
  const [req, res] = await Promise.all([
    page.waitForRequest(isCreate),
    page.waitForResponse((r) => isCreate(r.request())),
    page.getByTestId('new-study-create').click(),
  ]);
  expect(req.postDataJSON().semanticProfileResolutions).toEqual([KEEP_A]);
  expect(res.status()).toBe(201);
  projects.study = (await res.json()).id;
  expect((await project(projects.study!)).semanticProfileResolutions).toEqual([KEEP_A]);

  await page.evaluate((p) => localStorage.setItem('axiome-active-project', p), projects.study!);
  await page.goto(`${BASE_URL}/investigator/settings`);
  await expect(page.getByTestId(`field-clash-${VISIT}-keep-${A}`)).toBeChecked({ timeout: 30_000 });
  await page.getByTestId(`field-clash-${VISIT}-keep-${B}`).check();
  await expect(page.getByTestId('project-settings-general-save')).toBeEnabled({ timeout: 30_000 });
  const [patch] = await Promise.all([page.waitForRequest(isProfilePatch(projects.study!)), page.getByTestId('project-settings-general-save').click()]);
  expect(patch.postDataJSON().resolutions).toEqual([KEEP_B]);
  await expect.poll(async () => (await project(projects.study!)).semanticProfileResolutions, { timeout: 30_000 }).toEqual([KEEP_B]);
});

test('AXI-2814.5 AC77 FR41 — immune_mediated + oncology lists its clashes and, keeping oncology, stays refused on its override re-point (amended AXI-2815: header tokens ask, never refuse) @SI-014 @SI-010 @SI-030', async ({ page }) => {
  const pair = ['immune_mediated', 'oncology'];
  const first = await call('POST', `${P}/combination`, { profileIds: pair });
  expect(first.status, JSON.stringify(first.body)).toBe(200);
  const fields: string[] = first.body.clashes.map((c: any) => c.field);
  expect(fields).toEqual(['cohort_arm', 'response_status', 'timepoint']);
  expect(first.body.issues.filter((i: any) => i.rule === 'field-clash').map((i: any) => i.key)).toEqual(fields);

  const resolutions = fields.map((field) => ({ field, choice: 'keep', profileId: 'oncology' }));
  const second = await call('POST', `${P}/combination`, { profileIds: pair, resolutions });
  expect(second.status, JSON.stringify(second.body)).toBe(200);
  expect(second.body.composes).toBe(false);
  // AXI-2815 (ruling 12, FR87): the shared header tokens no longer refuse — they are listed as
  // columns that will ask; only the override re-pointing oncology's `group` stays refused.
  expect(second.body.issues.map((i: any) => `${i.rule}:${i.key}`)).toEqual(['alias-override-repoints-other-profile:group']);
  expect((second.body.askingColumns as { token: string }[]).map((a) => a.token)).toEqual(expect.arrayContaining(['biomarker', 'expression']));

  await signIn(page);
  await page.goto(`${BASE_URL}/projects/new`);
  await page.locator('input[placeholder="Enter project name"]').fill(`E2E AXI-2814 refused pair ${RUN}`);
  await tickPair(page, 'immune_mediated', 'oncology');
  for (const field of fields) {
    await expect(page.getByTestId(`field-clash-${field}`)).toBeVisible({ timeout: 30_000 });
    await page.getByTestId(`field-clash-${field}-keep-oncology`).check();
  }
  await expect(page.getByTestId('field-clash-unresolved')).toHaveCount(0);
  const errors = page.getByTestId('semantic-profile-picker-check-errors');
  await expect(errors).toContainText('overrides "group" to "disease_group"', { timeout: 30_000 });
  await expect(errors).not.toContainText('biomarker');
  await expect(page.getByTestId('project-create-submit')).toBeDisabled();
});

test('AXI-2814.6 OQ-7 AC78 FR57 — an organization save adding a clash a project has no choice for is refused 409, naming the project @SI-014 @SI-010', async () => {
  const before = versionsOf(B);
  const latest = before[before.length - 1];
  const saved = await orgProfile(B, {
    [VISIT]: { label: LABEL.b, aliases: [`visit_b_${RUN}`] },
    [B_SCORE]: { label: 'B score', aliases: [`b_score_hdr_${RUN}`] },
    [A_SCORE]: { label: 'Score of A, as B labels it', aliases: [`a_score_b_hdr_${RUN}`] },
  }, latest);
  expect(saved.status, JSON.stringify(saved.body)).toBe(409);
  expect(String(saved.body.message)).toContain('profile_version_breaks_selection');
  expect(String(saved.body.message)).toContain(projects.p1!);
  expect(saved.body.errors).toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'field-clash', key: A_SCORE, projectId: projects.p1 })]));
  expect(versionsOf(B)).toEqual(before);
});

test('AXI-2814.7 FR86 AC78 — a project held "clash to resolve" keeps its versions, is not re-matched, and is released by resolving it @SI-014 @SI-013 @SI-030', async ({ page }) => {
  const p3 = await createProject(`E2E AXI-2814 P3 ${RUN}`, [A, B], [KEEP_A]);
  expect(p3.status, JSON.stringify(p3.body)).toBe(201);
  projects.p3 = p3.body.id;
  const servedBefore = (await contract(projects.p3!)).profile.configVersion;
  // The hold, written as the seed writes it (UT-SRV2-2814-060..064): each selected key on its current version.
  sql(`UPDATE project_semantic_profiles s SET held_version_id = (SELECT v.id FROM semantic_profile_versions v JOIN semantic_profiles p ON p.id = v.profile_id ` +
    `WHERE p.key = s.profile_key ORDER BY v.created_at DESC LIMIT 1), held_at = now() WHERE s.project_id = ${lit(projects.p3!)}`);
  expect((await project(projects.p3!)).semanticProfileClashPending).toBe(true);
  expect((await contract(projects.p3!)).profile.configVersion).toBe(servedBefore);

  const asked = await call('POST', `${P}/projects/${projects.p3}/rematch`);
  expect(asked.status, JSON.stringify(asked.body)).toBe(202);
  await expect.poll(async () => (await call('GET', `${P}/projects/${projects.p3}/rematch`)).body?.status, { timeout: 60_000 }).toBe('succeeded');
  const run = (await call('GET', `${P}/projects/${projects.p3}/rematch`)).body;
  expect(run.report.outcome).toBe('clash_to_resolve');

  await signIn(page);
  await page.goto(`${BASE_URL}/projects/${projects.p3}/settings`);
  await expect(page.getByTestId('semantic-profile-clash-pending')).toContainText('Clash to resolve.', { timeout: 30_000 });
  await expect(page.getByTestId(`field-clash-${VISIT}-keep-${A}`)).toBeChecked({ timeout: 30_000 });
  await expect(page.getByTestId('project-settings-general-save')).toBeEnabled({ timeout: 30_000 });
  const [req] = await Promise.all([page.waitForRequest(isProfilePatch(projects.p3!)), page.getByTestId('project-settings-general-save').click()]);
  expect(req.postDataJSON().resolutions).toEqual([KEEP_A]);
  await expect.poll(async () => (await project(projects.p3!)).semanticProfileClashPending, { timeout: 30_000 }).toBe(false);
  expect(sql(`SELECT count(*) FROM project_semantic_profiles WHERE project_id = ${lit(projects.p3!)} AND held_version_id IS NOT NULL`)[0]).toBe('0');
  await expect(page.getByTestId('semantic-profile-clash-pending')).toHaveCount(0, { timeout: 30_000 });
});
