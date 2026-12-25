import { test, expect, type Page } from '@playwright/test';
import { BASE_URL } from '../../config/env';
import { adminApi, adminToken, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { compileTemplate, drainGoverned, ingestCsvFixture } from '../AXI-2308/harness/opening-templates';
import { requireThrowawayStack } from './harness/fixture-governance';

/**
 * AXI-3198 (epic AXI-2913 — A30, FR141, FR142, FR101, NFR6, AC23 B16 half; decision D17 OPEN, the lead
 * recommendation built behind one switch): a B16 "Join then compare" analysis saves as a workflow. The
 * join is a `stage` plan step, the chi-square a B16 template step, and the second dataset a launch input
 * with no dataset id. Launched on another anchor with another second dataset, its nodes equal a fresh
 * B16 compile there. A second dataset without a recorded column is refused by name before any run.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A30.
 * Fixtures (synthetic, `tests/AXI-2308/fixtures/`): `opening-templates-join-anchor.csv` +
 * `opening-templates-join-second.csv` (A), `axi-3198-join-anchor-b.csv` + `axi-3198-join-second-b.csv`
 * (B, other subjects), `axi-3198-join-second-no-column.csv` (no `smoking_status`).
 *
 * A30-7 (UI): on Run a workflow, the saved workflow offers the project's other datasets as its second
 * dataset (the analysed one excluded), with none chosen and "Review and run" disabled until one is.
 *
 * STATUS: AUTHORED, NOT RUN this story (no isolated stack; running against the shared demo would write
 * to an existing database). Run with `API_BASE_URL=<isolated stack> npx playwright test tests/AXI-2913/AXI-3198-*`.
 */

const WIZARD_RUNS = '/api/v1/guided-analysis/wizard-runs';
const CHI = 'stats.chi_square';
const slot = (name: string, value: unknown) => ({ slot: name, value, provenance: 'decided', answeredAt: new Date().toISOString() });

let api: Api;
let t: Tenant;
let a: AnchoredDataset;
let secondA: string;
let b: AnchoredDataset;
let secondB: string;
let noColumn: string;
let savedTemplateId: string | undefined;

const nodeOf = (plan: any, operationId: string) => {
  const nodes = (plan.nodes as any[]).filter((n) => n.operation?.operationId === operationId);
  expect(nodes, operationId).toHaveLength(1);
  return nodes[0];
};

async function anchored(filename: string): Promise<AnchoredDataset> {
  const datasetId = await ingestCsvFixture(api, t, filename);
  const d = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
  if (!d) throw new Error(`fixture dataset ${filename} could not be anchored`);
  return d;
}

function wizardRun(dataset: AnchoredDataset, templateId: string, slots: unknown[]) {
  return api.post(WIZARD_RUNS, {
    projectId: t.projectId, dataset, question: 'Are the arms associated with smoking status?',
    intent: 'compare_groups', intentSource: 'chosen', templateId, slots,
  }, t.headers);
}

async function planOf(planId: string): Promise<any> {
  const res = await api.get(`/api/v1/guided-analysis/plans?projectId=${t.projectId}&planId=${planId}`, t.headers);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const rows = (res.body?.data ?? res.body?.plans ?? res.body) as any[];
  const row = Array.isArray(rows) ? rows.find((p) => p.id === planId || p.planId === planId) : rows;
  expect(row, `plan ${planId} is listed`).toBeTruthy();
  return row.plan ?? row.planJson ?? row;
}

async function saveFrom(viewAnalysisId: string): Promise<any> {
  let evidenceId: string | undefined;
  await expect
    .poll(async () => {
      const res = await api.get(`/api/v1/view-analyses/${viewAnalysisId}/evidences`, t.headers);
      const list = (res.body?.data ?? res.body) as any[];
      evidenceId = Array.isArray(list) ? list[0]?.id : undefined;
      return evidenceId;
    }, { timeout: 120_000, intervals: [2_000], message: `an evidence is minted on ${viewAnalysisId}` })
    .toBeTruthy();
  const saved = await api.post('/api/v1/workflows', { source: { kind: 'evidence', id: evidenceId } }, t.headers);
  expect(saved.body.ok, JSON.stringify(saved.body)).toBe(true);
  return saved.body;
}

async function savedWorkflowBody(templateId: string): Promise<any> {
  const list = await api.get('/api/v1/analysis-templates', t.headers);
  const saved = ((list.body.data ?? list.body) as any[]).find((x) => x.templateId === templateId);
  expect(saved, `catalog lists ${templateId}`).toBeTruthy();
  const detail = await api.get(`/api/v1/analysis-templates/${saved.id}`, t.headers);
  return detail.body.versions[0].workflow;
}

/** The browser signed in as the harness admin, on the tenant's workspace and project. */
async function signIn(page: Page): Promise<void> {
  const access = await adminToken();
  await page.addInitScript(([token, org, ws, project]) => {
    localStorage.setItem('access_token', token);
    localStorage.setItem('axiome-top-org', org);
    localStorage.setItem('axiome-active-workspace', ws);
    localStorage.setItem('axiome-active-project', project);
  }, [access, t.orgId, t.workspaceId, t.projectId] as const);
}

const B16_SLOTS = (second: string) => [
  slot('groupingColumn', 'arm'),
  slot('joinKey', 'patient_id'),
  slot('secondDataset', second),
  slot('secondJoinKey', 'subject'),
  slot('secondColumn', 'smoking_status'),
  slot('unmatchedRows', 'drop'),
];

test.describe.serial('AXI-3198 A30 — a B16 analysis saved as a workflow asks for its second dataset at launch @SI-072 @SI-045 @SI-002 @SI-032 @SI-066', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    await requireThrowawayStack('AXI-3198'); // FR130: never write to a shared stack
    api = await adminApi();
    t = await ensureTenant(api);
    a = await anchored('opening-templates-join-anchor.csv');
    secondA = await ingestCsvFixture(api, t, 'opening-templates-join-second.csv');
    b = await anchored('axi-3198-join-anchor-b.csv');
    secondB = await ingestCsvFixture(api, t, 'axi-3198-join-second-b.csv');
    noColumn = await ingestCsvFixture(api, t, 'axi-3198-join-second-no-column.csv');
    await serveCarriers(['join.attach', 'describe.count', CHI]);
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('FR141 AXI-3198.1 A30-1 — the analysis saves: join stage, B16 step, second dataset declared as an input and never as an id', async () => {
    test.setTimeout(300_000);
    const res = await wizardRun(a, 'B16', B16_SLOTS(secondA));
    expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    await drainGoverned(api, t, res.body.runId);
    const saved = await saveFrom(res.body.viewAnalysisId);
    savedTemplateId = saved.templateId;
    const body = await savedWorkflowBody(saved.templateId);
    expect(body.planSteps).toEqual([
      { kind: 'stage', stage: 'join', facts: { joinKey: 'patient_id', secondJoinKey: 'subject', unmatchedRows: 'drop' } },
    ]);
    const step = (body.steps as any[]).find((s) => s.operationId === CHI);
    expect(step.template).toEqual({
      templateId: 'B16',
      facts: { rowColumn: 'arm', columnColumn: 'smoking_status' },
      datasetInputs: [{ slot: 'secondDataset', kind: 'other_dataset' }],
    });
    expect(step.roles).toEqual({ rowColumn: 'arm' });
    expect(JSON.stringify(body)).not.toContain(secondA);
  });

  test('FR142 AC23 AXI-3198.2 A30-2 — launched on B with its own second dataset, the nodes equal a fresh B16 compile there', async () => {
    test.setTimeout(300_000);
    test.skip(!savedTemplateId, 'AXI-3198.1 did not save');
    const replay = await wizardRun(b, savedTemplateId!, [slot('secondDataset', secondB)]);
    expect(replay.body.ok, JSON.stringify(replay.body)).toBe(true);
    const plan = await planOf(replay.body.planId);
    const fresh = await compileTemplate(api, t, b, 'B16', {
      datasetId: b.datasetId, groupingColumn: 'arm', joinKey: 'patient_id', secondDataset: secondB,
      secondJoinKey: 'subject', secondColumn: 'smoking_status', unmatchedRows: 'drop',
    });
    expect(fresh.body.ok, JSON.stringify(fresh.body)).toBe(true);
    for (const operationId of ['join.attach', 'describe.count', CHI]) {
      const { id: _a, dependsOn: _b, ...replayed } = nodeOf(plan, operationId);
      const { id: _c, dependsOn: _d, ...compiled } = nodeOf(fresh.body.plan, operationId);
      expect(replayed, operationId).toEqual(compiled);
    }
    expect(nodeOf(plan, 'join.attach').operation.referentDatasets[1]).toEqual({ datasetId: secondB, key: ['subject'] });
    await drainGoverned(api, t, replay.body.runId);
  });

  test('FR142 AXI-3198.3 A30-3 — a second dataset without the recorded column is refused by name, before any run', async () => {
    test.skip(!savedTemplateId, 'AXI-3198.1 did not save');
    const refused = await wizardRun(b, savedTemplateId!, [slot('secondDataset', noColumn)]);
    expect(refused.body.ok).toBe(false);
    expect(JSON.stringify(refused.body.messages)).toContain(
      "the recorded categorical column 'smoking_status' is not a column of the chosen second dataset",
    );
    expect(refused.body).not.toHaveProperty('runId');
  });

  test('FR142 AXI-3198.4 A30-4 — no second dataset chosen is refused by name; the workflow records none to fall back on', async () => {
    test.skip(!savedTemplateId, 'AXI-3198.1 did not save');
    const refused = await wizardRun(b, savedTemplateId!, []);
    expect(refused.body.ok).toBe(false);
    expect(refused.body.ruleIds).toContain('WIZ_WORKFLOW_DATASET_INPUT');
    expect(refused.body).not.toHaveProperty('runId');
  });

  test('FR142 AXI-3198.7 A30-7 — Run a workflow offers the second dataset from the project, none chosen, the analysed one excluded; Run waits for it', async ({ page }) => {
    test.setTimeout(300_000);
    test.skip(!savedTemplateId, 'AXI-3198.1 did not save');
    await signIn(page);
    await page.goto(`${BASE_URL}/run-workflow?datasetId=${b.datasetId}`);
    const card = page.getByTestId(`run-workflow-card-${savedTemplateId}`);
    await expect(card).toBeVisible({ timeout: 60_000 });
    await page.getByTestId(`run-workflow-configure-${savedTemplateId}`).click();
    const picker = page.getByTestId('run-workflow-dataset-input-secondDataset');
    await expect(picker).toBeVisible();
    await expect(picker.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(page.getByTestId(`run-workflow-dataset-secondDataset-${b.datasetId}`)).toHaveCount(0);
    const review = page.locator('[data-testid^="rw-step-review-"], [data-testid="run-workflow-review"]').first();
    await expect(review).toBeDisabled();
    await page.getByTestId(`run-workflow-dataset-secondDataset-${secondB}`).click();
    await expect(page.getByTestId(`run-workflow-dataset-secondDataset-${secondB}`)).toHaveAttribute('data-selected', 'true');
    await expect(review).toBeEnabled();
    await review.click();
    const run = page.getByTestId('run-workflow-run');
    await expect(run).toBeEnabled();
    await run.click();
    await expect(page.getByTestId(`run-workflow-result-${b.datasetId}`).getByRole('link', { name: 'Open result' })).toBeVisible({ timeout: 120_000 });
  });
});
