import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { compileTemplate, drainGoverned, ingestCsvFixture, submitGoverned } from '../AXI-2308/harness/opening-templates';
import { wizardBody } from '../AXI-2308/harness/result-page';
import { requireThrowawayStack } from './harness/fixture-governance';
import { serveCarriers } from './harness/carriers';

/**
 * AXI-3204 (epic AXI-2913 — A36, FR157, FR158, EC36, AC28, NFR6): B9's T4 hand-off over several
 * clinical measures is ONE corrected family (one `stats.correlation_matrix` bound with
 * `covariateColumns`, Benjamini-Hochberg across the measures inside the run — decision D22 OPEN,
 * lead recommendation implemented), and B6 accepts `covariates: []` as "no covariates".
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A36.
 *
 * Fixture: `tests/AXI-2308/fixtures/opening-templates-paul-header.csv` (24 rows). Numeric clinical
 * columns: `igg4_g_l`, `atteinte_pancreatique`, `age`; `age` is the hand-off covariate, so the T4
 * family has two measures (the fixture has no third numeric clinical column).
 *
 * A36-3 and A36-4 execute: they need a stack whose back AND bio-compute carry AXI-3204 (the bio
 * `covariateColumns` cell path). Run with `API_BASE_URL=<...> npx playwright test tests/AXI-2913/AXI-3204-*`.
 */

const FIXTURE = 'opening-templates-paul-header.csv';
const TAXA = ['microbiote_igg4_cer_228', 'microbiote_igg4_mag4_27', 'microbiote_igg4_mag4_22', 'microbiote_igg4_mag4_13'];
const B9 = {
  groupingColumn: 'sexe',
  groups: ['F', 'M'],
  taxa: TAXA,
  minPrevalence: '0.1',
  sampleKey: 'patient_id',
};
const MEASURES = ['igg4_g_l', 'atteinte_pancreatique'];
const CLUSTER = 'cluster_selon_acr_eular_2019';
const WIZARD_RUNS = '/api/v1/guided-analysis/wizard-runs';

let api: Api;
let t: Tenant;
let datasetId: string;
let dataset: AnchoredDataset;

const operationNodes = (plan: any) => (plan.nodes as any[]).filter((n) => n.operation);
const nodesOf = (plan: any, op: string) => operationNodes(plan).filter((n) => n.operation.operationId === op);

async function compiledOk(templateId: string, parameters: Record<string, unknown>) {
  const res = await compileTemplate(api, t, dataset, templateId, { datasetId, ...parameters });
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
  return res.body;
}

test.describe.serial('AXI-3204 T4 hand-off family and B6 empty covariates @SI-045 @SI-069 @SI-021 @SI-023', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    await requireThrowawayStack('AXI-3204'); // FR130: never write to a shared stack
    api = await adminApi();
    t = await ensureTenant(api);
    datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('A36-1 FR157 AC28 — a covariate and 2 measures compile ONE adjusted correlation matrix, one BH family, narrated', async () => {
    const result = await compiledOk('B9', { ...B9, clinicalMeasures: MEASURES, handoffCovariate: 'age' });
    expect(nodesOf(result.plan, 'stats.partial_correlation')).toHaveLength(0);
    const matrices = nodesOf(result.plan, 'stats.correlation_matrix');
    expect(matrices).toHaveLength(1);
    expect(matrices[0].operation.roleBindings).toEqual({
      referenceColumns: ['value'],
      variableColumns: MEASURES,
      covariateColumns: ['age'],
    });
    expect(matrices[0].operation.operationParams).toMatchObject({ method: 'spearman', familyScope: 'global' });
    expect(matrices[0].params.multipleTesting).toEqual({ method: 'benjamini_hochberg', scope: 'run', declaredFamilySize: 2 });
    expect(matrices[0].why).toMatch(/2 adjusted correlations \(igg4_g_l, atteinte_pancreatique\) are corrected for multiple testing across each other as one Benjamini-Hochberg family/);
    expect(JSON.stringify(result.plan)).not.toMatch(/NOT corrected/);
  });

  test('A36-2 FR157 NFR6 — a covariate and ONE measure keep T4\'s single partial correlation', async () => {
    const result = await compiledOk('B9', { ...B9, clinicalMeasures: ['igg4_g_l'], handoffCovariate: 'age' });
    expect(nodesOf(result.plan, 'stats.correlation_matrix')).toHaveLength(0);
    expect(nodesOf(result.plan, 'stats.partial_correlation').map((n) => n.operation.roleBindings)).toEqual([
      { xColumn: 'value', yColumn: 'igg4_g_l', covariateColumns: ['age'] },
    ]);
  });

  test('A36-3 FR157 AC28 — the adjusted family runs: the matrix node settles green on the governed path', async () => {
    test.setTimeout(300_000);
    const result = await compiledOk('B9', { ...B9, clinicalMeasures: MEASURES, handoffCovariate: 'age' });
    await serveCarriers(operationNodes(result.plan).map((n) => n.operation.operationId)); // D15: skips the run, never the compiles
    const runId = await submitGoverned(api, t, result.plan, datasetId);
    const status = await drainGoverned(api, t, runId);
    const [matrix] = nodesOf(result.plan, 'stats.correlation_matrix');
    const ran = status.nodes.find((n: any) => n.nodeId.endsWith(matrix.id));
    expect(ran?.status, JSON.stringify(status.nodes)).toMatch(/^(SUCCEEDED|REUSED)$/);
  });

  test('A36-4 FR158 EC36 — a B6 wizard run with covariates: [] is accepted (never WIZ_VALUE_SHAPE)', async () => {
    test.setTimeout(300_000);
    const body = wizardBody(t, dataset, 'B6', `Does survival on age/igg4_g_l differ across ${CLUSTER}?`, 'compare_groups', [
      { slot: 'timeColumn', value: 'age' },
      { slot: 'eventColumn', value: 'igg4_g_l' },
      { slot: 'groupingColumn', value: CLUSTER },
      { slot: 'covariates', value: [] },
    ]);
    const res = await api.post(WIZARD_RUNS, body, t.headers);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    expect(JSON.stringify(res.body)).not.toMatch(/WIZ_VALUE_SHAPE/);
  });

  test('A36-5 FR158 EC36 — covariates: [] compiles Kaplan-Meier and log-rank only, the plan of a run that never answered', async () => {
    const empty = await compiledOk('B6', { timeColumn: 'age', eventColumn: 'igg4_g_l', groupingColumn: CLUSTER, covariates: [] });
    const unanswered = await compiledOk('B6', { timeColumn: 'age', eventColumn: 'igg4_g_l', groupingColumn: CLUSTER });
    const ops = (plan: any) => operationNodes(plan).map((n) => n.operation.operationId);
    expect(ops(empty.plan)).toEqual(['stats.kaplan_meier', 'stats.log_rank']);
    expect(ops(empty.plan)).toEqual(ops(unanswered.plan));
    expect(operationNodes(empty.plan).map((n) => n.operation)).toEqual(operationNodes(unanswered.plan).map((n) => n.operation));
  });

  test('A36-6 NFR6 — B6 with 2 covariates still compiles the Cox re-estimate over exactly those columns', async () => {
    const result = await compiledOk('B6', {
      timeColumn: 'age',
      eventColumn: 'igg4_g_l',
      groupingColumn: CLUSTER,
      covariates: ['atteinte_pancreatique', 'microbiote_igg4_cer_228'],
    });
    const [cox] = nodesOf(result.plan, 'stats.cox_proportional_hazards');
    expect(cox.operation.roleBindings).toMatchObject({ covariates: ['atteinte_pancreatique', 'microbiote_igg4_cer_228'] });
  });
});
