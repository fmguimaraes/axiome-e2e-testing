import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { compileTemplate, drainGoverned, ingestCsvFixture } from '../AXI-2308/harness/opening-templates';
import { requireThrowawayStack } from './harness/fixture-governance';

/**
 * AXI-3197 (epic AXI-2913 — A29, FR139, FR140, EC34, NFR6, AC23): a B14 "Change then compare" analysis
 * run with the baseline-adjusted method (ANCOVA) saves as a workflow. The step records its design pair
 * (group factor, reference level) from the run. Replayed on a second visit table, its nodes equal a
 * fresh B14 compile there and the run compares against the recorded reference group. A table without
 * that group is refused by name before any run.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A29.
 * Fixtures (synthetic, `tests/AXI-2308/fixtures/`): `opening-templates-visits-long.csv` (A, arms
 * placebo/drug), `axi-3197-visits-b.csv` (B, other subjects, one more arm),
 * `axi-3197-visits-no-placebo.csv` (arms drug/sham).
 *
 * STATUS: AUTHORED, NOT RUN this story (no isolated stack; running against the shared demo would write
 * to an existing database). Run with `API_BASE_URL=<isolated stack> npx playwright test tests/AXI-2913/AXI-3197-*`.
 */

const WIZARD_RUNS = '/api/v1/guided-analysis/wizard-runs';
const ANCOVA = 'stats.ancova_baseline_adjusted';
const MANN_WHITNEY = 'stats.mann_whitney_u';
const slot = (name: string, value: unknown) => ({ slot: name, value, provenance: 'decided', answeredAt: new Date().toISOString() });

let api: Api;
let t: Tenant;
let a: AnchoredDataset;
let b: AnchoredDataset;
let noPlacebo: AnchoredDataset;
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
    projectId: t.projectId, dataset, question: 'Does CRP at W12 differ between arms, adjusted for W0?',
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

async function latestRunOf(operationId: string): Promise<any> {
  const res = await api.get(`/api/v1/rule-runs?workspaceId=${t.workspaceId}&limit=200`, t.headers);
  const rows: any[] = (res.body?.ruleRuns ?? []).filter((r: any) => r.operationId === operationId);
  rows.sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
  expect(rows.length, `a ${operationId} run exists`).toBeGreaterThan(0);
  return (await api.get(`/api/v1/rule-runs/${rows[0].id}`, t.headers)).body;
}

const B14_SLOTS = (method: string) => [
  slot('outcome', 'crp'),
  slot('visitColumn', 'visit'),
  slot('visits', ['W0', 'W12']),
  slot('groupingColumn', 'arm'),
  slot('groups', ['placebo', 'drug']),
  slot('referenceGroup', ['placebo']),
  slot('method', method),
];

test.describe.serial('AXI-3197 A29 — a baseline-adjusted B14 analysis saved as a workflow replays with its reference group @SI-072 @SI-045 @SI-002 @SI-017', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    await requireThrowawayStack('AXI-3197'); // FR130: never write to a shared stack
    api = await adminApi();
    t = await ensureTenant(api);
    a = await anchored('opening-templates-visits-long.csv');
    b = await anchored('axi-3197-visits-b.csv');
    noPlacebo = await anchored('axi-3197-visits-no-placebo.csv');
    await serveCarriers(['delta.difference', ANCOVA, MANN_WHITNEY]);
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('FR139 AXI-3197.1 A29-1 — the analysis saves; the step carries the design pair the run recorded', async () => {
    test.setTimeout(300_000);
    const res = await wizardRun(a, 'B14', B14_SLOTS('baseline_adjusted'));
    expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    await drainGoverned(api, t, res.body.runId);
    const saved = await saveFrom(res.body.viewAnalysisId);
    savedTemplateId = saved.templateId;
    const body = await savedWorkflowBody(saved.templateId);
    expect(body.planSteps.map((s: any) => s.kind)).toEqual(['stage']);
    const step = (body.steps as any[]).find((s) => s.operationId === ANCOVA);
    expect(step.template).toEqual({
      templateId: 'B14',
      facts: { outcome: 'crp_W12', baseline: 'crp_W0', groupColumn: 'arm', groups: ['placebo', 'drug'] },
      designPair: { kind: 'design_pair', groupFactor: 'arm', referenceLevel: 'placebo' },
    });
    expect(step.params).not.toHaveProperty('groupReferenceLevel');
  });

  test('FR140 AC23 AXI-3197.2 A29-2 — on fixture B the nodes equal a fresh B14 compile, and the run uses the recorded reference group', async () => {
    test.setTimeout(300_000);
    test.skip(!savedTemplateId, 'AXI-3197.1 did not save');
    const replay = await wizardRun(b, savedTemplateId!, []);
    expect(replay.body.ok, JSON.stringify(replay.body)).toBe(true);
    const plan = await planOf(replay.body.planId);
    const fresh = await compileTemplate(api, t, b, 'B14', {
      datasetId: b.datasetId, outcome: 'crp', visitColumn: 'visit', visits: ['W0', 'W12'], groupingColumn: 'arm',
      groups: ['placebo', 'drug'], referenceGroup: ['placebo'], method: 'baseline_adjusted',
    });
    expect(fresh.body.ok, JSON.stringify(fresh.body)).toBe(true);
    for (const operationId of ['delta.difference', ANCOVA]) {
      expect(nodeOf(plan, operationId).operation).toEqual(nodeOf(fresh.body.plan, operationId).operation);
      expect(nodeOf(plan, operationId).params).toEqual(nodeOf(fresh.body.plan, operationId).params);
    }
    const contrast = (plan.nodes as any[]).find((n) => n.nodeType === 'design_contrast');
    expect(contrast?.params.contrast).toMatchObject({ factor: 'arm', numerator: 'drug', denominator: 'placebo' });
    expect(nodeOf(plan, ANCOVA).dependsOn).toContain(contrast.id);
    await drainGoverned(api, t, replay.body.runId);
    expect((await latestRunOf(ANCOVA)).operationParams?.groupReferenceLevel).toBe('placebo');
  });

  test('FR140 EC34 AXI-3197.3 A29-3 — a target without the recorded reference group is refused by name before any run', async () => {
    test.skip(!savedTemplateId, 'AXI-3197.1 did not save');
    const res = await wizardRun(noPlacebo, savedTemplateId!, []);
    expect(res.body.ok).toBe(false);
    expect(JSON.stringify(res.body)).toContain('WORKFLOW_REPLAY_TEMPLATE_STEP');
    expect(JSON.stringify(res.body)).toContain("the reference group 'placebo' is not a level of 'arm' in this dataset");
    expect(res.body).not.toHaveProperty('runId');
  });

  test('NFR6 AXI-3197.4 A29-4 — a B14 workflow that compared the change records no design pair and replays as before', async () => {
    test.setTimeout(300_000);
    const res = await wizardRun(a, 'B14', B14_SLOTS('compare_change'));
    expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    await drainGoverned(api, t, res.body.runId);
    const saved = await saveFrom(res.body.viewAnalysisId);
    const body = await savedWorkflowBody(saved.templateId);
    for (const step of body.steps as any[]) expect(step).not.toHaveProperty('template');
    const replay = await wizardRun(a, saved.templateId, []);
    expect(replay.body.ok, JSON.stringify(replay.body)).toBe(true);
    const plan = await planOf(replay.body.planId);
    expect((plan.nodes as any[]).some((n) => String(n.nodeType).startsWith('design_'))).toBe(false);
    expect(nodeOf(plan, MANN_WHITNEY).operation.roleBindings).toEqual({ groupColumn: 'arm', valueColumns: ['delta_crp'] });
  });
});
