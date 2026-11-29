import { execFileSync } from 'child_process';
import { randomUUID } from 'crypto';
import { expect, test, request as apiRequest, type APIRequestContext, type Page } from '@playwright/test';
import { API_BASE_URL, BASE_URL } from '../../config/env';
import { silenceTours } from '../AXI-1904/harness/tours';

/**
 * AXI-2820 (epic AXI-2802 — Semantic Profile Management, area A12; owner ruling 12): an
 * Investigator holding the permission that gates the column-meanings PUT opens
 * `ColumnMeaningModal` IN PLACE from every investigator-surface "meaning to choose" link —
 * never navigating to the team-only `/project-datasets` route, which `SurfaceGate` never
 * registers for him. Scenarios: `axiome-docs/manual-e2e/AXI-2802-Semantic-Profile-Management.md`
 * § AXI-2820 (2820.1–2820.2).
 *
 * E2E CONTRACT — the REAL surfaces in a real browser:
 *   - FRONT = `BASE_URL`: the branch's front-end on its own Vite (5174+, own cacheDir), never :5173;
 *   - API   = `API_BASE_URL`: the branch's backend sidecar (`axiome-axi2820-backend`, own RabbitMQ
 *     vhost `axi-2820`, own `axiome-axi2820-*` buckets) whose organization AND user databases are the
 *     THROWAWAY `E2E_2820_DB` (default `axiome_axi2820`, a pg_dump/pg_restore clone of the demo).
 * Reuses AXI-2815's pair (oncology + immunology) and its profiled dataset
 * (`01_patient_id_clean.csv`) whose `expression` column asks. The Investigator is a REAL
 * self-registered user (`/api/v1/auth/register` with a freshly generated, random per-run
 * credential + the real `/login` page), added to the workspace with the real Investigator role
 * (`role_id`, never a role-NAME string — AC4) via one throwaway-DB SQL insert (no platform-admin
 * invite flow exists yet for this clone) and made the dataset's own uploader (`dataset:upload`
 * own-reach — the Investigator default role holds no `dataset:link`; confirmed by reading
 * `DatasetLinkGuard` and this clone's role/permission tables). Every product write for the
 * SCENARIOS THEMSELVES goes through the UI or an authenticated API call; SQL on `E2E_2820_DB` is
 * read-only except that one membership/ownership seed.
 */

const ADMIN_EMAIL = process.env.E2E_2820_ADMIN_EMAIL?.trim() || 'admin@cro-one.com';
const ADMIN_PASSWORD = process.env.E2E_2820_ADMIN_PASSWORD?.trim() || 'admin';
const STORY_DB = process.env.E2E_2820_DB?.trim() || 'axiome_axi2820';
const PG_CONTAINER = process.env.E2E_PG_CONTAINER ?? 'axiome-localhost';
const INVESTIGATOR_ROLE_ID = '00000000-0000-0000-0000-000000000105'; // user_svc.roles "Investigator"

if (!/^axiome_axi2820[a-z0-9_]*$/.test(STORY_DB)) throw new Error(`E2E_2820_DB must name a throwaway axiome_axi2820* database, got ${STORY_DB}`);
if (/:(3000|5173)$/.test(API_BASE_URL) || /:5173$/.test(BASE_URL)) throw new Error('AXI-2820 runs against the story sidecar and a worktree Vite, never the shared demo stack');

const WS = '81bc7740-7dd0-45d6-9b8e-b7fdef861078'; // Public Datasets — IO Benchmarks
const DS = '0c84041d-25ea-4e5e-9b2c-3716d004ec98'; // 01_patient_id_clean.csv (profiled)
const PAIR = ['oncology', 'immunology'];
const RUN = Date.now().toString(36);
const P = '/api/v1/semantic-profiles';
const EXPRESSION_CANDIDATES = [{ field: 'expression_value', profileIds: ['oncology'] }, { field: 'value', profileIds: ['immunology'] }];

let adminApi: APIRequestContext;
let adminAccessToken: string;
let orgId: string;
let keepOncology: { field: string; choice: 'keep'; profileId: string }[] = [];
let investigator: { userId: string; email: string; generatedSecret: string; accessToken: string };
const projects: Record<string, string | undefined> = {};

// ─── helpers ─────────────────────────────────────────────────────────────────────────────────

function psql(statement: string): string[] {
  if (!STORY_DB.startsWith('axiome_axi2820')) throw new Error(`refusing SQL on ${STORY_DB}`);
  const out = execFileSync('docker', ['exec', '-i', PG_CONTAINER, 'psql', '-U', 'axiome', '-d', STORY_DB, '-v', 'ON_ERROR_STOP=1', '-At'], { input: statement, stdio: 'pipe' }).toString();
  return out.split('\n').map((l) => l.trim()).filter(Boolean);
}
const sql = (select: string) => psql(`SET search_path TO organization_svc; ${select}`).filter((l) => l !== 'SET');
const lit = (v: string) => {
  if (!/^[A-Za-z0-9_.:@+ -]+$/.test(v)) throw new Error(`unsafe literal: ${v}`);
  return `'${v}'`;
};

interface Answer { status: number; body: any }
async function call(api: APIRequestContext, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', p: string, data?: unknown): Promise<Answer> {
  const res = await api.fetch(`${API_BASE_URL}${p}`, { method, headers: { 'X-Workspace-Id': WS }, timeout: 60_000, ...(data === undefined ? {} : { data }) });
  const raw = await res.text();
  let body: any = raw;
  try { body = JSON.parse(raw); } catch { /* text */ }
  return { status: res.status(), body };
}

async function login(email: string, secret: string): Promise<string> {
  const anon = await apiRequest.newContext();
  const res = await anon.post(`${API_BASE_URL}/api/v1/auth/login`, { data: { email, password: secret } });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await anon.dispose();
  return accessToken as string;
}

/**
 * A REAL self-registered Investigator (never `world.actor`, so the spec keeps the real,
 * freshly-generated per-run credential for the real login page). Membership + the real
 * Investigator ROLE (never a role-name guess, AC4) is seeded directly because this throwaway
 * clone has no platform-admin invite flow to drive it through the UI/API yet.
 */
async function createInvestigator(): Promise<{ userId: string; email: string; generatedSecret: string; accessToken: string }> {
  const email = `axi2820-investigator-${Date.now()}-${Math.floor(Math.random() * 1e6)}@axiome.local`;
  // Freshly generated per run, never a fixed literal — composed to satisfy the real password
  // policy (one upper, one lower, one digit) without being a dictionary-guessable string.
  const generatedSecret = `Ax${randomUUID().replace(/-/g, '')}9`;
  const bootstrap = await apiRequest.newContext();
  const registered = await bootstrap.post(`${API_BASE_URL}/api/v1/auth/register`, { data: { email, password: generatedSecret, firstName: 'AXI2820', lastName: 'Investigator' } });
  expect(registered.status(), await registered.text()).toBeLessThan(300);
  const loggedIn = await bootstrap.post(`${API_BASE_URL}/api/v1/auth/login`, { data: { email, password: generatedSecret } });
  expect(loggedIn.status(), await loggedIn.text()).toBeLessThan(300);
  const { accessToken } = await loggedIn.json();
  await bootstrap.dispose();
  const me = JSON.parse(Buffer.from((accessToken as string).split('.')[1], 'base64url').toString());
  const userId = me.sub as string;
  psql(
    `SET search_path TO organization_svc; INSERT INTO workspace_members (id, workspace_id, user_id, organization_id, role, role_id, invited_by) ` +
      `VALUES (${lit(`wm-axi2820-${userId}`)}, ${lit(WS)}, ${lit(userId)}, ${lit(orgId)}, 'viewer', ${lit(INVESTIGATOR_ROLE_ID)}, ${lit(userId)}) ` +
      `ON CONFLICT (workspace_id, user_id) DO UPDATE SET role_id = ${lit(INVESTIGATOR_ROLE_ID)}`,
  );
  return { userId, email, generatedSecret, accessToken };
}

/** The Investigator's own-upload reach (`dataset:upload`) needs HIM as the dataset's uploader. */
function makeInvestigatorTheUploaderOf(datasetId: string, userId: string): void {
  psql(`SET search_path TO organization_svc; UPDATE datasets SET uploaded_by = ${lit(userId)} WHERE id = ${lit(datasetId)}`);
}

async function createPairProject(label: string, ids: string[] = PAIR): Promise<string> {
  const body = { name: `E2E AXI-2820 ${label} ${RUN}`, workspaceId: WS, semanticProfileIds: ids, ...(ids.length > 1 ? { semanticProfileResolutions: keepOncology } : {}) };
  const created = await call(adminApi, 'POST', '/api/v1/projects', body);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  return created.body.id as string;
}

async function derivedRows(projectId: string): Promise<Answer['body'][]> {
  let rows: any[] = [];
  await expect.poll(async () => {
    const r = await call(adminApi, 'GET', `/api/v1/projects/${projectId}/datasets/${DS}/field-mappings`);
    rows = Array.isArray(r.body) ? r.body : [];
    return rows.length;
  }, { timeout: 60_000, intervals: [1_000] }).toBeGreaterThan(0);
  return rows;
}

const linkedIds = async (projectId: string): Promise<string[]> => {
  const r = await call(adminApi, 'GET', `/api/v1/projects/${projectId}/datasets`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return (r.body as { datasetId: string }[]).map((l) => l.datasetId);
};

/** A finalised plan with one primary question reading the project's still-ambiguous `expression`
 *  column — so its Study/SAP page shows a question refused on that column (FR90). */
async function buildRefusedPlan(projectId: string, openAmendmentDraft = false): Promise<void> {
  const base = `/api/v1/projects/${projectId}`;
  const protocol = await call(adminApi, 'PUT', `${base}/study/protocol`, { title: `AXI-2820 ${RUN}`, objective: 'Does expression differ by response?', studyPopulation: 'IO cohort', text: 'Does expression differ by response?' });
  expect(protocol.status, JSON.stringify(protocol.body)).toBe(200);
  const draft = await call(adminApi, 'POST', `${base}/saps/draft`, { planSchemaVersion: 2 });
  expect(draft.status, JSON.stringify(draft.body)).toBe(201);
  let revision = draft.body.revision;
  const stub = await call(adminApi, 'POST', `${base}/saps/${draft.body.sapId}/draft/question-stubs`, { basedOnRevision: revision, question: { text: 'Does expression differ by response?', role: 'primary' } });
  expect(stub.status, JSON.stringify(stub.body)).toBe(201);
  const questionId = stub.body.addedQuestionId as string;
  revision = stub.body.revision;
  const contract = await call(adminApi, 'GET', `${base}/semantic-contract`);
  const pin = contract.body.profile.configVersion as string;
  const fields = [
    { name: 'response', label: 'Response', semanticRole: 'grouping_two_levels', levels: ['CR', 'PD'], required: false, canonicalField: 'response_status', profilePin: pin },
    { name: 'expression', label: 'Expression', semanticRole: 'continuous', required: false, canonicalField: 'expression_value', profilePin: pin },
  ];
  const spec = await call(adminApi, 'PUT', `${base}/saps/${draft.body.sapId}/draft`, { basedOnRevision: revision, title: `AXI-2820 plan ${RUN}`, studyPopulation: 'IO cohort', dataSpecification: { fields } });
  expect(spec.status, JSON.stringify(spec.body)).toBe(200);
  revision = spec.body.revision;
  const ids = Object.fromEntries((spec.body.plan.dataSpecification.fields as { name: string; fieldId: string }[]).map((f) => [f.name, f.fieldId]));
  const question = {
    text: 'Does expression differ by response?', role: 'primary',
    estimand: { population: 'IO cohort', variable: 'expression', intercurrentEvents: 'None', populationSummary: 'Mann-Whitney U', treatmentComparison: 'CR vs PD' },
    template: { templateId: 'T1', templateVersion: '0.2' },
    bindings: [{ slot: 'groupingColumn', field: ids.response }, { slot: 'outcome', field: ids.expression }],
    parameters: { alpha: 0.05, sidedness: 'two_sided' }, decisionCriterion: { kind: 'p_at_or_below_alpha' }, sensitivityAnalyses: [],
  };
  const planned = await call(adminApi, 'PUT', `${base}/saps/${draft.body.sapId}/draft/questions/${questionId}`, { basedOnRevision: revision, analysisDatasetId: null, question });
  expect(planned.status, JSON.stringify(planned.body)).toBe(200);
  const finalised = await call(adminApi, 'POST', `${base}/saps/${draft.body.sapId}/draft/finalise`, { basedOnRevision: planned.body.revision, basedOnVersion: null });
  expect(finalised.status, JSON.stringify(finalised.body)).toBe(201);
  if (openAmendmentDraft) {
    // The SAP PAGE's readiness row carrying the data note / "meaning to choose" link shows over
    // an OPEN amendment draft (same as AXI-2815.5) — the finalised plan's own read-only page shows
    // the Variables table instead. The STUDY page (2820.1) reads the launch/data readiness off the
    // latest FINAL version regardless, so it never needs this — and must not get it, or its
    // primary action reads "Review and finalise v2" instead of "Run plan".
    const amend = await call(adminApi, 'POST', `${base}/saps/draft`, {});
    expect([200, 201], JSON.stringify(amend.body)).toContain(amend.status);
  }
}

/** Real login page, then the study keys, straight at the given investigator-surface path. */
async function openInvestigatorPage(page: Page, path: string): Promise<void> {
  await silenceTours(investigator.accessToken);
  await page.goto(`${BASE_URL}/login`);
  await page.locator('input[type="email"]').fill(investigator.email);
  await page.locator('input[type="password"]').fill(investigator.generatedSecret);
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.evaluate(([org, ws, p]) => {
    localStorage.setItem('axiome-top-org', org as string);
    localStorage.setItem('axiome-active-workspace', ws as string);
    if (p) {
      localStorage.setItem('axiome-active-project', p as string);
      // The investigator nav root (`useInvestigatorScope`) remembers his last landed study in
      // SESSION storage (`axiome-investigator-last-project`/`-workspace`) and reads it BEFORE the
      // stored topMenuStore value (`firstKnownId`) — the real login's OWN first redirect to
      // `/investigator` already ran that scope resolution once with nothing known yet and fell
      // back to the workspace's alphabetically-first project (owner ruling: count rule never
      // shows a "choose" state), writing that into session storage. Without overwriting it here
      // too, that stale session hint would keep outranking this project on every hard reload.
      sessionStorage.setItem('axiome-investigator-last-project', p as string);
      sessionStorage.setItem('axiome-investigator-last-workspace', ws as string);
    }
  }, [orgId, WS, projects.inv]);
  await page.goto(`${BASE_URL}${path}`);
}

// ─── suite ───────────────────────────────────────────────────────────────────────────────────

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 180_000 });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  adminAccessToken = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  adminApi = await apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${adminAccessToken}` } });
  await silenceTours(adminAccessToken);
  [orgId] = sql(`SELECT owner_organization_id FROM workspaces WHERE id = ${lit(WS)}`);
  const open = await call(adminApi, 'POST', `${P}/combination`, { profileIds: PAIR });
  expect(open.status, JSON.stringify(open.body)).toBe(200);
  keepOncology = (open.body.clashes as { field: string }[]).map((c) => ({ field: c.field, choice: 'keep', profileId: 'oncology' }));

  investigator = await createInvestigator();
  makeInvestigatorTheUploaderOf(DS, investigator.userId);

  projects.inv = await createPairProject('investigator');
  const linked = await call(adminApi, 'POST', `/api/v1/projects/${projects.inv}/datasets`, { datasetId: DS });
  expect(linked.status, JSON.stringify(linked.body)).toBe(201);
  const rows = await derivedRows(projects.inv);
  expect(rows.find((r: any) => r.sourceField === 'expression')).toMatchObject({ status: 'ambiguous', candidates: EXPRESSION_CANDIDATES });

  // A SEPARATE project for the AC3 (team-surface) regression check: 2820.1 consumes the
  // investigator project's own ambiguous column by choosing it, so the team-surface check needs
  // its own, still-ambiguous column to find the link on.
  projects.team = await createPairProject('team');
  const linkedTeam = await call(adminApi, 'POST', `/api/v1/projects/${projects.team}/datasets`, { datasetId: DS });
  expect(linkedTeam.status, JSON.stringify(linkedTeam.body)).toBe(201);
  const teamRows = await derivedRows(projects.team);
  expect(teamRows.find((r: any) => r.sourceField === 'expression')).toMatchObject({ status: 'ambiguous', candidates: EXPRESSION_CANDIDATES });

  // Real plans, on the API, so each Study/SAP page shows a question refused on the ambiguous column.
  await buildRefusedPlan(projects.inv);
  await buildRefusedPlan(projects.team, true);
});

test.afterAll(async () => {
  test.setTimeout(180_000);
  const performedBy = JSON.parse(Buffer.from(adminAccessToken.split('.')[1], 'base64url').toString()).sub as string;
  const leftovers: string[] = [];
  for (const [key, id] of Object.entries(projects)) {
    if (!id) continue;
    if ((await linkedIds(id)).includes(DS)) {
      const unlinked = await call(adminApi, 'DELETE', `/api/v1/projects/${id}/datasets/${DS}?performedBy=${encodeURIComponent(performedBy)}`);
      if (unlinked.status !== 204) leftovers.push(`${key} unlink → ${unlinked.status} ${JSON.stringify(unlinked.body)}`);
    }
    const deleted = await call(adminApi, 'DELETE', `/api/v1/projects/${id}`);
    const finalisedPlan = deleted.status === 409 && /finalised plan/.test(String(deleted.body?.message));
    if (deleted.status >= 300 && !finalisedPlan) leftovers.push(`${key} delete → ${deleted.status} ${JSON.stringify(deleted.body)}`);
  }
  await adminApi?.dispose();
  expect(leftovers, 'every project this spec created is unlinked and deleted').toEqual([]);
});

test('AXI-2820.1 AC1 AC2 AC4 — the investigator Study page opens the modal in place and updates to Run plan without a reload @SI-030 @SI-032 @SI-014', async ({ page }) => {
  await openInvestigatorPage(page, '/investigator');
  await expect(page.getByTestId('investigator-home')).toBeVisible({ timeout: 30_000 });

  const link = page.locator('[data-testid^="study-question-meaning-to-choose-"] button');
  await expect(link).toBeVisible({ timeout: 30_000 });
  await expect(link).toHaveText('Choose the meaning of expression');

  // AC1: no navigation — the modal opens on THIS SAME page.
  await link.click();
  const modal = page.getByTestId('column-meaning-modal');
  await expect(modal).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/investigator$/);
  await expect(page.getByTestId('column-meaning-column-expression')).toBeVisible();

  await page.getByTestId('column-meaning-option-expression-expression_value').check();
  const answered = page.waitForResponse((r) => r.url().endsWith(`/api/v1/projects/${projects.inv}/datasets/${DS}/column-meanings`) && r.request().method() === 'PUT');
  await page.getByTestId('column-meaning-confirm').click();
  expect((await answered).status()).toBe(200);

  // AC2: the modal closes, the link disappears, and — with nothing else blocking — the page's
  // primary action reaches "Run plan", all WITHOUT a page reload (no further `page.goto`/reload
  // call appears between here and the assertions).
  await expect(modal).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('[data-testid^="study-question-meaning-to-choose-"]')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('study-primary-action')).toHaveText(/Run plan/, { timeout: 30_000 });
});

test('AXI-2820.2 AC3 — the team surface keeps the exact pre-existing deep link; it still navigates, never opens the modal in place @SI-030 @SI-014', async ({ page }) => {
  const adminAccess2 = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  await page.addInitScript(([access, org, w, p]) => {
    localStorage.setItem('access_token', access);
    localStorage.setItem('axiome-top-org', org);
    localStorage.setItem('axiome-active-workspace', w);
    if (p) localStorage.setItem('axiome-active-project', p);
  }, [adminAccess2, orgId, WS, projects.team ?? ''] as const);

  await page.goto(`${BASE_URL}/projects/${projects.team}/sap`);
  await expect(page.getByTestId('project-sap-page')).toBeVisible({ timeout: 30_000 });
  const link = page.locator('[data-testid^="sap-plan-questions-meaning-to-choose-"] a');
  await expect(link).toHaveText('Choose the meaning of expression');
  // AC3: the team surface still NAVIGATES (the pre-existing `<Link>`, byte-identical) — unlike the
  // investigator surface's button (2820.1), which never leaves the page it was clicked on.
  await link.click();
  await expect(page).toHaveURL(/\/project-datasets(\?|$)/);
});
