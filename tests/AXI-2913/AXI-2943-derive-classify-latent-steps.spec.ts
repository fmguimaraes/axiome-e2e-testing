import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { requireThrowawayStack } from './harness/fixture-governance';
import {
  OPENING_TEMPLATES_PATH,
  drainGoverned,
  ingestCsvFixture,
  submitGoverned,
} from '../AXI-2308/harness/opening-templates';
import { isInterpretationNode } from './harness/template-question';

/**
 * AXI-2943 (epic AXI-2913 — A22, FR109–FR112, EC24, EC28): derive, classify and latent-class PLAN
 * STEPS compiled ahead of an opening template. Driven through the compile/match endpoints with
 * `planSteps` (no LLM, no free-form planner path).
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A22.
 * Fixture: `tests/AXI-2308/fixtures/opening-templates-paul-header.csv` (24 rows; `sexe` F/M).
 *
 * STATUS: AUTHORED, NOT RUN (standing instruction for this wave: no live E2E on the shared demo).
 * Run against an isolated stack: `API_BASE_URL=<...> npx playwright test tests/AXI-2913/AXI-2943-*`.
 */

const FIXTURE = 'opening-templates-paul-header.csv';
const OPERATIONS = ['derive.row_expression', 'stratify.latent_class', 'join.attach', 'stats.mann_whitney_u'];

const RATIO_STEP = {
  kind: 'derive',
  operator: 'ratio',
  outputColumn: 'cer_228_per_igg4',
  columnA: 'microbiote_igg4_cer_228',
  columnB: 'igg4_g_l',
};

let api: Api;
let t: Tenant;
let datasetId: string;
let dataset: AnchoredDataset;

const operationIds = (plan: any): string[] =>
  (plan.nodes as any[]).filter((n) => n.operation).map((n) => n.operation.operationId);

function compileWithSteps(templateId: string, parameters: Record<string, unknown>, planSteps: unknown[]) {
  return api.post(
    `${OPENING_TEMPLATES_PATH}/compile`,
    { projectId: t.projectId, dataset, templateId, parameters, planSteps },
    t.headers,
  );
}

function matchWithSteps(table: unknown, planSteps: unknown[]) {
  return api.post(`${OPENING_TEMPLATES_PATH}/match`, { projectId: t.projectId, dataset: table, planSteps }, t.headers);
}

test.describe.serial('AXI-2943 derive / classify / latent-class plan steps @SI-045 @SI-046 @SI-067', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000);
    api = await adminApi();
    await requireThrowawayStack('AXI-2943'); // before the first write
    t = await ensureTenant(api);
    datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('AXI-2943.1 AC1, FR109 — T1 compares a derived ratio: the derive node runs first and every node succeeds', async () => {
    test.setTimeout(240_000);
    const res = await compileWithSteps(
      'T1',
      { datasetId, outcome: RATIO_STEP.outputColumn, groupingColumn: 'sexe', groups: ['F', 'M'] },
      [RATIO_STEP],
    );
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    expect(operationIds(res.body.plan)).toEqual(['derive.row_expression', 'stats.mann_whitney_u']);
    const test1 = (res.body.plan.nodes as any[]).find((n) => n.operation?.operationId === 'stats.mann_whitney_u');
    expect(JSON.stringify(test1.operation.roleBindings)).toContain(RATIO_STEP.outputColumn);
    await serveCarriers(OPERATIONS); // D15: skips the run, never the compile checks above
    const runId = await submitGoverned(api, t, res.body.plan, datasetId);
    const status = await drainGoverned(api, t, runId);
    // AXI-3194: the interpretation (sign-off) node ends AWAITING_APPROVAL on every guided run.
    for (const node of status.nodes.filter((n) => !isInterpretationNode(n.nodeId))) expect(node.status, JSON.stringify(node)).toMatch(/^(SUCCEEDED|REUSED)$/);
  });

  test('AXI-2943.2 FR109 — without the step, the same T1 is refused: the derived column does not exist', async () => {
    const res = await compileWithSteps(
      'T1',
      { datasetId, outcome: RATIO_STEP.outputColumn, groupingColumn: 'sexe', groups: ['F', 'M'] },
      [],
    );
    expect(res.body.ok, JSON.stringify(res.body)).toBe(false);
  });

  test('AXI-2943.3 FR110 — a classify step is refused by name when no bound rule is resolved for it', async () => {
    const res = await compileWithSteps(
      'T1',
      { datasetId, outcome: 'age', groupingColumn: 'igg4_band_category', groups: ['high', 'normal'] },
      [{ kind: 'classify', ruleCode: 'IMM-FEA-NOT-BOUND', column: 'igg4_g_l', unit: 'g/L' }],
    );
    expect(res.body.ok, JSON.stringify(res.body)).toBe(false);
    expect(JSON.stringify(res.body)).toContain('classify_rule_not_resolved');
  });

  test('AXI-2943.4 FR111 — a latent class step compiles the fit then the join; T1 groups by classAssignment', async () => {
    const lca = {
      kind: 'latent_class',
      subjectColumn: 'patient_id',
      indicatorColumns: ['sexe', 'cluster_selon_acr_eular_2019', 'atteinte_pancreatique'],
      candidateClasses: [2],
      selectionCriterion: 'BIC',
    };
    const res = await compileWithSteps(
      'T1',
      { datasetId, outcome: 'igg4_g_l', groupingColumn: 'classAssignment', groups: ['class_1', 'class_2'] },
      [lca],
    );
    expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    expect(operationIds(res.body.plan)).toEqual(['stratify.latent_class', 'join.attach', 'stats.mann_whitney_u']);
  });

  test('AXI-2943.5 EC24, FR112 — a template whose required roles the table cannot fill is not offered', async () => {
    const empty = { ...(dataset as any), columns: [] };
    const res = await matchWithSteps(empty, []);
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    for (const m of res.body as any[]) expect(m.eligible, m.templateId).toBe(false);
  });

  test('AXI-2943.6 FR112 — a derive step makes its column a candidate the matcher offers', async () => {
    const res = await matchWithSteps(dataset, [RATIO_STEP]);
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(JSON.stringify(res.body)).toContain(RATIO_STEP.outputColumn);
  });
});
