import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { requireThrowawayStack } from './harness/fixture-governance';
import { OPENING_TEMPLATES_PATH, compileTemplate, ingestCsvFixture } from '../AXI-2308/harness/opening-templates';

/**
 * AXI-2939 (epic AXI-2913 — A18, FR92–FR96, NFR4, NFR6): B9 "Microbiome community" — one
 * plan of PERMANOVA (primary) + PERMDISP (its declared guard, always) + optional ANOSIM +
 * alpha diversity by group + one differential abundance per group pair. `minPrevalence`
 * has no default (FR94); the asked `sampleKey` keys a per-sample alpha-diversity STEP joined
 * onto the clinical table (`join.attach`), whose `value` is handed to T3 against the asked
 * `clinicalMeasures` (T4 with a declared `handoffCovariate`) (FR95); a declared `pairedBy` is
 * PERMANOVA's `strata` (FR96). Template-only `ShapeSpec`, so this
 * drives the compile endpoint with `{ templateId: 'B9', parameters }` like AXI-2935/2938 —
 * no LLM call.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A18.
 * A18-6 (guard p written after a governed run) and A18-7 (governed join + hand-off run) are
 * `manual` there, covered by unit tests and the AXI-2939 shared-fixture round trip.
 *
 * Fixture: `tests/AXI-2308/fixtures/opening-templates-paul-header.csv` (24 rows). `sexe`
 * (F/M) and `cluster_selon_acr_eular_2019` (C1..C4) are groupings; the four
 * `microbiote_igg4_*` columns stand in for taxa; `patient_id` is the sample key and `igg4_g_l`
 * the clinical measure. The fixture has no repeated-subject column, so A18-5 binds
 * `atteinte_pancreatique` as `pairedBy` for a COMPILE-only assertion (nothing is run).
 *
 * STATUS: AUTHORED, NOT RUN this story (7 agents share the demo stack; standing instruction).
 * Run with `API_BASE_URL=<...> npx playwright test tests/AXI-2913/AXI-2939-*`.
 */

const FIXTURE = 'opening-templates-paul-header.csv';
const TAXA = [
  'microbiote_igg4_cer_228',
  'microbiote_igg4_mag4_27',
  'microbiote_igg4_mag4_22',
  'microbiote_igg4_mag4_13',
];
const CLUSTER = 'cluster_selon_acr_eular_2019';
const BASE = {
  groupingColumn: 'sexe',
  groups: ['F', 'M'],
  taxa: TAXA,
  minPrevalence: '0.1',
  sampleKey: 'patient_id',
  clinicalMeasures: ['igg4_g_l'],
};
const PLAN_STEP = 'planStep';

let api: Api;
let t: Tenant;
let datasetId: string;
let dataset: AnchoredDataset;

const operationNodes = (plan: any) => (plan.nodes as any[]).filter((n) => n.operation);
const nodesOf = (plan: any, op: string) => operationNodes(plan).filter((n) => n.operation.operationId === op);

async function compiledOk(parameters: Record<string, unknown>) {
  const res = await compileTemplate(api, t, dataset, 'B9', { datasetId, ...parameters });
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
  return res.body;
}

async function refused(parameters: Record<string, unknown>) {
  const res = await compileTemplate(api, t, dataset, 'B9', { datasetId, ...parameters });
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  expect(res.body.ok, JSON.stringify(res.body)).toBe(false);
  expect(res.body).not.toHaveProperty('plan');
  return res.body;
}

test.describe.serial('AXI-2939 B9 microbiome community route @SI-045 @SI-046 @SI-017', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    await requireThrowawayStack('AXI-2939'); // before the first write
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

  test('AXI-2939.0 FR92 — B9 is listed with its five operations and clarification slots', async () => {
    const res = await api.get(OPENING_TEMPLATES_PATH, t.headers);
    expect(res.status).toBe(200);
    const b9 = (res.body as any[]).find((r) => r.templateId === 'B9');
    expect(b9).toBeTruthy();
    expect(b9.operations).toEqual(
      expect.arrayContaining([
        'stats.permanova',
        'stats.permdisp',
        'stats.anosim',
        'stats.alpha_diversity',
        'stats.differential_abundance',
        'join.attach',
        'stats.correlation_matrix',
        'stats.partial_correlation',
      ]),
    );
    expect(b9.clarificationSlots).toEqual(
      expect.arrayContaining(['groupingColumn', 'groups', 'taxa', 'minPrevalence', 'anosim', 'sampleKey', 'clinicalMeasures']),
    );
  });

  test('A18-1 FR92 FR93 — PERMANOVA primary, PERMDISP guardOf it, alpha by group, one DA pair', async () => {
    const result = await compiledOk(BASE);
    expect(operationNodes(result.plan).map((n) => n.operation.operationId)).toEqual([
      'stats.alpha_diversity',
      'join.attach',
      'stats.permanova',
      'stats.permdisp',
      'stats.alpha_diversity',
      'stats.differential_abundance',
      'stats.correlation_matrix',
    ]);
    const [permanova] = nodesOf(result.plan, 'stats.permanova');
    const [permdisp] = nodesOf(result.plan, 'stats.permdisp');
    expect(permanova.operation.roleBindings).toEqual({ featureColumns: TAXA, groupColumn: 'sexe' });
    expect(permdisp.params.guardOf).toBe(permanova.id);
    const [abundance] = nodesOf(result.plan, 'stats.differential_abundance');
    expect(abundance.operation.operationParams).toEqual({ groupFrom: 'F', groupTo: 'M', minPrevalence: 0.1 });
  });

  test('A18-1 FR92 — four groups give one DA node per pair (6)', async () => {
    const result = await compiledOk({ ...BASE, groupingColumn: CLUSTER, groups: ['C1', 'C2', 'C3', 'C4'] });
    expect(nodesOf(result.plan, 'stats.differential_abundance')).toHaveLength(6);
    expect(nodesOf(result.plan, 'stats.permdisp')).toHaveLength(1);
  });

  test('A18-2 FR92 — ANOSIM only when included', async () => {
    const omitted = await compiledOk(BASE);
    expect(nodesOf(omitted.plan, 'stats.anosim')).toHaveLength(0);
    const included = await compiledOk({ ...BASE, anosim: 'include' });
    const [permanova] = nodesOf(included.plan, 'stats.permanova');
    const [anosim] = nodesOf(included.plan, 'stats.anosim');
    expect(anosim.params.sensitivityOf).toBe(permanova.id);
  });

  test('A18-3 FR94 NFR4 — an undeclared prevalence floor is refused by name', async () => {
    const { minPrevalence: _omitted, ...params } = BASE;
    const body = await refused(params);
    expect(body.code).toBe('GUARD_UNMET');
    expect(JSON.stringify(body)).toMatch(/minPrevalence/);
  });

  test('A18-4 FR95 — the per-sample alpha step is joined onto the clinical table in the plan; sampleKey is required', async () => {
    const result = await compiledOk(BASE);
    const step = (result.plan.nodes as any[]).find((n) => n.params?.[PLAN_STEP] === 'alpha_diversity');
    const join = (result.plan.nodes as any[]).find((n) => n.params?.[PLAN_STEP] === 'alpha_diversity_join');
    expect(step.operation.operationParams).toEqual({ outputGrain: 'sample' });
    expect(step.operation.roleBindings.sampleKey).toBe('patient_id');
    expect(join.operation.operationId).toBe('join.attach');
    expect(join.params).toMatchObject({ subjectColumn: 'patient_id', classTableNodeId: step.id, stepTableKey: 'sampleId' });
    const analysis = operationNodes(result.plan).filter((n) => !n.params?.[PLAN_STEP]);
    for (const node of analysis) expect(node.dependsOn).toContain(join.id);
    const { sampleKey: _omitted, ...withoutKey } = BASE;
    expect(JSON.stringify(await refused(withoutKey))).toMatch(/sampleKey/);
    await refused({ ...BASE, sampleKey: TAXA[0] });
  });

  test('A18-4b FR95 — the joined diversity goes to T3 by default, to T4 with a covariate', async () => {
    const t3 = await compiledOk(BASE);
    const [matrix] = nodesOf(t3.plan, 'stats.correlation_matrix');
    expect(matrix.operation.roleBindings).toEqual({ referenceColumns: ['value'], variableColumns: ['igg4_g_l'] });
    expect(nodesOf(t3.plan, 'stats.partial_correlation')).toHaveLength(0);
    const t4 = await compiledOk({ ...BASE, handoffCovariate: 'age' });
    expect(nodesOf(t4.plan, 'stats.partial_correlation').map((n) => n.operation.roleBindings)).toEqual([
      { xColumn: 'value', yColumn: 'igg4_g_l', covariateColumns: ['age'] },
    ]);
    expect(nodesOf(t4.plan, 'stats.correlation_matrix')).toHaveLength(0);
  });

  test('A18-5 FR96 — a declared subject column is PERMANOVA strata', async () => {
    const result = await compiledOk({ ...BASE, pairedBy: 'atteinte_pancreatique' });
    const [permanova] = nodesOf(result.plan, 'stats.permanova');
    expect(permanova.operation.roleBindings.strata).toEqual(['atteinte_pancreatique']);
  });

  test('NFR6 — the same answers compile the same plan', async () => {
    const a = await compiledOk(BASE);
    const b = await compiledOk(BASE);
    expect(JSON.stringify(operationNodes(a.plan))).toBe(JSON.stringify(operationNodes(b.plan)));
  });
});
