import { test, expect } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { requireFixtureGovernance } from './harness/fixture-governance';
import {
  COMPLETE_GUIDANCE,
  deleteFixtureRules,
  send as fixtureSend,
  trackFixtureRule,
  type RuleResponse,
  ReviewWorld,
} from '../AXI-1762/AXI-1765-rule-review-fixtures';
import { OPENING_TEMPLATES_PATH, drainGoverned, ingestCsvFixture, submitGoverned } from '../AXI-2308/harness/opening-templates';
import { isInterpretationNode } from './harness/template-question';

/**
 * AXI-2943 (epic AXI-2913 — A22, FR110, FR112, EC28, AC17): the parts of the step story that need a
 * BOUND classify rule or a launch surface.
 *
 *  - classify rules are gathered SERVER-SIDE by code (system + the workspace owner's organization),
 *    never taken from the request body;
 *  - `plan-step-offers` lists both of two cutoffs bound to one column and picks neither (EC28) and
 *    reads the question for derive / classify / cluster wording (FR112);
 *  - a template whose route declares no step of a kind refuses it by name (`template_does_not_take_step`);
 *  - the wizard launch carries `planSteps`; a workflow saved from that analysis records them and
 *    a replay reproduces the same step node byte-identically (AXI-2590: one mechanism).
 *
 * Fixture rules are throwaway published SYSTEM `FEATURE_RULE`s with a categorical declaration — the
 * AXI-2012 E2E precedent — created and approved by the review-world admin on the TEST stack only.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A22 (A22-4, A22-5,
 * A22-9..A22-13). Fixture: `tests/AXI-2308/fixtures/opening-templates-paul-header.csv`.
 *
 * STATUS: AUTHORED, NOT RUN (standing instruction for this wave: no live E2E on the shared demo).
 * Run against an isolated stack: `API_BASE_URL=<...> npx playwright test tests/AXI-2913/AXI-2943-*`.
 */

const FIXTURE = 'opening-templates-paul-header.csv';
const OPERATIONS = ['derive.row_expression', 'stats.mann_whitney_u'];
const WIZARD_RUNS = '/api/v1/guided-analysis/wizard-runs';
const BOUND_COLUMN = 'igg4_g_l';
const UNIT = 'g/L';
// AXI-3194: FR3 (AXI-2009) — the context needs assay, matrix and population (the first isolated run refused it).
const TARGET = { entity: 'IgG4', measure: 'concentration', unit: UNIT, context: { assay: 'nephelometry', matrix: 'serum', population: 'adults' } };

const RATIO_STEP = {
  kind: 'derive',
  operator: 'ratio',
  outputColumn: 'cer_228_per_igg4',
  columnA: 'microbiote_igg4_cer_228',
  columnB: BOUND_COLUMN,
};

function unique(label: string): string {
  return `${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
}

function categorical(outputName: string, cutPoint: number): Record<string, unknown> {
  return {
    outputScope: 'row',
    outputName,
    bindingTarget: TARGET,
    output: {
      shape: 'categorical',
      cutoff: {
        kind: 'numeric',
        groups: [
          { id: 'high', min: cutPoint, min_inclusive: false },
          { id: 'normal', max: cutPoint, max_inclusive: true },
        ],
      },
    },
  };
}

const outputFields = (outputName: string) => [
  { key: `${outputName}_category`, type: 'string', description: 'Category label assigned by the cutoff' },
  { key: `${outputName}_status`, type: 'string', description: 'applied | not_applicable | unit_mismatch | missing' },
];

const slot = (name: string, value: unknown) => ({ slot: name, value, provenance: 'decided', answeredAt: new Date().toISOString() });

let world: ReviewWorld;
let api: Api;
let t: Tenant;
let datasetId: string;
let dataset: AnchoredDataset;
let lowCut: RuleResponse;
let highCut: RuleResponse;
let launched: { runId: string; viewAnalysisId: string; planId: string };

async function approve(id: string): Promise<RuleResponse> {
  const before = (await fixtureSend(world.admin, 'get', `/api/v1/rules/${id}`)) as RuleResponse;
  const res = await world.admin.post(apiUrl(`/api/v1/rules/${id}/approve`), {
    data: { note: 'AXI-2943 e2e fixture', expectedContentHash: before.review?.contentHash },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await fixtureSend(world.admin, 'get', `/api/v1/rules/${id}`)) as RuleResponse;
}

async function publishedCutoff(label: string, cutPoint: number): Promise<RuleResponse> {
  await requireFixtureGovernance(`publish the AXI-2943 cutoff fixture rule ${label}`);
  const outputName = `igg4_${label}`;
  const created = await fixtureSend(world.admin, 'post', '/api/v1/rules', {
    code: unique(`AXI-2943-${label}`).toUpperCase().slice(0, 60),
    title: `AXI-2943 classify fixture ${label}`,
    category: 'phenotype_detection',
    protocolType: 'FEATURE_RULE',
    signals: ['marker:igg4'],
    scope: 'system',
    featureDeclaration: categorical(outputName, cutPoint),
  });
  trackFixtureRule(created.id);
  const checked = await fixtureSend(world.admin, 'patch', `/api/v1/rules/${created.id}`, {
    outputFields: outputFields(outputName),
    guidance: COMPLETE_GUIDANCE,
  });
  expect(checked.status, 'fixture rule must pass the FR9 gate').toBe('checked');
  await fixtureSend(world.admin, 'post', `/api/v1/rules/${created.id}/submit-for-review`);
  return approve(created.id);
}

async function bind(ruleId: string): Promise<void> {
  const res = await api.post(
    `/api/v1/workspaces/${t.workspaceId}/projects/${t.projectId}/feature-rule-bindings`,
    { ruleId, variable: BOUND_COLUMN, rationale: `AXI-2943 e2e: ${BOUND_COLUMN} carries the IgG4 concentration.` },
    t.headers,
  );
  expect(res.status, JSON.stringify(res.body)).toBe(201);
}

const classifyStep = (rule: RuleResponse) => ({ kind: 'classify', ruleCode: rule.code, column: BOUND_COLUMN, unit: UNIT });
const categoryOf = (rule: RuleResponse) => `${(rule as any).featureDeclaration.outputName}_category`;

function compile(templateId: string, parameters: Record<string, unknown>, planSteps: unknown[]) {
  return api.post(`${OPENING_TEMPLATES_PATH}/compile`, { projectId: t.projectId, dataset, templateId, parameters, planSteps }, t.headers);
}

function offers(question?: string) {
  return api.post(`${OPENING_TEMPLATES_PATH}/plan-step-offers`, { projectId: t.projectId, dataset, question }, t.headers);
}

function wizardLaunch(templateId: string, planSteps?: unknown[]) {
  return api.post(WIZARD_RUNS, {
    projectId: t.projectId,
    dataset,
    question: 'Does the CER 228 to IgG4 ratio differ by sexe?',
    intent: 'compare_groups',
    intentSource: 'chosen',
    templateId,
    slots: [slot('outcome', RATIO_STEP.outputColumn), slot('groupingColumn', 'sexe'), slot('groups', ['F', 'M'])],
    ...(planSteps ? { planSteps } : {}),
  }, t.headers);
}

const stepNode = (plan: any) => (plan.nodes as any[]).find((n) => n.params?.planStep !== undefined);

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

test.describe.serial('AXI-2943 classify gathered server-side, route refusal, wizard + replay @SI-045 @SI-046 @SI-067', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000);
    await requireFixtureGovernance('create the review identities'); // before the first write
    world = await ReviewWorld.create();
    await world.grant(world.adminUserId, await world.role('AXI-2943 publisher', ['rule:read', 'rule:publish']));
    api = await adminApi();
    await serveCarriers(OPERATIONS); // the D15 gate runs before the first write
    t = await ensureTenant(api);
    datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
    lowCut = await publishedCutoff('low', 1.35);
    highCut = await publishedCutoff('high', 1.4);
    await bind(lowCut.id);
    await bind(highCut.id);
  });

  test.afterAll(async () => {
    if (world) await deleteFixtureRules(world.admin); // undefined when the D15 gate skipped the hook
    await api?.ctx.dispose();
  });

  test('AXI-2943.7 AC2, FR110 — classify by a bound rule (gathered server-side) groups a T1 comparison end to end', async () => {
    test.setTimeout(240_000);
    const res = await compile(
      'T1',
      { datasetId, outcome: 'microbiote_igg4_cer_228', groupingColumn: categoryOf(lowCut), groups: ['high', 'normal'] },
      [classifyStep(lowCut)],
    );
    expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    const node = stepNode(res.body.plan);
    expect(node.params.featureRuleCode).toBe(lowCut.code);
    expect(node.params.boundColumn).toBe(BOUND_COLUMN);
    const runId = await submitGoverned(api, t, res.body.plan, datasetId);
    const status = await drainGoverned(api, t, runId);
    // AXI-3194: the interpretation (sign-off) node ends AWAITING_APPROVAL on every guided run.
    for (const n of status.nodes.filter((x: any) => !isInterpretationNode(x.nodeId))) expect(n.status, JSON.stringify(n)).toMatch(/^(SUCCEEDED|REUSED)$/);
  });

  test('AXI-2943.8 FR110 — a classify rule named only in the request body is never trusted: an unknown code is refused', async () => {
    const res = await compile(
      'T1',
      { datasetId, outcome: 'microbiote_igg4_cer_228', groupingColumn: 'x_category', groups: ['high', 'normal'] },
      [{ kind: 'classify', ruleCode: 'AXI-2943-NOT-A-RULE', column: BOUND_COLUMN, unit: UNIT }],
    );
    expect(res.body.ok, JSON.stringify(res.body)).toBe(false);
    expect(JSON.stringify(res.body)).toContain('classify_rule_not_resolved');
  });

  test('AXI-2943.9 EC28 — two cutoffs bound to one column are both offered and neither is picked', async () => {
    const res = await offers();
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    const codes = (res.body.classify as any[]).filter((o) => o.boundColumn === BOUND_COLUMN).map((o) => o.ruleCode);
    expect(codes).toEqual(expect.arrayContaining([lowCut.code, highCut.code]));
    expect(JSON.stringify(res.body.readings)).not.toContain('classify');
  });

  test('AXI-2943.10 FR112 — the question is read for derive / classify / cluster wording; readings are proposals, never chosen steps', async () => {
    const res = await offers('Is the ratio of microbiote_igg4_cer_228 divided by igg4_g_l higher in one cluster of patients?');
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    const kinds = (res.body.readings as any[]).map((r) => r.kind);
    expect(kinds).toEqual(expect.arrayContaining(['derive', 'latent_class']));
    expect(res.body.routes.T1).toEqual(expect.arrayContaining(['derive', 'classify', 'latent_class']));
    expect(res.body.routes.T3).toEqual(['derive']);
  });

  test('AXI-2943.11 FR112 — a template whose route declares no classify step refuses one by name', async () => {
    const res = await compile('T3', { datasetId, y: ['microbiote_igg4_cer_228'] }, [classifyStep(lowCut)]);
    expect(res.body.ok, JSON.stringify(res.body)).toBe(false);
    expect(JSON.stringify(res.body)).toContain('template_does_not_take_step');
  });

  test('AXI-2943.12 AC17, FR109 — the wizard launch carries the chosen derive step into the plan it runs', async () => {
    const res = await wizardLaunch('T1', [RATIO_STEP]);
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    launched = res.body;
    const node = stepNode(await planOf(launched.planId));
    expect(node.operation.operationId).toBe('derive.row_expression');
    expect(node.params.planStep).toMatchObject({ kind: 'derive', outputColumn: RATIO_STEP.outputColumn });
  });

  test('AXI-2943.13 AC17 — a workflow saved from that analysis records the step and its replay reproduces it byte-identically', async () => {
    test.setTimeout(240_000);
    const evidenceId = await firstEvidenceId(launched.viewAnalysisId);
    const saved = await api.post('/api/v1/workflows', { source: { kind: 'evidence', id: evidenceId } }, t.headers);
    expect(saved.status, JSON.stringify(saved.body)).toBeLessThan(300);
    expect(saved.body.ok, JSON.stringify(saved.body)).toBe(true);
    expect((await savedWorkflowBody(saved.body.templateId)).planSteps).toEqual([expect.objectContaining({ kind: 'derive', outputColumn: RATIO_STEP.outputColumn })]);
    const original = stepNode(await planOf(launched.planId));
    const replay = await wizardLaunch(saved.body.templateId);
    expect(replay.body.ok, JSON.stringify(replay.body)).toBe(true);
    const replayed = stepNode(await planOf(replay.body.planId));
    expect(JSON.stringify(replayed.operation)).toBe(JSON.stringify(original.operation));
    expect(JSON.stringify(replayed.params)).toBe(JSON.stringify(original.params));
  });

  test('AXI-2943.14 AC17 — a replay cannot add steps to a recorded workflow', async () => {
    const list = await api.get('/api/v1/analysis-templates', t.headers);
    const savedKey = ((list.body.data ?? list.body) as any[]).map((x) => x.templateId).filter((k: string) => /^T\d+$/.test(k) && Number(k.slice(1)) > 5).pop();
    test.skip(!savedKey, 'no saved workflow in this workspace (AXI-2943.13 did not run)');
    const res = await wizardLaunch(savedKey, [RATIO_STEP]);
    expect(res.body.ok, JSON.stringify(res.body)).toBe(false);
    expect(JSON.stringify(res.body)).toContain('replays the plan steps it recorded');
  });
});
