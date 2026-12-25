import { expect, test, request as apiRequest, type APIRequestContext, type Page } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { choose, gotoSettled } from '../AXI-2308/harness/new-analysis';
import { SapApiStub, apiCallOf, questionInput, type ApiCall, type StubQuestionInput } from '../AXI-2433/harness/sap-api-stub';

/**
 * AXI-2779 (epic AXI-2733, area 24 — SAP FR74, AC40, EC36; BUG-95): editing a stored confirmatory
 * T5 question (2 references × 2 y) on the one-cell version, the wizard re-admits the stored
 * references/y column SETS (they were asked again before the fix — `slotOptions.ts#admittedValue`
 * only matched exact options), so the edit lands on Ready showing the one-cell stop (EC36, naming
 * the whole-matrix version), and after "use the whole-matrix version" reaches Ready again with
 * every binding still in place and saves them unchanged (AC40). Scenarios:
 * `axiome-docs/manual-e2e/AXI-2733-Investigator-SAP-Follow-Ups.md` § AXI-2779 (2779.1–2779.2).
 *
 * E2E CONTRACT — every route REAL on the gateway, nothing routed or doubled: sign-in, the dataset
 * upload, the draft + question routes, `GET …/sap-templates`, completeness. No LLM site is reached
 * (an edit starts past the question). Shared-workspace shape (AXI-2608): throwaway project + a
 * salted, unique dataset in "Mag4 - Investigator" as `admin@cro-one.com` (workspace admin), the
 * project deleted in `afterAll`. FRONT = `BASE_URL` (the story branch's Vite when run before merge).
 *
 * Run: `npx playwright test tests/AXI-2733/AXI-2779-* --project chromium --no-deps`.
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 240_000 });

const WORKSPACE_ID = '1eebb49b-a1f6-4e69-b880-20d0e7d1f739';
const ORG_ID = 'e2f053a6-7d65-4dd1-81e1-f40b5d3709a3';
const ADMIN_EMAIL = process.env.E2E_TEST_EMAIL ?? 'admin@cro-one.com';
const ADMIN_PASSWORD = process.env.E2E_TEST_PASSWORD ?? 'admin';
const READY_WAIT_MS = 120_000;

interface CatalogEntry {
  templateId: string;
  templateVersion: string;
  wholeMatrixMainResultVersion: string | null;
  mainResult: { cellBound: boolean };
}

let api: APIRequestContext;
let call: ApiCall;
let userId: string;
let dataset: string;
let projectId: string;
let stub: SapApiStub;
let sapId: string;
let questionId: string;
let oneCell: CatalogEntry;
let whole: string;

const cont = (slot: string, column: string) => ({ slot, column, semanticRole: 'continuous' });
const BINDINGS = [cont('references', 'score'), cont('references', 'crp'), cont('y', 'il6'), cont('y', 'alb')];

/** `subject_id,arm,site,score,crp,il6,alb` — 24 rows salted with a run token (never duplicate content, AXI-2538). */
async function uploadDataset(): Promise<string> {
  const datasets = apiUrl(`/api/v1/workspaces/${WORKSPACE_ID}/datasets`);
  const token = Date.now().toString(36);
  const init = await api.post(datasets, { data: { organizationId: ORG_ID, originalFilename: `axi2779-${token}.csv`, contentType: 'text/csv' } });
  expect(init.status(), await init.text()).toBeLessThan(300);
  const { dataset: created, presignedUrl } = await init.json();
  const rows = Array.from({ length: 24 }, (_, i) => {
    const score = 10 + i * 0.9;
    return `s${token}_${i + 1},${i % 2 === 0 ? 'A' : 'B'},s${(i % 3) + 1},${score.toFixed(2)},${(score * 0.5 + (i % 4)).toFixed(2)},${(30 - i * 0.4).toFixed(2)},${(4 + (i % 5) * 0.3).toFixed(2)}`;
  });
  const put = await fetch(presignedUrl, { method: 'PUT', headers: { 'content-type': 'text/csv' }, body: `subject_id,arm,site,score,crp,il6,alb\n${rows.join('\n')}\n` });
  expect(put.ok, `presigned PUT -> ${put.status}`).toBe(true);
  const finalize = await api.patch(`${datasets}/${created.id}/finalize`);
  expect(finalize.status(), await finalize.text()).toBeLessThan(300);
  return created.id;
}

async function waitReadyIngestion(datasetId: string): Promise<void> {
  const path = apiUrl(`/api/v1/workspaces/${WORKSPACE_ID}/datasets/${datasetId}`);
  await expect.poll(async () => {
    const res = await api.get(path);
    return res.ok() ? ((await res.json()).latestIngestion?.status ?? 'none') : 'none';
  }, { timeout: READY_WAIT_MS, intervals: [2_000, 5_000] }).toBe('ready');
}

async function signIn(page: Page): Promise<void> {
  await page.addInitScript(([org, ws]) => {
    localStorage.setItem('axiome-top-org', org);
    localStorage.setItem('axiome-active-workspace', ws);
  }, [ORG_ID, WORKSPACE_ID] as const);
  await gotoSettled(page, '/login');
  await page.locator('input[type="email"]').fill(ADMIN_EMAIL);
  await page.locator('input[type="password"]').fill(ADMIN_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
}

/** Open the stored question in plan mode; it lands on Ready (every stored answer still fits). */
async function editQuestion(page: Page): Promise<void> {
  await gotoSettled(page, `/projects/${projectId}/sap/questions/${questionId}`);
  await expect(page.getByTestId('na-step-ready')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('na-plan-save')).toHaveText('Save question');
}

async function draftQuestion(): Promise<any> {
  const res = await call('GET', `/projects/${projectId}/sap-draft`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.plan.questions[0];
}

async function failures(checkId: string): Promise<string[]> {
  const res = await call('GET', `/projects/${projectId}/saps/${sapId}/draft/completeness`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.results.filter((r: { checkId: string; status: string }) => r.checkId === checkId && r.status === 'fail').map((r: { message: string }) => r.message);
}

test.beforeAll(async () => {
  test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  expect(res.ok(), `login ${ADMIN_EMAIL}: ${res.status()}`).toBe(true);
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  api = await apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}`, 'X-Workspace-Id': WORKSPACE_ID } });
  userId = (await (await api.get(apiUrl('/api/v1/auth/me'))).json()).id;
  call = apiCallOf(api);
  dataset = await uploadDataset();
  await waitReadyIngestion(dataset);

  const created = await api.post(apiUrl('/api/v1/projects'), { data: { name: `E2E AXI-2779 t5-whole-matrix ${Date.now()}`, workspaceId: WORKSPACE_ID } });
  expect(created.status(), await created.text()).toBe(201);
  projectId = (await created.json()).id;
  const link = await api.post(apiUrl(`/api/v1/projects/${projectId}/datasets`), { data: { datasetId: dataset } });
  expect(link.status(), await link.text()).toBeLessThan(300);

  const templates = await call('GET', `/projects/${projectId}/sap-templates`);
  expect(templates.status, JSON.stringify(templates.body)).toBe(200);
  const found = (templates.body as CatalogEntry[]).find((e) => e.templateId === 'T5' && e.mainResult.cellBound && e.wholeMatrixMainResultVersion !== null);
  if (!found) throw new Error('the stack serves no cell-bound T5 version with a whole-matrix successor — seed the AXI-2455 versions first');
  oneCell = found;
  whole = found.wholeMatrixMainResultVersion as string;

  stub = new SapApiStub(projectId, userId, dataset);
  const q: StubQuestionInput = questionInput(1, 'primary', {
    text: 'Are the scores associated with the markers?',
    template: { templateId: 'T5', templateVersion: oneCell.templateVersion },
    bindings: BINDINGS,
  });
  const draft = await stub.seedDraft(call, [q]);
  sapId = draft.sapId;
  questionId = draft.plan.questions[0].questionId;
});

test.afterAll(async () => {
  if (projectId) await api.delete(apiUrl(`/api/v1/projects/${projectId}`)).catch(() => undefined);
  await api?.dispose();
});

test.describe('AXI-2779 T5 edit keeps its stored bindings across the whole-matrix switch @SI-066 @SI-042', () => {
  test('EC36 FR74 AXI-2779.1 editing a stored T5 question on the one-cell version re-admits its references/y and stops on both axes, naming the whole-matrix version', async ({ page }) => {
    // Arrange
    await signIn(page);

    // Act — the stored sets are re-admitted, so the edit lands on Ready (not back on Parameters)
    await editQuestion(page);

    // Assert — the one-cell stop on both axes, naming the whole-matrix version; nothing saved
    await expect(page.getByTestId('na-plan-issues')).toContainText('binds 2 “references” column(s)');
    await expect(page.getByTestId('na-plan-issues')).toContainText('binds 2 “y” column(s)');
    await expect(page.getByTestId('na-plan-issues')).toContainText(`Version ${whole} tests the whole matrix`);
    await expect(page.getByTestId('na-plan-save')).toBeDisabled();
    expect((await draftQuestion()).bindings).toEqual(BINDINGS);
  });

  test('AC40 FR74 AXI-2779.2 after "use the whole-matrix version" the edit reaches Ready with every binding kept and saves them unchanged', async ({ page }) => {
    // Arrange
    await stub.install(page);
    await signIn(page);
    await editQuestion(page);

    // Act — Ready → Sensitivity → Parameters, switch the pin, then forward without re-picking anything
    await choose(page, 'na-back');
    await expect(page.getByTestId('na-step-sensitivity')).toBeVisible();
    await choose(page, 'na-back');
    await expect(page.getByTestId('na-step-parameters')).toBeVisible();
    await choose(page, 'na-plan-pin-whole-matrix-use');
    await expect(page.getByTestId('na-plan-main-result-global')).toBeVisible();
    await choose(page, 'na-plan-next');
    await expect(page.getByTestId('na-step-sensitivity')).toBeVisible();
    await choose(page, 'na-plan-next');
    await expect(page.getByTestId('na-step-ready')).toBeVisible();
    await expect(page.getByTestId('na-plan-issues')).toHaveCount(0);
    await choose(page, 'na-plan-save');
    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/sap(\\?.*)?$`));

    // Assert — the whole-matrix pin with the same four bindings, in order; CC4 and CC9 pass
    const after = await draftQuestion();
    expect(after.template).toEqual({ templateId: 'T5', templateVersion: whole });
    expect(after.bindings).toEqual(BINDINGS);
    expect(await failures('CC9')).toEqual([]);
    expect(await failures('CC4')).toEqual([]);
    expect(stub.pageWrites.filter((w) => w.method === 'PUT' && /\/draft\/questions\//.test(w.path))).toHaveLength(1);
  });
});
