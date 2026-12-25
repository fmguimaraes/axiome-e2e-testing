import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { requireThrowawayStack } from './harness/fixture-governance';
import { ingestAndAnchor } from './harness/template-question';
import { generateTrialFixture } from './fixtures/route-fixtures';
import {
  OPENING_TEMPLATES_PATH,
  compileTemplate,
  drainGoverned,
  ingestCsvFixture,
  submitGoverned,
} from '../AXI-2308/harness/opening-templates';

/**
 * AXI-2937 (epic AXI-2913 — A16, FR86–FR89, AC17, AC18, EC13): B10 "Two categorical
 * variables". Fisher for a DECLARED 2×2 table, chi-square for a larger one (FR86), the
 * proportion of the declared positive level per group or overall (FR87), the risk
 * difference and ratio for two groups (FR88), all read against the DECLARED reference group,
 * and a logistic model when covariates are declared (FR89): the grouping column enters it as a
 * categorical exposure against the reference group; two outcome levels fit the BINARY model of
 * the declared positive level, three or more the multinomial model against the declared
 * outcome reference level. Template-only `ShapeSpec`, Guided-only, so this drives the compile
 * endpoint directly with `{ templateId: 'B10', parameters }` (the B6/B7 pattern) — no
 * LLM call, no free-form planner path.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A16.
 *
 * Fixture: `tests/AXI-2308/fixtures/opening-templates-paul-header.csv` — `sexe` (F/M) is
 * the grouping column, `cluster_selon_acr_eular_2019` (C1–C4) the categorical outcome,
 * `age` a numeric covariate.
 *
 * STATUS: AUTHORED, NOT RUN this story (lead instruction: no live E2E against the shared
 * demo). Run with `API_BASE_URL=<...> npx playwright test tests/AXI-2913/AXI-2937-*`.
 */

const FIXTURE = 'opening-templates-paul-header.csv';
const GROUPING = 'sexe';
const OUTCOME = 'cluster_selon_acr_eular_2019';
const OPERATIONS = [
  'stats.fisher_exact',
  'stats.chi_square',
  'describe.proportion_with_ci',
  'stats.proportion_contrast',
  'stats.logistic_regression',
];
const TWO_BY_TWO = {
  groupingColumn: GROUPING,
  referenceGroup: ['F'],
  categoricalOutcome: OUTCOME,
  outcomeLevels: ['C1', 'C2'],
  outcomePositiveLevel: ['C2'],
};

let api: Api;
let t: Tenant;
let datasetId: string;
let dataset: AnchoredDataset;

const operationNodes = (plan: any) => (plan.nodes as any[]).filter((n) => n.operation);
const operationIds = (plan: any) => operationNodes(plan).map((n) => n.operation.operationId);

async function compiledOk(parameters: Record<string, unknown>) {
  const res = await compileTemplate(api, t, dataset, 'B10', { datasetId, ...parameters });
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
  return res.body;
}

async function refused(parameters: Record<string, unknown>) {
  const res = await compileTemplate(api, t, dataset, 'B10', { datasetId, ...parameters });
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  expect(res.body.ok, JSON.stringify(res.body)).toBe(false);
  expect(res.body).not.toHaveProperty('plan');
  return res.body;
}

test.describe.serial('AXI-2937 B10 two categorical variables @SI-045 @SI-046 @SI-067 @SI-068 @SI-069 @SI-070', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    api = await adminApi();
    await requireThrowawayStack('AXI-2937'); // before the first write
    t = await ensureTenant(api);
    datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('AXI-2937.0 FR86 — B10 is served with its operations and clarification slots', async () => {
    const res = await api.get(OPENING_TEMPLATES_PATH, t.headers);
    expect(res.status).toBe(200);
    const b10 = (res.body as any[]).find((r) => r.templateId === 'B10');
    expect(b10).toBeTruthy();
    expect(b10.operations).toEqual(OPERATIONS);
    expect(b10.clarificationSlots).toEqual(
      expect.arrayContaining(['groupingColumn', 'referenceGroup', 'categoricalOutcome', 'outcomePositiveLevel', 'modelCovariates', 'outcomeReferenceLevel']),
    );
    // NFR6: the outcome reference level is asked only for a multinomial adjusted model.
    expect(b10.slotConditions.outcomeReferenceLevel).toEqual([
      { slot: 'modelCovariates', minCount: 1 },
      { slot: 'outcomeLevels', minCount: 3 },
    ]);
    expect(b10.answerSentenceTemplateId).toMatch(/^opening\.b10\./);
  });

  test('AXI-2937.1 AC17, FR86 — a declared 2×2 table compiles Fisher', async () => {
    const result = await compiledOk(TWO_BY_TWO);
    const [fisher] = operationNodes(result.plan);
    expect(fisher.operation.operationId).toBe('stats.fisher_exact');
    expect(fisher.operation.operationParams).toEqual({ rowPositiveLevel: 'M', columnPositiveLevel: 'C2' });
    expect(result.familySize).toBe(1);
  });

  test('AXI-2937.2 AC17, FR86 — a larger declared table compiles chi-square, decided by the declared levels', async () => {
    const result = await compiledOk({ ...TWO_BY_TWO, outcomeLevels: undefined });
    expect(operationIds(result.plan)[0]).toBe('stats.chi_square');
    expect(operationIds(result.plan)).not.toContain('stats.fisher_exact');
  });

  test('AXI-2937.3 FR87 — the proportion runs per group by default and overall on request', async () => {
    const perGroup = await compiledOk(TWO_BY_TWO);
    const overall = await compiledOk({ ...TWO_BY_TWO, proportionScope: 'overall' });
    const proportionOf = (plan: any) =>
      operationNodes(plan).find((n) => n.operation.operationId === 'describe.proportion_with_ci');
    expect(proportionOf(perGroup.plan).operation.roleBindings).toEqual({ outcomeColumn: OUTCOME, groupColumns: [GROUPING] });
    expect(proportionOf(overall.plan).operation.roleBindings).toEqual({ outcomeColumn: OUTCOME });
  });

  test('AXI-2937.4 AC18, FR88 — two groups add the risk difference and ratio; three groups add none', async () => {
    const two = await compiledOk(TWO_BY_TWO);
    const contrast = operationNodes(two.plan).find((n) => n.operation.operationId === 'stats.proportion_contrast');
    expect(contrast.operation.operationParams).toEqual({ group1Level: 'F', group2Level: 'M', outcomePositiveLevel: 'C2' });
    const three = await compiledOk({ groupingColumn: OUTCOME, referenceGroup: ['C1'], categoricalOutcome: GROUPING, outcomePositiveLevel: ['F'] });
    expect(operationIds(three.plan)).toEqual(['stats.chi_square', 'describe.proportion_with_ci']);
  });

  test('AXI-2937.5 AC18, FR89 — declared covariates add the logistic model with the group as a categorical exposure', async () => {
    const logisticOf = (plan: any) =>
      operationNodes(plan).find((n) => n.operation.operationId === 'stats.logistic_regression');
    // Three outcome levels: multinomial against the declared outcome reference level.
    const multinomial = await compiledOk({ ...TWO_BY_TWO, outcomeLevels: undefined, modelCovariates: ['age'], outcomeReferenceLevel: ['C1'] });
    expect(logisticOf(multinomial.plan).operation.roleBindings).toEqual({ outcomeColumn: OUTCOME, exposureColumn: GROUPING, covariates: ['age'] });
    expect(logisticOf(multinomial.plan).operation.operationParams).toEqual({ outcomeKind: 'multinomial', outcomeReferenceLevel: 'C1', exposureReferenceLevel: 'F' });
    // Two labelled outcome levels: the BINARY model of the declared positive level.
    const binary = await compiledOk({ ...TWO_BY_TWO, modelCovariates: ['age'] });
    expect(logisticOf(binary.plan).operation.operationParams).toEqual({ outcomeKind: 'binary', outcomePositiveLevel: 'C2', exposureReferenceLevel: 'F' });
  });

  test('AXI-2937.6 EC13, NFR6 — no positive level, no reference group, or a multinomial model with no reference, is refused by name', async () => {
    const noPositive = await refused({ ...TWO_BY_TWO, outcomePositiveLevel: undefined });
    expect(JSON.stringify(noPositive)).toContain('outcomePositiveLevel');
    const noReferenceGroup = await refused({ ...TWO_BY_TWO, referenceGroup: undefined });
    expect(JSON.stringify(noReferenceGroup)).toContain('referenceGroup');
    const noReference = await refused({ ...TWO_BY_TWO, outcomeLevels: undefined, modelCovariates: ['age'] });
    expect(JSON.stringify(noReference)).toContain('outcomeReferenceLevel');
  });

  // AXI-3194 (first isolated run 2026-12-24): on the Paul header the C1/C2 restriction keeps only
  // `sexe` = F (F is C1/C2, M is C3/C4 by construction), so the adjusted model rightly refused
  // ("exposure 'sexe' has one observed level") — a fixture defect. The run uses the trial table,
  // whose flare outcome is fixed by construction on BOTH arms (6/30 active, 12/30 placebo).
  test('AXI-2937.7 FR86–FR89 — a 2×2 B10 plan with the adjusted model runs through the governed path', async () => {
    test.setTimeout(240_000);
    const trial = await ingestAndAnchor(api, t, 'AXI-2937-b10-trial.csv', generateTrialFixture(293701).csv);
    const res = await compileTemplate(api, t, trial.dataset, 'B10', {
      datasetId: trial.datasetId,
      groupingColumn: 'arm',
      referenceGroup: ['placebo'],
      categoricalOutcome: 'flare_52w',
      outcomeLevels: ['no', 'yes'],
      outcomePositiveLevel: ['yes'],
      modelCovariates: ['age'],
    });
    expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    const result = res.body;
    await serveCarriers(OPERATIONS); // D15: skips the run, never the compile checks above
    const runId = await submitGoverned(api, t, result.plan, trial.datasetId);
    const status = await drainGoverned(api, t, runId);
    for (const node of status.nodes) {
      expect(node.status, JSON.stringify(node)).toMatch(/^(SUCCEEDED|REUSED|AWAITING_APPROVAL)$/);
    }
  });
});
