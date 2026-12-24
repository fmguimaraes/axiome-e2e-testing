import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { approveCarriersFor } from '../AXI-1762/seeded-rule-approval';
import { compileTemplate, drainGoverned, ingestCsvFixture, submitGoverned } from '../AXI-2308/harness/opening-templates';

/**
 * AXI-3196 (epic AXI-2913 — A28, FR136, FR137, FR138, EC33, NFR6, AC23): a B11 "Counts to differential
 * expression" analysis saved as a workflow records the DESeq2 step from the run's plan node (sample
 * key, count columns, condition column, two conditions) and no sample-condition map. Replayed on a
 * second raw-count table with the same columns, it compiles through B11's own compile: the node
 * equals a fresh B11 compile on that table, and the map is read off ITS rows at run time.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A28.
 * Fixtures (synthetic): `tests/AXI-2308/fixtures/axi-2941-counts.csv` (A), `axi-3196-counts-b.csv` (B,
 * other samples), `axi-3196-counts-no-condition.csv` (no condition column).
 *
 * STATUS: AUTHORED, NOT RUN this story (no isolated stack; running against the shared demo would write
 * to an existing database). Run with `API_BASE_URL=<isolated stack> npx playwright test tests/AXI-2913/AXI-3196-*`.
 */

const WIZARD_RUNS = '/api/v1/guided-analysis/wizard-runs';
const DESEQ2 = 'stats.deseq2_differential_expression';
const COUNT_COLUMNS = Array.from({ length: 12 }, (_, i) => `GENE${String(i + 1).padStart(2, '0')}`);
const slot = (name: string, value: unknown) => ({ slot: name, value, provenance: 'decided', answeredAt: new Date().toISOString() });

let api: Api;
let t: Tenant;
let a: AnchoredDataset;
let b: AnchoredDataset;
let noCondition: AnchoredDataset;
let bId: string;
let launched: any;
let savedTemplateId: string | undefined;

const deseqOf = (plan: any) => {
  const nodes = (plan.nodes as any[]).filter((n) => n.operation?.operationId === DESEQ2);
  expect(nodes, DESEQ2).toHaveLength(1);
  return nodes[0];
};
const withoutPlacement = ({ id: _id, dependsOn: _deps, ...rest }: any) => rest;

async function anchored(datasetId: string): Promise<AnchoredDataset> {
  const d = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
  if (!d) throw new Error(`fixture dataset ${datasetId} could not be anchored`);
  return d;
}

async function subjectKeyMapped(datasetId: string) {
  await expect
    .poll(async () => {
      const r = await api.get(`/api/v1/projects/${t.projectId}/datasets/${datasetId}/field-mappings`, t.headers);
      const mappings: any[] = Array.isArray(r.body) ? r.body : [];
      return mappings.find((m) => m.canonicalField === 'patient_id' && m.status === 'matched')?.sourceField ?? null;
    }, { timeout: 60_000, intervals: [1_000] })
    .toBe('sample_id');
}

function wizardRun(dataset: AnchoredDataset, templateId: string, slots: unknown[]) {
  return api.post(WIZARD_RUNS, {
    projectId: t.projectId, dataset, question: 'Which genes differ between control and treated?',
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

async function firstEvidenceId(viewAnalysisId: string): Promise<string> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const res = await api.get(`/api/v1/view-analyses/${viewAnalysisId}/evidences`, t.headers);
    const list = (res.body?.data ?? res.body) as any[];
    if (Array.isArray(list) && list.length > 0) return list[0].id;
    await new Promise((r) => setTimeout(r, 2_000));
  }
  throw new Error(`no evidence was minted on analysis ${viewAnalysisId}`);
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

const B11_SLOTS = () => [
  slot('sampleKey', 'sample_id'),
  slot('countColumns', COUNT_COLUMNS),
  slot('conditionColumn', 'condition'),
  slot('groups', ['control', 'treated']),
];

test.describe.serial('AXI-3196 A28 — a B11 analysis saved as a workflow replays through B11 @SI-072 @SI-045 @SI-002', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    api = await adminApi();
    t = await ensureTenant(api);
    const aId = await ingestCsvFixture(api, t, 'axi-2941-counts.csv');
    bId = await ingestCsvFixture(api, t, 'axi-3196-counts-b.csv');
    const noConditionId = await ingestCsvFixture(api, t, 'axi-3196-counts-no-condition.csv');
    a = await anchored(aId);
    b = await anchored(bId);
    noCondition = await anchored(noConditionId);
    await subjectKeyMapped(aId);
    await subjectKeyMapped(bId);
    await approveCarriersFor([DESEQ2]);
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('AXI-3196.1 A28-1 FR136 — a B11 analysis saves as a workflow: the step carries the four facts and no sample-condition map', async () => {
    test.setTimeout(300_000);
    const res = await wizardRun(a, 'B11', B11_SLOTS());
    expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    launched = res.body;
    await drainGoverned(api, t, launched.runId);
    const evidenceId = await firstEvidenceId(launched.viewAnalysisId);
    const saved = await api.post('/api/v1/workflows', { source: { kind: 'evidence', id: evidenceId } }, t.headers);
    expect(saved.body.ok, JSON.stringify(saved.body)).toBe(true);
    savedTemplateId = saved.body.templateId;
    const body = await savedWorkflowBody(saved.body.templateId);
    expect(body.steps).toHaveLength(1);
    expect(body.steps[0].operationId).toBe(DESEQ2);
    expect(body.steps[0].template).toEqual({
      templateId: 'B11',
      facts: { sampleKey: 'sample_id', countColumns: COUNT_COLUMNS, conditionColumn: 'condition', conditions: ['control', 'treated'] },
    });
    expect(JSON.stringify(body.steps[0])).not.toContain('sampleConditionMap');
  });

  test('AXI-3196.2 A28-2 FR137 AC23 — replayed on fixture B, the DESeq2 node equals a fresh B11 compile on B, and the run reads B\'s own map', async () => {
    test.setTimeout(300_000);
    test.skip(!savedTemplateId, 'AXI-3196.1 did not save');
    const replay = await wizardRun(b, savedTemplateId!, []);
    expect(replay.body.ok, JSON.stringify(replay.body)).toBe(true);
    const replayed = deseqOf(await planOf(replay.body.planId));
    const fresh = await compileTemplate(api, t, b, 'B11', {
      datasetId: bId, sampleKey: 'sample_id', countColumns: COUNT_COLUMNS, conditionColumn: 'condition', groups: ['control', 'treated'],
    });
    expect(fresh.body.ok, JSON.stringify(fresh.body)).toBe(true);
    expect(withoutPlacement(replayed)).toEqual(withoutPlacement(deseqOf(fresh.body.plan)));
    expect(replayed.operation.operationParams).toEqual({});
    await drainGoverned(api, t, replay.body.runId);
    const run = await latestRunOf(DESEQ2);
    expect(Object.keys(run.operationParams?.sampleConditionMap ?? {}).sort()).toEqual(
      ['B01', 'B02', 'B03', 'B04', 'B05', 'B06', 'B07', 'B08', 'B09', 'B10'],
    );
  });

  test('AXI-3196.3 A28-3 FR138 — a target without the condition column is refused by name before any run', async () => {
    test.skip(!savedTemplateId, 'AXI-3196.1 did not save');
    const res = await wizardRun(noCondition, savedTemplateId!, []);
    expect(res.body.ok).toBe(false);
    expect(JSON.stringify(res.body)).toContain('WORKFLOW_REPLAY_TEMPLATE_STEP');
    expect(JSON.stringify(res.body)).toContain("the condition column 'condition' is not in this dataset");
    expect(res.body).not.toHaveProperty('runId');
  });

  test('AXI-3196.4 A28-4 EC33 — a B11 run on a map the caller declared is refused at save, by name', async () => {
    test.setTimeout(300_000);
    const declared = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`S0${i + 1}`, i < 4 ? 'control' : 'treated']));
    const compiled = await compileTemplate(api, t, a, 'B11', {
      datasetId: a.datasetId, sampleKey: 'sample_id', countColumns: COUNT_COLUMNS, conditionColumn: 'condition',
      groups: ['control', 'treated'], sampleConditionMap: declared,
    });
    expect(compiled.body.ok, JSON.stringify(compiled.body)).toBe(true);
    const runId = await submitGoverned(api, t, compiled.body.plan, a.datasetId);
    await drainGoverned(api, t, runId);
    const run = await latestRunOf(DESEQ2);
    expect(run.operationParams?.sampleConditionMap).toEqual(declared);
    expect(run.viewAnalysisId, JSON.stringify(run)).toBeTruthy();
    const evidenceId = await firstEvidenceId(run.viewAnalysisId);
    const saved = await api.post('/api/v1/workflows', { source: { kind: 'evidence', id: evidenceId } }, t.headers);
    expect(JSON.stringify(saved.body)).toContain('WORKFLOW_STEP_NOT_REPLAYABLE');
    expect(JSON.stringify(saved.body)).toContain("it is not recorded that its sampleConditionMap was read from the dataset's rows");
  });
});
