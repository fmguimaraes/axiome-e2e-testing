import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { requireThrowawayStack } from './harness/fixture-governance';
import { createSubjectKeyProject, mapSubjectKey } from './harness/subject-key-project';
import {
  OPENING_TEMPLATES_PATH,
  compileTemplate,
  drainGoverned,
  ingestCsvFixture,
  submitGoverned,
} from '../AXI-2308/harness/opening-templates';

/**
 * AXI-2941 (epic AXI-2913 — A20, FR102, FR103, FR104, AC17, AC18): B11 "Counts to differential
 * expression" (ONE `stats.deseq2_differential_expression` node; on the wizard path the
 * sample-condition map is built server-side from the referent rows at run time), B12 "Discovery
 * with holdout" (phase one compiled: split, then one cut-off proposal on the exploration arm;
 * phase two by the person: capture the cut-off, declare the criteria — which publishes the held-out
 * arm — and tally on it, NOT derived on the same data) and B13 "Gene-set enrichment" (ONE
 * `stats.gene_set_overrepresentation` node over the DE table and a SECOND uploaded dataset).
 *
 * Both are template-only `ShapeSpec`s, so this drives the compile endpoint with
 * `{ templateId, parameters }` (the AXI-2935/AXI-2938 pattern) — no LLM call.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A20.
 * Fixtures (synthetic, seeded): `tests/AXI-2308/fixtures/axi-2941-*.csv`.
 *
 * STATUS: AUTHORED, NOT RUN this story (standing instruction: do not run e2e against the shared
 * demo). Run with `API_BASE_URL=<isolated stack> npx playwright test tests/AXI-2913/AXI-2941-*`.
 */

const COUNTS = 'axi-2941-counts.csv';
const DE_TABLE = 'axi-2941-de-table.csv';
const GENE_SETS = 'axi-2941-gene-sets.csv';
const COHORT = 'axi-2941-cohort.csv';
const COUNT_COLUMNS = Array.from({ length: 12 }, (_, i) => `GENE${String(i + 1).padStart(2, '0')}`);
const SAMPLE_CONDITIONS: Record<string, string> = Object.fromEntries(
  Array.from({ length: 8 }, (_, i) => [`S0${i + 1}`, i < 4 ? 'control' : 'treated']),
);
const OPERATIONS = [
  'stats.deseq2_differential_expression',
  'stats.gene_set_overrepresentation',
  'split.exploration_holdout',
  'stats.cutoff_roc_youden',
  'stats.cutoff_tally',
];

let api: Api;
let t: Tenant;
let countsId: string;
let deId: string;
let setsId: string;
let cohortId: string;
let cohort: AnchoredDataset;
let counts: AnchoredDataset;
let de: AnchoredDataset;

const operationNodes = (plan: any) => (plan.nodes as any[]).filter((n) => n.operation);

async function anchored(datasetId: string): Promise<AnchoredDataset> {
  const a = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
  if (!a) throw new Error(`fixture dataset ${datasetId} could not be anchored`);
  return a;
}

async function compiledOk(dataset: AnchoredDataset, templateId: string, parameters: Record<string, unknown>) {
  const res = await compileTemplate(api, t, dataset, templateId, parameters);
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
  return res.body;
}

async function runsGreen(plan: any, datasetId: string) {
  await serveCarriers(OPERATIONS); // D15: skips the run, never the compile checks above
  const runId = await submitGoverned(api, t, plan, datasetId);
  const status = await drainGoverned(api, t, runId);
  for (const node of status.nodes) {
    expect(node.status, JSON.stringify(node)).toMatch(/^(SUCCEEDED|REUSED|AWAITING_APPROVAL)$/);
  }
  return status;
}

const B11_PARAMS = () => ({
  datasetId: countsId,
  sampleKey: 'sample_id',
  conditionColumn: 'condition',
  groups: ['control', 'treated'],
  countColumns: COUNT_COLUMNS,
  sampleConditionMap: SAMPLE_CONDITIONS,
});

const B13_PARAMS = () => ({
  datasetId: deId,
  geneIdColumn: 'gene',
  significantColumn: 'significant',
  geneSetDataset: setsId,
  geneSetNameColumn: 'pathway',
  geneSetGeneIdColumn: 'gene_id',
  geneIdType: 'gene_symbol',
  minSetSize: '5',
  maxSetSize: 'none',
});

test.describe.serial('AXI-2941 A20 routes — counts to DE, discovery with holdout and gene-set enrichment @SI-045 @SI-046 @SI-067', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    api = await adminApi();
    await requireThrowawayStack('AXI-2941'); // before the first write
    const project = await createSubjectKeyProject(api, await ensureTenant(api), 'axi2941_b11');
    t = project.tenant;
    countsId = await ingestCsvFixture(api, t, COUNTS);
    deId = await ingestCsvFixture(api, t, DE_TABLE);
    setsId = await ingestCsvFixture(api, t, GENE_SETS);
    cohortId = await ingestCsvFixture(api, t, COHORT);
    await mapSubjectKey(api, project, 'sample_id', [countsId]);
    counts = await anchored(countsId);
    de = await anchored(deId);
    cohort = await anchored(cohortId);
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('AXI-2941.1 AC17 — B11, B12 and B13 are offered with their slots', async () => {
    const res = await api.get(OPENING_TEMPLATES_PATH, t.headers);
    expect(res.status).toBe(200);
    const rows = res.body as any[];
    const ids = rows.map((r) => r.templateId);
    expect(ids).toEqual(expect.arrayContaining(['B11', 'B12', 'B13']));
    const b12 = rows.find((r) => r.templateId === 'B12');
    expect(b12.label).toBe('Discovery with holdout');
    expect(b12.clarificationSlots).toEqual(
      expect.arrayContaining(['patientKey', 'groupingColumn', 'positiveGroup', 'marker', 'cutoffMethod', 'holdoutRatio']),
    );
    expect(b12.slotKinds.holdoutRatio.type).toBe('declared_choice');
    expect(b12.slotKinds.holdoutRatio).not.toHaveProperty('default');
    const b11 = rows.find((r) => r.templateId === 'B11');
    expect(b11.label).toBe('Counts to differential expression');
    expect(b11.clarificationSlots).toEqual(expect.arrayContaining(['sampleKey', 'countColumns', 'conditionColumn', 'groups']));
    const b13 = rows.find((r) => r.templateId === 'B13');
    expect(b13.label).toBe('Gene-set enrichment');
    expect(b13.slotKinds.geneSetDataset).toEqual({ type: 'other_dataset' });
    expect(b13.slotKinds.geneIdType.type).toBe('declared_choice');
  });

  test('AXI-2941.2 FR102, AC18 — B11 compiles ONE DESeq2 node over the counts and the declared map, and it runs', async () => {
    test.setTimeout(240_000);
    const result = await compiledOk(counts, 'B11', B11_PARAMS());
    const nodes = operationNodes(result.plan);
    expect(nodes.map((n) => n.operation.operationId)).toEqual(['stats.deseq2_differential_expression']);
    expect(nodes[0].operation.roleBindings).toMatchObject({ subjectKey: 'sample_id', countColumns: COUNT_COLUMNS });
    expect(nodes[0].operation.operationParams).toEqual({ sampleConditionMap: SAMPLE_CONDITIONS });
    await runsGreen(result.plan, countsId);
  });

  test('AXI-2941.3 FR102 — B11 on the wizard path (no map) records the two columns, and the run builds the map from the rows', async () => {
    test.setTimeout(240_000);
    const { sampleConditionMap: _omitted, ...params } = B11_PARAMS();
    const result = await compiledOk(counts, 'B11', params);
    const [node] = operationNodes(result.plan);
    expect(node.operation.operationParams).toEqual({});
    expect(node.operation.rowDerivedParams).toEqual([
      { param: 'sampleConditionMap', kind: 'column_map', keyColumn: 'sample_id', valueColumn: 'condition', values: ['control', 'treated'] },
    ]);
    await runsGreen(result.plan, countsId);
    const run = await latestRunOf('stats.deseq2_differential_expression');
    expect(run.operationParams?.sampleConditionMap, JSON.stringify(run)).toEqual(SAMPLE_CONDITIONS);
  });

  test('AXI-2941.4 FR104, AC18 — B13 compiles ONE gene-set node over the DE table and the gene-set dataset, and it runs', async () => {
    test.setTimeout(240_000);
    const result = await compiledOk(de, 'B13', B13_PARAMS());
    const nodes = operationNodes(result.plan);
    expect(nodes.map((n) => n.operation.operationId)).toEqual(['stats.gene_set_overrepresentation']);
    expect(nodes[0].operation.roleBindings).toMatchObject({ geneId: 'gene', significant: 'significant', setName: 'pathway' });
    expect(nodes[0].operation.operationParams).toEqual({ geneIdType: 'gene_symbol', minSetSize: 5 });
    expect(nodes[0].operation.referentDatasets).toEqual([
      { datasetId: deId, key: ['gene'] },
      { datasetId: setsId, key: ['gene_id'] },
    ]);
    await runsGreen(result.plan, deId);
  });

  test('AXI-2941.5 FR104 EC — B13 refuses the DE table as its own gene-set table, no plan', async () => {
    const res = await compileTemplate(api, t, de, 'B13', { ...B13_PARAMS(), geneSetDataset: deId });
    expect(res.body.ok).toBe(false);
    expect(JSON.stringify(res.body)).toContain('must be a second dataset');
    expect(res.body).not.toHaveProperty('plan');
  });

  test('AXI-2941.6 FR104 EC — B13 refuses an undeclared identifier type (no default), no plan', async () => {
    const { geneIdType: _omitted, ...params } = B13_PARAMS();
    const res = await compileTemplate(api, t, de, 'B13', params);
    expect(res.body.ok).toBe(false);
    expect(res.body).not.toHaveProperty('plan');
  });

  test("AXI-2941.10 FR102 — B11's sample column must be the dataset's subject-key mapping: any other column is refused by name", async () => {
    // Precondition the B11 run already depends on: DESeq2 reads `subjectKey` from this mapping.
    let mappings: any[] = [];
    await expect
      .poll(async () => {
        const r = await api.get(`/api/v1/projects/${t.projectId}/datasets/${countsId}/field-mappings`, t.headers);
        mappings = Array.isArray(r.body) ? r.body : [];
        return mappings.find((m) => m.canonicalField === 'patient_id' && m.status === 'matched')?.sourceField ?? null;
      }, { timeout: 60_000, intervals: [1_000] })
      .toBe('sample_id');
    const params = { ...B11_PARAMS(), sampleKey: 'GENE01', countColumns: COUNT_COLUMNS.slice(1) };
    const res = await compileTemplate(api, t, counts, 'B11', params);
    expect(res.body.ok).toBe(false);
    expect(res.body.code).toBe('GUARD_UNMET');
    expect(res.body.ruleIds).toContain('B11.sampleKey');
    expect(res.body.messages.join('; ')).toContain("'GENE01' is not the dataset's subject-key column 'sample_id'");
    expect(res.body).not.toHaveProperty('plan');
  });

  test('AXI-2941.7 FR103 — B12 phase one compiles the split first and ONE cut-off proposal, and both run', async () => {
    test.setTimeout(300_000);
    const result = await compiledOk(cohort, 'B12', B12_PARAMS());
    const nodes = operationNodes(result.plan);
    expect(nodes.map((n) => n.operation.operationId)).toEqual(['split.exploration_holdout', 'stats.cutoff_roc_youden']);
    expect(nodes[1].dependsOn).toContain(nodes[0].id);
    expect(nodes.some((n) => n.operation.operationId === 'stats.cutoff_tally')).toBe(false);
    await runsGreen(result.plan, cohortId);
  });

  test('AXI-2941.8 FR103 — B12 refuses an undeclared method or holdout fraction (no default), no plan', async () => {
    const { cutoffMethod: _m, ...noMethod } = B12_PARAMS();
    const { holdoutRatio: _r, ...noRatio } = B12_PARAMS();
    for (const params of [noMethod, noRatio]) {
      const res = await compileTemplate(api, t, cohort, 'B12', params);
      expect(res.body.ok, JSON.stringify(res.body)).toBe(false);
      expect(res.body).not.toHaveProperty('plan');
    }
  });

  test('AXI-2941.9 FR103 — phase two: the captured cut-off, tallied on the published held-out arm, is NOT derived on the same data', async () => {
    test.setTimeout(300_000);
    await serveCarriers(OPERATIONS); // D15: phase two reads phase one's runs
    const ws = `/api/v1/workspaces/${t.workspaceId}`;
    const proposal = await latestRunOf('stats.cutoff_roc_youden');
    const split = await latestRunOf('split.exploration_holdout');
    const table = await api.get(`/api/v1/rule-runs/${proposal.id}/table?page=1&limit=50`, t.headers);
    const cut = (table.body?.rows ?? []).find((r: any) => r.measurement === 'marker_a');
    expect(cut, JSON.stringify(table.body)).toBeTruthy();
    const choice = await api.post(`${ws}/cutoff-choices`, {
      measurement: 'marker_a', projectId: t.projectId, snapshotId: proposal.snapshotId,
      presentedProposals: [{ proposalId: 'data:marker_a', sourceType: 'data_derived', label: 'ROC/Youden', operator: 'gte', valueLow: cut.cutoff, ruleRunId: proposal.id }],
      chosenProposalId: 'data:marker_a', rationale: 'AXI-2941 e2e: the ROC/Youden proposal on the exploration arm.',
    }, t.headers);
    expect(choice.status, JSON.stringify(choice.body)).toBe(201);
    const decision = await api.post(`${ws}/decisions`, {
      label: 'AXI-2941 e2e decision', type: 'biomarker_threshold', projectId: t.projectId, context: { intendedUse: 'RUO' }, evidenceLinks: [],
      evidenceValues: [{ metric: 'axi_2941_e2e_placeholder', value: 1, unit: 'count', sourceSnapshotId: proposal.snapshotId }],
    }, t.headers);
    expect(decision.status, JSON.stringify(decision.body)).toBe(201);
    const questionKey = split.operationParams?.questionKey;
    expect(questionKey).toBe(`B12:${cohortId}:status:marker_a`);
    const criteria = await api.post(`${ws}/verdict-criteria`, {
      decisionDraftId: decision.body.id, projectId: t.projectId, questionKey,
      criteria: [{ metric: 'sensitivity', operator: 'gte', threshold: 0.5 }], narrative: 'AXI-2941: sensitivity at least 0.5 on the held-out arm.',
    }, t.headers);
    expect(criteria.status, JSON.stringify(criteria.body)).toBe(201);
    const snaps = await api.get(`/api/v1/view-analyses/${split.viewAnalysisId}/snapshots?page=1&limit=100`, t.headers);
    const holdout = (snaps.body?.data ?? snaps.body ?? []).find((s: any) => s.name === 'Holdout arm' && s.ruleRunId === split.id);
    expect(holdout, 'declaring the criteria published the held-out arm').toBeTruthy();
    const ruleId = (await latestRunOf('stats.cutoff_roc_youden')).ruleId;
    const submit = await api.post('/api/v1/rule-runs', {
      ruleId, runKind: 'STATISTICAL', operationId: 'stats.cutoff_tally',
      roleBindings: { groupColumn: 'status', valueColumns: ['marker_a'] },
      operationParams: { positiveGroup: 'case', cutoffChoiceId: choice.body.id },
      projectId: t.projectId, workspaceId: t.workspaceId, datasetId: cohortId,
      snapshotId: holdout.id, viewAnalysisId: split.viewAnalysisId, scope: 'FILTERED',
    }, t.headers);
    expect(submit.status, JSON.stringify(submit.body)).toBeLessThan(300);
    const tally = await api.get(`/api/v1/rule-runs/${submit.body.ruleRunId}`, t.headers);
    expect(tally.body.operationParams?.thresholdDerivedOnSameData, JSON.stringify(tally.body)).toBe(false);
  });
});

const B12_PARAMS = () => ({
  datasetId: cohortId,
  patientKey: 'patient_id',
  groupingColumn: 'status',
  positiveGroup: ['case'],
  marker: 'marker_a',
  cutoffMethod: 'roc_youden',
  holdoutRatio: '0.3',
});

/** The newest run of one operation in this workspace (the governed status does not name runs). */
async function latestRunOf(operationId: string): Promise<any> {
  const res = await api.get(`/api/v1/rule-runs?workspaceId=${t.workspaceId}&limit=200`, t.headers);
  const rows: any[] = (res.body?.ruleRuns ?? []).filter((r: any) => r.operationId === operationId);
  rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  expect(rows.length, `a ${operationId} run exists`).toBeGreaterThan(0);
  return (await api.get(`/api/v1/rule-runs/${rows[0].id}`, t.headers)).body;
}

