import { test, expect } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { requireFixtureGovernance, requireThrowawayStack } from './harness/fixture-governance';
import {
  COMPLETE_GUIDANCE,
  deleteFixtureRules,
  send as fixtureSend,
  trackFixtureRule,
  type RuleResponse,
  ReviewWorld,
} from '../AXI-1762/AXI-1765-rule-review-fixtures';
import {
  OPENING_TEMPLATES_PATH,
  compileTemplate,
  drainGoverned,
  ingestCsvFixture,
  submitGoverned,
} from '../AXI-2308/harness/opening-templates';

/**
 * AXI-2940 (epic AXI-2913 — A19, FR97, FR99, FR100, FR101, NFR6): B14 "Change then compare", B15
 * "Trajectory over visits" and B16 "Join then compare" (compile only; its run uses AXI-2941's
 * governed two-table path). Both are wizard-only built-ins with template-only shapes, so this drives
 * the compile endpoint with `{ templateId, parameters }` (the AXI-2935/AXI-2938 pattern) and submits
 * the compiled plan to the governed route.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A19.
 *
 * Fixture: `tests/AXI-2308/fixtures/opening-templates-visits-long.csv` — 18 synthetic subjects x 3
 * visits (W0/W12/W24), `arm` (placebo/drug), `site` (S1-S3), numeric `week`, `crp`. The B14 runs need
 * the dataset's subject key and visit axis MAPPED (patient_id, visit): the delta step pairs rows by the
 * semantic mapping, never by a per-run column.
 *
 * STATUS: AUTHORED, NOT RUN this story (lead ruling: no live E2E against the shared demo).
 * Run with `API_BASE_URL=<isolated stack> npx playwright test tests/AXI-2913/AXI-2940-*`.
 */

const FIXTURE = 'opening-templates-visits-long.csv';
const OPERATIONS = [
  'delta.difference',
  'delta.log2fc',
  'stats.mann_whitney_u',
  'stats.kruskal_wallis',
  'stats.ancova_baseline_adjusted',
  'stats.linear_mixed_model',
  'stats.chi_square',
];

let api: Api;
let t: Tenant;
let datasetId: string;
let dataset: AnchoredDataset;

const operationNodes = (plan: any) => (plan.nodes as any[]).filter((n) => n.operation);
const nodeOf = (plan: any, operationId: string) => {
  const nodes = operationNodes(plan).filter((n) => n.operation.operationId === operationId);
  expect(nodes, operationId).toHaveLength(1);
  return nodes[0];
};

const b14 = (extra: Record<string, unknown> = {}) => ({
  datasetId,
  outcome: 'crp',
  visitColumn: 'visit',
  visits: ['W0', 'W12'],
  groupingColumn: 'arm',
  referenceGroup: ['placebo'],
  ...extra,
});

async function compiledOk(templateId: string, parameters: Record<string, unknown>) {
  const res = await compileTemplate(api, t, dataset, templateId, parameters);
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
  return res.body;
}

async function runsGreen(plan: any) {
  await serveCarriers(OPERATIONS); // D15: skips the run, never the compile checks above
  const runId = await submitGoverned(api, t, plan, datasetId);
  const status = await drainGoverned(api, t, runId);
  const byPlanNode = new Map(status.nodes.map((n: any) => [n.nodeId.slice(n.nodeId.indexOf('__') + 2), n]));
  for (const node of operationNodes(plan)) {
    const ran = byPlanNode.get(node.id);
    expect(ran?.status, `${node.id}: ${JSON.stringify(ran)}`).toMatch(/^(SUCCEEDED|REUSED)$/);
  }
  return status;
}

test.describe.serial('AXI-2940 B14/B15 change-then-compare and trajectory routes @SI-045 @SI-046 @SI-047', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    api = await adminApi();
    await requireThrowawayStack('AXI-2940'); // before the first write
    t = await ensureTenant(api);
    datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('AXI-2940.0 FR97/FR100 — B14 and B15 are offered with their own clarification slots', async () => {
    const res = await api.get(OPENING_TEMPLATES_PATH, t.headers);
    expect(res.status).toBe(200);
    const rows = res.body as any[];
    const byId = new Map(rows.map((r) => [r.templateId, r]));
    expect(byId.get('B14')?.clarificationSlots).toEqual(
      expect.arrayContaining(['outcome', 'visitColumn', 'visits', 'changeMeasure', 'groupingColumn', 'referenceGroup', 'method']),
    );
    expect(byId.get('B15')?.clarificationSlots).toEqual(
      expect.arrayContaining(['outcome', 'timeColumn', 'groupingColumn', 'groupTimeInteraction']),
    );
  });

  test('AXI-2940.1 A19-1 FR97 AC — the per-subject change is compared between two groups, on the change table, and runs green', async () => {
    test.setTimeout(240_000);
    const result = await compiledOk('B14', b14());
    const change = nodeOf(result.plan, 'delta.difference');
    const compare = nodeOf(result.plan, 'stats.mann_whitney_u');
    expect(compare.operation.roleBindings).toMatchObject({ groupColumn: 'arm', valueColumns: ['delta_crp'] });
    // Round 3: the change step is a `template_stage` plan step; the comparison depends on it and
    // governed submission gives it AXI-2943's `referentFromStep` spec sibling.
    expect(change.params.planStep).toBe('template_stage');
    expect(compare.dependsOn).toContain(change.id);
    expect(result.familySize).toBe(1);
    await runsGreen(result.plan);
  });

  test('AXI-2940.2 A19-2 FR97 — the chosen change measure is the change step', async () => {
    const result = await compiledOk('B14', b14({ changeMeasure: 'log2fc' }));
    expect(nodeOf(result.plan, 'delta.log2fc').operation.operationParams).toMatchObject({ levelFrom: 'W0', levelTo: 'W12' });
    expect(result.chartPresets.map((p: any) => p.presetKey)).toEqual(['change_log2fc']);
  });

  test('AXI-2940.3 A19-3 FR97 — three groups compare the change with Kruskal-Wallis', async () => {
    const result = await compiledOk('B14', b14({ groupingColumn: 'site', referenceGroup: ['S1'] }));
    expect(nodeOf(result.plan, 'stats.kruskal_wallis').operation.roleBindings).toMatchObject({ valueColumns: ['delta_crp'] });
  });

  test('AXI-2940.4 A19-4 FR99 — the baseline-adjusted comparison runs ANCOVA under the declared reference group', async () => {
    test.setTimeout(240_000);
    const result = await compiledOk('B14', b14({ method: 'baseline_adjusted' }));
    const fit = nodeOf(result.plan, 'stats.ancova_baseline_adjusted');
    expect(fit.operation.roleBindings).toEqual({ outcome: 'crp_W12', baseline: 'crp_W0', group: 'arm' });
    const contrast = (result.plan.nodes as any[]).find((n) => n.nodeType === 'design_contrast');
    expect(fit.dependsOn).toContain(contrast.id);
    expect(contrast.params.contrast).toMatchObject({ numerator: 'drug', denominator: 'placebo' });
    await runsGreen(result.plan);
  });

  test('AXI-2940.7 A19-4 FR99 NFR6 — the reference is the declared one (drug flips the contrast) and is never defaulted', async () => {
    const flipped = await compiledOk('B14', b14({ method: 'baseline_adjusted', referenceGroup: ['drug'] }));
    const contrast = (flipped.plan.nodes as any[]).find((n) => n.nodeType === 'design_contrast');
    expect(contrast.params.contrast).toMatchObject({ numerator: 'placebo', denominator: 'drug' });
    const { referenceGroup: _omitted, ...withoutReference } = b14({ method: 'baseline_adjusted' });
    const refused = await compileTemplate(api, t, dataset, 'B14', withoutReference);
    expect(refused.body).toMatchObject({ ok: false, code: 'GUARD_UNMET' });
    expect(JSON.stringify(refused.body)).toContain('referenceGroup');
  });

  test('AXI-2940.5 A19-5 FR100 AC — the group-by-time term is in the model exactly when declared', async () => {
    test.setTimeout(240_000);
    const without = await compiledOk('B15', { datasetId, outcome: 'crp', timeColumn: 'week', groupingColumn: 'arm' });
    expect(nodeOf(without.plan, 'stats.linear_mixed_model').operation.operationParams).toEqual({});
    const withTerm = await compiledOk('B15', {
      datasetId,
      outcome: 'crp',
      timeColumn: 'week',
      groupingColumn: 'arm',
      groupTimeInteraction: 'include',
    });
    expect(nodeOf(withTerm.plan, 'stats.linear_mixed_model').operation.operationParams).toEqual({
      groupTimeInteraction: true,
    });
    await runsGreen(withTerm.plan);
  });

  test('AXI-2940.6 EC — a visit selection that is not exactly two visits is refused by name, no plan', async () => {
    const res = await compileTemplate(api, t, dataset, 'B14', b14({ visits: ['W0', 'W12', 'W24'] }));
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(res.body).toMatchObject({ ok: false, code: 'GUARD_UNMET' });
    expect(res.body).not.toHaveProperty('plan');
  });

  test('AXI-2940.8 A19-7 FR101 — B16 joins a second dataset one-to-one, cross-counts and tests the two columns on the joined table', async () => {
    test.setTimeout(240_000);
    const anchorId = await ingestCsvFixture(api, t, 'opening-templates-join-anchor.csv');
    const secondId = await ingestCsvFixture(api, t, 'opening-templates-join-second.csv');
    const anchor = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId: anchorId });
    if (!anchor) throw new Error('join anchor dataset could not be anchored');
    const parameters = {
      datasetId: anchorId,
      groupingColumn: 'arm',
      joinKey: 'patient_id',
      secondDataset: secondId,
      secondJoinKey: 'subject',
      secondColumn: 'smoking_status',
      unmatchedRows: 'drop',
    };
    const res = await compileTemplate(api, t, anchor, 'B16', parameters);
    expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    const plan = res.body.plan;
    const join = nodeOf(plan, 'join.attach');
    expect(join.operation.referentDatasets).toEqual([
      { datasetId: anchorId, key: ['patient_id'] },
      { datasetId: secondId, key: ['subject'] },
    ]);
    expect(join.operation.operationParams).toMatchObject({ join_cardinality: 'one_to_one', unmatched_row_policy: 'drop' });
    const test2 = nodeOf(plan, 'stats.chi_square');
    expect(test2.operation.roleBindings).toEqual({ rowColumn: 'arm', columnColumn: 'smoking_status' });
    expect(join.params.planStep).toBe('template_stage');
    expect(test2.dependsOn).toContain(join.id);
    const crossCount = nodeOf(plan, 'describe.count');
    expect(crossCount.dependsOn).toContain(join.id);
    // FR101 (round 3): the cross-count CITES its connector rule, like a planner citation (P33).
    expect(crossCount.operation.ruleCode).toBe('SUM-CROSS-COUNT-01');
    expect(crossCount.params.ruleCode).toBe('SUM-CROSS-COUNT-01');
    const { unmatchedRows: _omitted, ...undeclared } = parameters;
    const refused = await compileTemplate(api, t, anchor, 'B16', undeclared);
    expect(refused.body.ok).toBe(false);
    expect(JSON.stringify(refused.body)).toContain('unmatchedRows');
  });
});

/**
 * AXI-2940 round 3 (FR98, A19-6): B14 classifies the per-subject change by a published Feature rule,
 * cited by code (`changeClassifyRule` + `changeUnit`, API parameters — the wizard does not ask them
 * yet). The rule is a throwaway published SYSTEM `FEATURE_RULE` (the AXI-2943 E2E precedent), bound in
 * the project to the CHANGE column `delta_crp`. The classify rules are gathered SERVER-SIDE.
 * AUTHORED, NOT RUN. Open question for the first run: whether the binding route accepts a derived
 * column (`delta_crp` exists only in the change table); if it refuses, bind through the change
 * table's snapshot instead.
 */
const CHANGE_UNIT = 'mg/L';
let world: ReviewWorld;
let changeRule: RuleResponse;

function changeCutoff(outputName: string): Record<string, unknown> {
  return {
    outputScope: 'row',
    outputName,
    // AXI-3194: FR3 (AXI-2009) — a binding target is only valid in its full context (assay, matrix, population).
    bindingTarget: { entity: 'CRP', measure: 'change between visits', unit: CHANGE_UNIT, context: { assay: 'immunoturbidimetry', matrix: 'serum', population: 'adults' } },
    output: {
      shape: 'categorical',
      cutoff: {
        kind: 'numeric',
        groups: [
          { id: 'responder', max: 0, max_inclusive: true },
          { id: 'non_responder', min: 0, min_inclusive: false },
        ],
      },
    },
  };
}

const WIZARD_RUNS = '/api/v1/guided-analysis/wizard-runs';
const slot = (name: string, value: unknown) => ({ slot: name, value, provenance: 'decided', answeredAt: new Date().toISOString() });
let launched: any;

function b14WizardLaunch(templateId: string, planSteps: unknown[]) {
  return api.post(WIZARD_RUNS, {
    projectId: t.projectId,
    dataset,
    question: 'Did CRP change differently between the arms from W0 to W12?',
    intent: 'compare_groups',
    intentSource: 'chosen',
    templateId,
    slots: [slot('outcome', 'crp'), slot('visitColumn', 'visit'), slot('visits', ['W0', 'W12']), slot('groupingColumn', 'arm'), slot('referenceGroup', ['placebo'])],
    ...(planSteps.length > 0 ? { planSteps } : {}),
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

async function savedWorkflowBody(templateId: string): Promise<any> {
  const list = await api.get('/api/v1/analysis-templates', t.headers);
  const saved = ((list.body.data ?? list.body) as any[]).find((x) => x.templateId === templateId);
  expect(saved, `catalog lists ${templateId}`).toBeTruthy();
  const detail = await api.get(`/api/v1/analysis-templates/${saved.id}`, t.headers);
  return detail.body.versions[0].workflow;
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

async function publishedChangeRule(): Promise<RuleResponse> {
  await requireFixtureGovernance('publish the AXI-2940 change-classification fixture rule');
  const outputName = 'crp_change_response';
  const created = await fixtureSend(world.admin, 'post', '/api/v1/rules', {
    code: `AXI-2940-CHG-${Date.now()}`.slice(0, 60),
    title: 'AXI-2940 change classification fixture',
    category: 'phenotype_detection',
    protocolType: 'FEATURE_RULE',
    signals: ['marker:crp'],
    scope: 'system',
    featureDeclaration: changeCutoff(outputName),
  });
  trackFixtureRule(created.id);
  await fixtureSend(world.admin, 'patch', `/api/v1/rules/${created.id}`, {
    outputFields: [
      { key: `${outputName}_category`, type: 'string', description: 'Category label assigned by the cutoff' },
      { key: `${outputName}_status`, type: 'string', description: 'applied | not_applicable | unit_mismatch | missing' },
    ],
    guidance: COMPLETE_GUIDANCE,
  });
  await fixtureSend(world.admin, 'post', `/api/v1/rules/${created.id}/submit-for-review`);
  const before = (await fixtureSend(world.admin, 'get', `/api/v1/rules/${created.id}`)) as RuleResponse;
  const res = await world.admin.post(apiUrl(`/api/v1/rules/${created.id}/approve`), {
    data: { note: 'AXI-2940 e2e fixture', expectedContentHash: before.review?.contentHash },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await fixtureSend(world.admin, 'get', `/api/v1/rules/${created.id}`)) as RuleResponse;
}

test.describe.serial('AXI-2940 FR98 B14 classifies the change by a cited Feature rule @SI-045 @SI-047', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000);
    await requireFixtureGovernance('create the review identities'); // before the first write
    world = await ReviewWorld.create();
    await world.grant(world.adminUserId, await world.role('AXI-2940 publisher', ['rule:read', 'rule:publish']));
    api = await adminApi();
    t = await ensureTenant(api);
    datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
    changeRule = await publishedChangeRule();
    const bound = await api.post(
      `/api/v1/workspaces/${t.workspaceId}/projects/${t.projectId}/feature-rule-bindings`,
      { ruleId: changeRule.id, variable: 'delta_crp', rationale: 'AXI-2940 e2e: delta_crp is the per-subject CRP change.' },
      t.headers,
    );
    expect(bound.status, JSON.stringify(bound.body)).toBe(201);
  });

  test.afterAll(async () => {
    if (world) await deleteFixtureRules(world.admin); // undefined when the D15 gate skipped the hook
    await api?.ctx.dispose();
  });

  test('AXI-2940.9 A19-6 FR98 — the classify step runs on the change table, cites the rule, and the proportions read the classified table', async () => {
    const result = await compiledOk('B14', b14({ changeClassifyRule: changeRule.code, changeUnit: CHANGE_UNIT }));
    const change = nodeOf(result.plan, 'delta.difference');
    const classify = (result.plan.nodes as any[]).find((n) => n.params?.planStep === 'classify');
    expect(classify?.dependsOn).toEqual([change.id]);
    expect(classify?.params).toMatchObject({ featureRuleCode: changeRule.code, boundColumn: 'delta_crp', unit: CHANGE_UNIT });
    expect(nodeOf(result.plan, 'stats.mann_whitney_u').dependsOn).toEqual([classify.id]);
    const proportions = operationNodes(result.plan).filter((n) => n.operation.operationId === 'describe.proportion_with_ci');
    expect(proportions.map((n) => n.operation.operationParams.positiveLevel)).toEqual(['responder', 'non_responder']);
    for (const node of proportions) expect(node.dependsOn).toContain(classify.id);
  });

  test('AXI-2940.10 A19-6 FR98 EC — a rule without its unit is refused by name, no plan', async () => {
    const res = await compileTemplate(api, t, dataset, 'B14', b14({ changeClassifyRule: changeRule.code }));
    expect(res.body).toMatchObject({ ok: false });
    expect(JSON.stringify(res.body)).toContain('changeUnit');
    expect(res.body).not.toHaveProperty('plan');
  });

  // Round 4 — FR98 in the guided path (AXI-2943's step picker) and a B14 analysis saved as a workflow.
  const placedStep = () => ({ kind: 'classify', ruleCode: changeRule.code, column: 'delta_crp', unit: CHANGE_UNIT, after: 'change' });

  test('AXI-2940.11 A19-9 FR98 EC28 — plan-step offers list the published rule and advertise B14\'s change stage; nothing is picked', async () => {
    const res = await api.post(`${OPENING_TEMPLATES_PATH}/plan-step-offers`, { projectId: t.projectId, dataset, question: '' }, t.headers);
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect((res.body.classify as any[]).find((o) => o.ruleCode === changeRule.code)).toMatchObject({ boundColumn: 'delta_crp', targetUnit: CHANGE_UNIT });
    expect(res.body.stages.B14).toEqual([{ name: 'change', label: "each subject's change", kinds: ['classify'] }]);
    expect(JSON.stringify(res.body.readings)).not.toContain(changeRule.code);
  });

  test('AXI-2940.12 A19-9 FR98 — the step chosen in the picker, placed after the change, compiles the same classification as the parameter', async () => {
    const viaPicker = await api.post(`${OPENING_TEMPLATES_PATH}/compile`, { projectId: t.projectId, dataset, templateId: 'B14', parameters: b14(), planSteps: [placedStep()] }, t.headers);
    expect(viaPicker.body.ok, JSON.stringify(viaPicker.body)).toBe(true);
    const viaParameter = await compiledOk('B14', b14({ changeClassifyRule: changeRule.code, changeUnit: CHANGE_UNIT }));
    expect(viaPicker.body.plan.nodes).toEqual(viaParameter.plan.nodes);
  });

  test('AXI-2940.13 A19-9 FR98 — the wizard Run carries the placed step; the classified change runs green', async () => {
    test.setTimeout(300_000);
    const res = await b14WizardLaunch('B14', [placedStep()]);
    expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    launched = res.body;
    const plan = await planOf(launched.planId);
    const classify = (plan.nodes as any[]).find((n) => n.params?.planStep === 'classify');
    expect(classify?.dependsOn).toEqual([nodeOf(plan, 'delta.difference').id]);
    await drainGoverned(api, t, launched.runId);
  });

  test('AXI-2940.14 A19-10 — the B14 analysis saves as a workflow (stage + classify recorded from lineage) and replays the stage byte-identically', async () => {
    test.setTimeout(300_000);
    test.skip(!launched, 'AXI-2940.13 did not launch');
    const evidenceId = await firstEvidenceId(launched.viewAnalysisId);
    const saved = await api.post('/api/v1/workflows', { source: { kind: 'evidence', id: evidenceId } }, t.headers);
    expect(saved.body.ok, JSON.stringify(saved.body)).toBe(true);
    const body = await savedWorkflowBody(saved.body.templateId);
    expect(body.planSteps.map((s: any) => s.kind)).toEqual(['stage', 'classify']);
    expect(body.planSteps[0]).toMatchObject({ stage: 'change', facts: { measure: 'crp', levelColumn: 'visit', levelFrom: 'W0', levelTo: 'W12', changeMeasure: 'difference' } });
    const stageOf = (plan: any) => (plan.nodes as any[]).find((n) => n.params?.planStep === 'template_stage');
    const original = stageOf(await planOf(launched.planId));
    const replay = await api.post(WIZARD_RUNS, { projectId: t.projectId, dataset, question: 'replay', intent: 'compare_groups', intentSource: 'chosen', templateId: saved.body.templateId, slots: [] }, t.headers);
    expect(replay.body.ok, JSON.stringify(replay.body)).toBe(true);
    const replayed = stageOf(await planOf(replay.body.planId));
    expect(JSON.stringify(replayed.operation)).toBe(JSON.stringify(original.operation));
    expect(JSON.stringify(replayed.params)).toBe(JSON.stringify(original.params));
  });

  // AXI-2940.15 (the ANCOVA refused at save) is retired: FR139 removed that refusal. The step now saves
  // and replays; see AXI-3197-b14-ancova-workflow-replay.spec.ts.
});

