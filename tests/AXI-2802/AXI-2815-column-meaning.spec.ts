import { execFileSync } from 'child_process';
import { expect, test, request as apiRequest, type APIRequestContext, type Page, type Request } from '@playwright/test';
import { API_BASE_URL, BASE_URL } from '../../config/env';
import { silenceTours } from '../AXI-1904/harness/tours';

/**
 * AXI-2815 (epic AXI-2802 — Semantic Profile Management, area A12; owner ruling 12): a header token
 * two combined profiles claim for different fields no longer refuses the combination. The picker
 * lists it ("columns that will ask for their meaning"); a dataset column carrying it is linked
 * `ambiguous` with every candidate; the person linking from the UI chooses (cancel unlinks); a
 * dataset holding one by another path shows "meaning to choose" and a plan question reading it is
 * refused, naming it. Scenarios: `axiome-docs/manual-e2e/AXI-2802-Semantic-Profile-Management.md`
 * § AXI-2815 (2815.1–2815.8).
 *
 * E2E CONTRACT — the REAL surfaces in a real browser:
 *   - FRONT = `BASE_URL`: the branch's front-end on its own Vite (5174+, own cacheDir), never :5173;
 *   - API   = `API_BASE_URL`: the branch's backend sidecar (`axiome-axi2815-backend`, own RabbitMQ
 *     vhost `axi-2815`, own `axiome-axi2815-*` buckets) whose organization AND user databases are the
 *     THROWAWAY `E2E_2815_DB` (default `axiome_axi2815`, a pg_dump/pg_restore clone of the demo).
 * The pair is the real catalog's oncology + immunology (ruling 12's case): its three field clashes
 * are kept as oncology's, then it composes and `biomarker` / `expression` ask. The dataset is a real,
 * profiled one of the cloned database (`01_patient_id_clean.csv`: expression, gene, patient_id,
 * prior_ipi, response, timepoint) — its `expression` column is the one that asks. Every product
 * write goes through the UI or the branch's routes; SQL on `E2E_2815_DB` is READ-only.
 */

const EMAIL = process.env.E2E_2815_EMAIL?.trim() || 'admin@cro-one.com';
const PASSWORD = process.env.E2E_2815_PASSWORD?.trim() || 'admin';
const STORY_DB = process.env.E2E_2815_DB?.trim() || 'axiome_axi2815';
const PG_CONTAINER = process.env.E2E_PG_CONTAINER ?? 'axiome-localhost';

if (!/^axiome_axi2815[a-z0-9_]*$/.test(STORY_DB)) throw new Error(`E2E_2815_DB must name a throwaway axiome_axi2815* database, got ${STORY_DB}`);
if (/:(3000|5173)$/.test(API_BASE_URL) || /:5173$/.test(BASE_URL)) throw new Error('AXI-2815 runs against the story sidecar and a worktree Vite, never the shared demo stack');

const WS = '81bc7740-7dd0-45d6-9b8e-b7fdef861078'; // Public Datasets — IO Benchmarks
const DS = '0c84041d-25ea-4e5e-9b2c-3716d004ec98'; // 01_patient_id_clean.csv (profiled)
const PAIR = ['oncology', 'immunology'];
const RUN = Date.now().toString(36);
const P = '/api/v1/semantic-profiles';
const EXPRESSION_CANDIDATES = [{ field: 'expression_value', profileIds: ['oncology'] }, { field: 'value', profileIds: ['immunology'] }];
const LAUNCH_MESSAGE = "The meaning of column expression is still to choose: two of the study's profiles claim it. Choose it on the study's datasets page before launching";

let api: APIRequestContext;
let token: { access: string; refresh: string };
let orgId: string;
let keepOncology: { field: string; choice: 'keep'; profileId: string }[] = [];
const projects: Record<string, string | undefined> = {};
const sap: { sapId?: string; versionId?: string; questionId?: string; expressionFieldId?: string } = {};

// ─── helpers ─────────────────────────────────────────────────────────────────────────────────

function psql(statement: string): string[] {
  if (!STORY_DB.startsWith('axiome_axi2815')) throw new Error(`refusing SQL on ${STORY_DB}`);
  const out = execFileSync('docker', ['exec', '-i', PG_CONTAINER, 'psql', '-U', 'axiome', '-d', STORY_DB, '-v', 'ON_ERROR_STOP=1', '-At'], { input: statement, stdio: 'pipe' }).toString();
  return out.split('\n').map((l) => l.trim()).filter(Boolean);
}
const sql = (select: string) => psql(`SET search_path TO organization_svc; ${select}`).filter((l) => l !== 'SET');
const lit = (v: string) => {
  if (!/^[A-Za-z0-9_.:@+ -]+$/.test(v)) throw new Error(`unsafe literal: ${v}`);
  return `'${v}'`;
};

interface Answer { status: number; body: any }
async function call(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', p: string, data?: unknown): Promise<Answer> {
  const res = await api.fetch(`${API_BASE_URL}${p}`, { method, headers: { 'X-Workspace-Id': WS }, timeout: 60_000, ...(data === undefined ? {} : { data }) });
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

async function signIn(page: Page, activeProject?: string): Promise<void> {
  await page.addInitScript(([access, refresh, org, w, p]) => {
    localStorage.setItem('access_token', access);
    localStorage.setItem('refresh_token', refresh);
    localStorage.setItem('axiome-top-org', org);
    localStorage.setItem('axiome-active-workspace', w);
    if (p) localStorage.setItem('axiome-active-project', p);
  }, [token.access, token.refresh, orgId, WS, activeProject ?? ''] as const);
}

async function createPairProject(label: string, ids: string[] = PAIR): Promise<string> {
  const body = { name: `E2E AXI-2815 ${label} ${RUN}`, workspaceId: WS, semanticProfileIds: ids, ...(ids.length > 1 ? { semanticProfileResolutions: keepOncology } : {}) };
  const created = await call('POST', '/api/v1/projects', body);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  return created.body.id as string;
}

interface Row { sourceField: string; canonicalField: string | null; status: string; source: string; candidates: unknown }
/** The stored mapping rows of the dataset in a project (read only). */
function rowsOf(projectId: string): Row[] {
  return sql(
    `SELECT json_build_object('sourceField', source_field, 'canonicalField', canonical_field, 'status', status, 'source', source, 'candidates', candidates)::text ` +
      `FROM project_field_mappings WHERE project_id = ${lit(projectId)} AND dataset_id = ${lit(DS)} ORDER BY source_field`,
  ).map((l) => JSON.parse(l) as Row);
}
const rowOf = (projectId: string, column: string) => rowsOf(projectId).find((r) => r.sourceField === column);

/** The link derives the rows in the background (`deriveSchemaAfterLink`): wait for them. */
async function derivedRows(projectId: string): Promise<Answer['body'][]> {
  let rows: any[] = [];
  await expect.poll(async () => {
    const r = await call('GET', `/api/v1/projects/${projectId}/datasets/${DS}/field-mappings`);
    rows = Array.isArray(r.body) ? r.body : [];
    return rows.length;
  }, { timeout: 60_000, intervals: [1_000] }).toBeGreaterThan(0);
  return rows;
}

const linkedIds = async (projectId: string): Promise<string[]> => {
  const r = await call('GET', `/api/v1/projects/${projectId}/datasets`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return (r.body as { datasetId: string }[]).map((l) => l.datasetId);
};

/** The dataset page's "Link to project" → the project → submit (the FR89 surface). */
async function linkFromUi(page: Page, projectId: string): Promise<void> {
  await page.goto(`${BASE_URL}/datasets/${DS}`);
  await page.getByTestId('dataset-action-link').click({ timeout: 30_000 });
  const select = page.getByTestId('link-dataset-project-select');
  await expect(select.locator(`option[value="${projectId}"]`)).toHaveCount(1, { timeout: 30_000 });
  await select.selectOption(projectId);
  await page.getByTestId('link-dataset-submit').click();
}

const isChoose = (projectId: string) => (r: Request) => r.url().endsWith(`/api/v1/projects/${projectId}/datasets/${DS}/column-meanings`) && r.method() === 'PUT';
const isUnlink = (projectId: string) => (r: Request) => r.url().includes(`/api/v1/projects/${projectId}/datasets/${DS}?`) && r.method() === 'DELETE';

// ─── suite ───────────────────────────────────────────────────────────────────────────────────

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 180_000 });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  token = await login(EMAIL, PASSWORD);
  api = await apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${token.access}` } });
  await silenceTours(token.access);
  [orgId] = sql(`SELECT owner_organization_id FROM workspaces WHERE id = ${lit(WS)}`);
  // Precondition read, never assumed: the dataset is profiled and carries an `expression` column.
  const columns = sql(
    `SELECT c.name FROM dataset_profile_columns c JOIN dataset_profiles p ON p.id = c.dataset_profile_id ` +
      `WHERE p.dataset_id = ${lit(DS)} AND p.status = 'ready' ORDER BY c.name`,
  );
  expect(columns).toEqual(expect.arrayContaining(['expression', 'gene', 'response']));
  const open = await call('POST', `${P}/combination`, { profileIds: PAIR });
  expect(open.status, JSON.stringify(open.body)).toBe(200);
  keepOncology = (open.body.clashes as { field: string }[]).map((c) => ({ field: c.field, choice: 'keep', profileId: 'oncology' }));
  expect(keepOncology.map((c) => c.field)).toEqual(['cohort_arm', 'response_status', 'timepoint']);
});

test.afterAll(async () => {
  test.setTimeout(180_000);
  // A project with a linked dataset is refused deletion (409): unlink first. P-api carries a
  // finalised plan once 2815.5 ran, and a finalised plan is never deletable (409, by design): it
  // stays in the throwaway database. Every other outcome is asserted, never swallowed.
  const performedBy = JSON.parse(Buffer.from(token.access.split('.')[1], 'base64url').toString()).sub as string;
  const leftovers: string[] = [];
  for (const [key, id] of Object.entries(projects)) {
    if (!id) continue;
    if ((await linkedIds(id)).includes(DS)) {
      const unlinked = await call('DELETE', `/api/v1/projects/${id}/datasets/${DS}?performedBy=${encodeURIComponent(performedBy)}`);
      if (unlinked.status !== 204) leftovers.push(`${key} unlink → ${unlinked.status} ${JSON.stringify(unlinked.body)}`);
    }
    const deleted = await call('DELETE', `/api/v1/projects/${id}`);
    const finalisedPlan = key === 'api' && sap.versionId && deleted.status === 409 && /finalised plan/.test(String(deleted.body?.message));
    if (deleted.status >= 300 && !finalisedPlan) leftovers.push(`${key} delete → ${deleted.status} ${JSON.stringify(deleted.body)}`);
  }
  await api?.dispose();
  expect(leftovers, 'every project this spec created is unlinked and deleted').toEqual([]);
});

test('AXI-2815.1 AC79 FR87 — oncology + immunology composes once its clashes are chosen; the picker lists the columns that will ask @SI-030 @SI-014', async ({ page }) => {
  // The server's word first: the token is no longer a refusal; it is listed with both candidates.
  const chosen = await call('POST', `${P}/combination`, { profileIds: PAIR, resolutions: keepOncology });
  expect(chosen.status, JSON.stringify(chosen.body)).toBe(200);
  expect(chosen.body.composes).toBe(true);
  expect(chosen.body.issues).toEqual([]);
  expect(chosen.body.askingColumns).toEqual([
    { token: 'biomarker', candidates: [{ field: 'biomarker_value', profileIds: ['oncology'] }, { field: 'marker', profileIds: ['immunology'] }] },
    { token: 'expression', candidates: EXPRESSION_CANDIDATES },
  ]);

  await signIn(page);
  await page.goto(`${BASE_URL}/projects/new`);
  await page.locator('input[placeholder="Enter project name"]').fill(`E2E AXI-2815 picker ${RUN}`);
  await expect(page.getByTestId('semantic-profile-picker-select')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('semantic-profile-picker-select').selectOption('oncology');
  await page.getByTestId('semantic-profile-picker-add-another').click();
  await page.getByTestId('semantic-profile-picker-checkbox-immunology').check();
  for (const { field } of keepOncology) {
    await expect(page.getByTestId(`field-clash-${field}`)).toBeVisible({ timeout: 30_000 });
    await page.getByTestId(`field-clash-${field}-keep-oncology`).check();
  }
  const asking = page.getByTestId('semantic-profile-picker-asking-columns');
  await expect(asking).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('semantic-profile-picker-asking-column-biomarker')).toHaveText(/^biomarker: biomarker_value \(.+\) or marker \(.+\)$/);
  await expect(page.getByTestId('semantic-profile-picker-asking-column-expression')).toHaveText(/^expression: expression_value \(.+\) or value \(.+\)$/);
  // Informational only: nothing refuses, and Create is offered.
  await expect(page.getByTestId('semantic-profile-picker-check-errors')).toHaveCount(0);
  await expect(page.getByTestId('project-create-submit')).toBeEnabled({ timeout: 30_000 });
});

test('AXI-2815.2 AC80 FR89 — a UI link with an ambiguous column opens the modal; confirm waits for a choice; cancel unlinks @SI-030 @SI-032 @SI-014', async ({ page }) => {
  projects.ui = await createPairProject('ui link');
  await signIn(page);
  await linkFromUi(page, projects.ui);
  const modal = page.getByTestId('column-meaning-modal');
  await expect(modal).toBeVisible({ timeout: 60_000 });
  // FR88/AC79: the row the link wrote is auto, ambiguous, no field, both candidates.
  expect(rowOf(projects.ui, 'expression')).toEqual({ sourceField: 'expression', canonicalField: null, status: 'ambiguous', source: 'auto', candidates: EXPRESSION_CANDIDATES });
  const column = page.getByTestId('column-meaning-column-expression');
  await expect(column.locator('input[type=radio]')).toHaveCount(2);
  await expect(column).toContainText('(Oncology');
  await expect(column).toContainText('(Immunology');
  await expect(page.getByTestId('column-meaning-confirm')).toBeDisabled();

  const unlink = page.waitForRequest(isUnlink(projects.ui));
  await page.getByTestId('column-meaning-dismiss').click();
  await unlink;
  await expect(modal).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => linkedIds(projects.ui!), { timeout: 30_000 }).not.toContain(DS);
  // Nothing was chosen: no human row was written.
  expect(rowsOf(projects.ui).filter((r) => r.source === 'human')).toEqual([]);
});

test('AXI-2815.3 AC80 FR89 — confirm writes the choice as a human row; a later re-match keeps it; the modal fits a 720px window @SI-030 @SI-032 @SI-014 @SI-002', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await signIn(page);
  await linkFromUi(page, projects.ui!);
  const modal = page.getByTestId('column-meaning-modal');
  await expect(modal).toBeVisible({ timeout: 60_000 });
  const box = await modal.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(720);
  await expect(page.getByTestId('column-meaning-confirm')).toBeInViewport();
  await expect(page.getByTestId('column-meaning-confirm')).toBeDisabled();

  await page.getByTestId('column-meaning-option-expression-expression_value').check();
  await expect(page.getByTestId('column-meaning-confirm')).toBeEnabled();
  const sent = page.waitForRequest(isChoose(projects.ui!));
  const answered = page.waitForResponse((r) => isChoose(projects.ui!)(r.request()));
  await page.getByTestId('column-meaning-confirm').click();
  expect((await sent).postDataJSON()).toEqual({ choices: [{ sourceField: 'expression', canonicalField: 'expression_value' }] });
  const response = await answered;
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ chosen: 1 });
  // Done: the dataset page's link action closes once every column has its meaning.
  await expect(modal).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('link-dataset-project-select')).toHaveCount(0);
  expect(await linkedIds(projects.ui!)).toContain(DS);

  // The human row: the chosen field, matched; the candidates kept as provenance; one audit entry.
  expect(rowOf(projects.ui!, 'expression')).toEqual({ sourceField: 'expression', canonicalField: 'expression_value', status: 'matched', source: 'human', candidates: EXPRESSION_CANDIDATES });
  const audits = sql(`SELECT changes::text FROM project_audit_logs WHERE project_id = ${lit(projects.ui!)} AND changes ? 'columnMeaningChosen'`);
  expect(audits.map((a) => JSON.parse(a))).toEqual([{ columnMeaningChosen: { old: null, new: { datasetId: DS, choices: [{ sourceField: 'expression', canonicalField: 'expression_value' }] } } }]);

  // A later re-match (the normalize run) keeps the person's choice.
  const rematch = await call('POST', `${P}/projects/${projects.ui}/normalize?dryRun=false`);
  expect(rematch.status, JSON.stringify(rematch.body)).toBe(200);
  expect(JSON.stringify(rematch.body)).toContain(`"preservedHuman":["expression"]`);
  expect(rowOf(projects.ui!, 'expression')).toMatchObject({ canonicalField: 'expression_value', status: 'matched', source: 'human' });
});

test('AXI-2815.4 AC79 AC81 FR90 — an API-linked dataset holding an ambiguous column shows "meaning to choose"; opening it opens the modal; "Not now" keeps it linked @SI-030 @SI-032 @SI-014', async ({ page }) => {
  projects.api = await createPairProject('api link');
  const linked = await call('POST', `/api/v1/projects/${projects.api}/datasets`, { datasetId: DS });
  expect(linked.status, JSON.stringify(linked.body)).toBe(201);
  const rows = await derivedRows(projects.api);
  expect(rows.find((r: any) => r.sourceField === 'expression')).toEqual({ sourceField: 'expression', canonicalField: null, matchedAlias: null, status: 'ambiguous', candidates: EXPRESSION_CANDIDATES });
  expect(rows.find((r: any) => r.sourceField === 'gene')).toMatchObject({ canonicalField: 'gene_identifier', status: 'matched' });

  await signIn(page, projects.api);
  await page.goto(`${BASE_URL}/project-datasets`);
  const badge = page.getByTestId(`dataset-meaning-to-choose-${DS}`);
  await expect(badge).toHaveText('meaning to choose', { timeout: 60_000 });
  await badge.click();
  const modal = page.getByTestId('column-meaning-modal');
  await expect(modal).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('column-meaning-dismiss')).toHaveText('Not now');
  await page.getByTestId('column-meaning-dismiss').click();
  await expect(modal).toHaveCount(0);
  await expect(page).toHaveURL(/\/project-datasets$/);
  await expect(badge).toBeVisible();
  expect(await linkedIds(projects.api)).toContain(DS);
  expect(rowOf(projects.api, 'expression')).toMatchObject({ status: 'ambiguous', source: 'auto' });
});

test('AXI-2815.5 AC81 FR90 — a plan question reading the ambiguous column is refused at launch, naming it, and links to the modal @SI-065 @SI-017 @SI-014', async ({ page }) => {
  const base = `/api/v1/projects/${projects.api}`;
  const protocol = await call('PUT', `${base}/study/protocol`, { title: `AXI-2815 ${RUN}`, objective: 'Does expression differ by response?', studyPopulation: 'IO cohort', text: 'Does expression differ by response?' });
  expect(protocol.status, JSON.stringify(protocol.body)).toBe(200);
  const draft = await call('POST', `${base}/saps/draft`, { planSchemaVersion: 2 });
  expect(draft.status, JSON.stringify(draft.body)).toBe(201);
  sap.sapId = draft.body.sapId;
  let revision = draft.body.revision;
  const stub = await call('POST', `${base}/saps/${sap.sapId}/draft/question-stubs`, { basedOnRevision: revision, question: { text: 'Does expression differ by response?', role: 'primary' } });
  expect(stub.status, JSON.stringify(stub.body)).toBe(201);
  sap.questionId = stub.body.addedQuestionId;
  revision = stub.body.revision;
  const contract = await call('GET', `${base}/semantic-contract`);
  const pin = contract.body.profile.configVersion as string;
  const fields = [
    { name: 'response', label: 'Response', semanticRole: 'grouping_two_levels', levels: ['CR', 'PD'], required: false, canonicalField: 'response_status', profilePin: pin },
    { name: 'expression', label: 'Expression', semanticRole: 'continuous', required: false, canonicalField: 'expression_value', profilePin: pin },
  ];
  const spec = await call('PUT', `${base}/saps/${sap.sapId}/draft`, { basedOnRevision: revision, title: `AXI-2815 plan ${RUN}`, studyPopulation: 'IO cohort', dataSpecification: { fields } });
  expect(spec.status, JSON.stringify(spec.body)).toBe(200);
  revision = spec.body.revision;
  const ids = Object.fromEntries((spec.body.plan.dataSpecification.fields as { name: string; fieldId: string }[]).map((f) => [f.name, f.fieldId]));
  sap.expressionFieldId = ids.expression;
  const question = {
    text: 'Does expression differ by response?', role: 'primary',
    estimand: { population: 'IO cohort', variable: 'expression', intercurrentEvents: 'None', populationSummary: 'Mann-Whitney U', treatmentComparison: 'CR vs PD' },
    template: { templateId: 'T1', templateVersion: '0.2' },
    bindings: [{ slot: 'groupingColumn', field: ids.response }, { slot: 'outcome', field: ids.expression }],
    parameters: { alpha: 0.05, sidedness: 'two_sided' }, decisionCriterion: { kind: 'p_at_or_below_alpha' }, sensitivityAnalyses: [],
  };
  const planned = await call('PUT', `${base}/saps/${sap.sapId}/draft/questions/${sap.questionId}`, { basedOnRevision: revision, analysisDatasetId: null, question });
  expect(planned.status, JSON.stringify(planned.body)).toBe(200);
  const completeness = await call('GET', `${base}/saps/${sap.sapId}/draft/completeness`);
  expect((completeness.body.results ?? []).filter((r: any) => r.status === 'fail')).toEqual([]);
  const finalised = await call('POST', `${base}/saps/${sap.sapId}/draft/finalise`, { basedOnRevision: planned.body.revision, basedOnVersion: null });
  expect(finalised.status, JSON.stringify(finalised.body)).toBe(201);
  sap.versionId = finalised.body.sapVersionId;
  const version = `${base}/saps/${sap.sapId}/versions/${sap.versionId}`;

  // The data read names the column (never "missing" with no reason).
  const data = await call('GET', `${version}/question-data`);
  expect(data.status, JSON.stringify(data.body)).toBe(200);
  expect(data.body.questions).toEqual([{
    questionId: sap.questionId,
    resolution: { kind: 'none', missing: [ids.expression], reasons: [{ datasetId: DS, fieldId: ids.expression, reason: 'meaning_to_choose', column: 'expression' }] },
  }]);
  // The launch is refused, naming the column, with the column to choose.
  const launch = await call('POST', `${version}/questions/${sap.questionId}/launch`, {});
  expect(launch.status, JSON.stringify(launch.body)).toBe(201);
  expect(launch.body).toEqual({
    launched: [], unchanged: [],
    refused: [{ questionId: sap.questionId, reason: 'data_meaning_to_choose', messages: [LAUNCH_MESSAGE], columnsToChoose: [{ datasetId: DS, column: 'expression' }] }],
  });

  // The plan page (its readiness rows show over an open amendment draft) names it and links to the modal.
  const amend = await call('POST', `${base}/saps/draft`, {});
  expect([200, 201], JSON.stringify(amend.body)).toContain(amend.status);
  await signIn(page, projects.api);
  await page.goto(`${BASE_URL}/projects/${projects.api}/sap`);
  await expect(page.getByTestId('project-sap-page')).toBeVisible({ timeout: 30_000 });
  const note = page.locator('[data-testid^="sap-plan-questions-data-note-"]');
  await expect(note).toHaveText("The meaning of column expression is still to choose: two of the study's profiles claim it", { timeout: 30_000 });
  const link = page.locator('[data-testid^="sap-plan-questions-meaning-to-choose-"] a');
  await expect(link).toHaveText('Choose the meaning of expression');
  await link.click();
  await expect(page.getByTestId('column-meaning-modal')).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/project-datasets$/);
  await expect(page.getByTestId('column-meaning-column-expression')).toBeVisible();
  await page.getByTestId('column-meaning-dismiss').click();
});

test('AXI-2815.6 EC30 FR89 — two people choose at once: the first choice is kept; the second is shown it and never overwrites it @SI-030 @SI-014 @SI-002', async ({ page }) => {
  await signIn(page, projects.api);
  await page.goto(`${BASE_URL}/project-datasets?chooseMeaning=${DS}`);
  await expect(page.getByTestId('column-meaning-column-expression')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('column-meaning-option-expression-value').check();
  // Someone else chooses first, through the same route.
  const first = await call('PUT', `/api/v1/projects/${projects.api}/datasets/${DS}/column-meanings`, { choices: [{ sourceField: 'expression', canonicalField: 'expression_value' }] });
  expect(first.status, JSON.stringify(first.body)).toBe(200);
  expect(first.body).toEqual({ chosen: 1 });

  const answered = page.waitForResponse((r) => isChoose(projects.api!)(r.request()));
  await page.getByTestId('column-meaning-confirm').click();
  const refused = await answered;
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toMatchObject({
    message: 'column_meaning_already_chosen: expression',
    errors: [{ code: 'column_meaning_already_chosen', sourceField: 'expression', canonicalField: 'expression_value' }],
  });
  await expect(page.getByTestId('column-meaning-chosen-first')).toHaveText('Someone already chose the meaning of column expression as expression_value. Their choice is kept.');
  await expect(page.getByTestId('column-meaning-none-left')).toBeVisible();
  expect(rowOf(projects.api!, 'expression')).toMatchObject({ canonicalField: 'expression_value', status: 'matched', source: 'human' });

  // The same request again, through the API, is the same 409 and writes nothing.
  const again = await call('PUT', `/api/v1/projects/${projects.api}/datasets/${DS}/column-meanings`, { choices: [{ sourceField: 'expression', canonicalField: 'value' }] });
  expect(again.status).toBe(409);
  expect(again.body.errors).toEqual([{ code: 'column_meaning_already_chosen', sourceField: 'expression', canonicalField: 'expression_value' }]);
  expect(rowOf(projects.api!, 'expression')).toMatchObject({ canonicalField: 'expression_value', source: 'human' });

  // Chosen, the column no longer asks: the badge is gone and the plan question's data resolves.
  await page.getByTestId('column-meaning-close').click();
  await expect(page.getByTestId(`dataset-meaning-to-choose-${DS}`)).toHaveCount(0, { timeout: 30_000 });
  const data = await call('GET', `/api/v1/projects/${projects.api}/saps/${sap.sapId}/versions/${sap.versionId}/question-data`);
  expect(data.body.questions[0].resolution).toMatchObject({ kind: 'resolved', datasetId: DS });
  expect(data.body.questions[0].resolution.columnsByField[sap.expressionFieldId!]).toBe('expression');
});

test('AXI-2815.7 AC79 FR88 — a single-profile project never gets an ambiguous row; its dataset opens as before @SI-014 @SI-030', async ({ page }) => {
  projects.single = await createPairProject('single', ['oncology']);
  const linked = await call('POST', `/api/v1/projects/${projects.single}/datasets`, { datasetId: DS });
  expect(linked.status, JSON.stringify(linked.body)).toBe(201);
  const rows = await derivedRows(projects.single);
  expect(rows.map((r: any) => r.status)).not.toContain('ambiguous');
  expect(rows.find((r: any) => r.sourceField === 'expression')).toEqual({ sourceField: 'expression', canonicalField: 'expression_value', matchedAlias: 'expression', status: 'matched' });
  expect(rowsOf(projects.single).every((r) => r.candidates === null)).toBe(true);

  await signIn(page, projects.single);
  await page.goto(`${BASE_URL}/project-datasets`);
  const row = page.getByRole('row').filter({ hasText: '01_patient_id_clean.csv' });
  const name = row.getByText('01_patient_id_clean.csv', { exact: true }).first();
  await expect(name).toBeVisible({ timeout: 60_000 });
  // The row's mapping chip is read (so the badge decision has its data) before the badge is judged absent.
  await expect(row.getByText(/\d+ matched/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId(`dataset-meaning-to-choose-${DS}`)).toHaveCount(0);
  await name.click();
  await expect(page).toHaveURL(new RegExp(`/projects/${projects.single}/datasets/${DS}$`), { timeout: 30_000 });
  await expect(page.getByTestId('column-meaning-modal')).toHaveCount(0);
});

test('AXI-2815.8 FR41 FR83 ruling 12 — the refusal boundary: an override re-pointing another profile\'s token stays refused; a token alone never refuses @SI-014 @SI-030', async () => {
  const pair = ['immune_mediated', 'oncology'];
  const resolutions = ['cohort_arm', 'response_status', 'timepoint'].map((field) => ({ field, choice: 'keep', profileId: 'oncology' }));
  const checked = await call('POST', `${P}/combination`, { profileIds: pair, resolutions });
  expect(checked.status, JSON.stringify(checked.body)).toBe(200);
  expect(checked.body.composes).toBe(false);
  expect(checked.body.issues.map((i: any) => `${i.rule}:${i.key}`)).toEqual(['alias-override-repoints-other-profile:group']);
  const created = await call('POST', '/api/v1/projects', { name: `E2E AXI-2815 refused ${RUN}`, workspaceId: WS, semanticProfileIds: pair, semanticProfileResolutions: resolutions });
  expect(created.status).toBe(400);
  expect((created.body.errors as { rule: string; key: string }[]).map((i) => `${i.rule}:${i.key}`)).toEqual(['alias-override-repoints-other-profile:group']);
  // Keeping immune_mediated's definitions composes; its tokens ask instead of refusing.
  const other = await call('POST', `${P}/combination`, { profileIds: pair, resolutions: resolutions.map((r) => ({ ...r, profileId: 'immune_mediated' })) });
  expect(other.body.composes).toBe(true);
  expect(other.body.issues).toEqual([]);
  expect((other.body.askingColumns as { token: string }[]).map((a) => a.token)).toEqual(expect.arrayContaining(['biomarker', 'expression']));
});
