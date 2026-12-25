import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { compileTemplate, ingestCsvFixture } from '../AXI-2308/harness/opening-templates';
import { adminApi as ruleRunApi, type Api as RuleRunApi } from '../AXI-1435/harness/api';
import {
  ensureTenant as ensureRuleRunTenant, ingestFixture, assignProfileAndVerify, ensureAnalysis, pollTerminal,
  type Tenant as RuleRunTenant,
} from '../AXI-1435/harness/seed';
import { serveCarriers } from './harness/carriers';
import { answered, askQuestion, choose, gotoSettled, seedScope, stubWizardRoutes } from '../AXI-2308/harness/new-analysis';
import { launchAndDrain, WIZARD_RUNS, wizardBody } from '../AXI-2308/harness/result-page';
import { adminToken } from '../AXI-1400/harness/api';
import { silenceTours } from '../AXI-1904/harness/tours';
import { join } from 'node:path';
import { requireThrowawayStack } from './harness/fixture-governance';

/**
 * AXI-3199 (epic AXI-2913 — Rule Catalogue Completion, A31, FR143, FR144, NFR4, AC15; decision D18
 * PENDING — the lead recommendation is what is built).
 *
 * TOST is T1's declared `method: 'equivalence_tost'` with two declared margins
 * (`equivalenceLowerMargin`, `equivalenceUpperMargin`), no default. Bootstrap optimism validation
 * and multiple imputation are conditional offerings: a governed plan carries them only after a
 * same-model fit of the plan, with the resample / imputation count declared, else the submission is
 * refused 422 `FIT_FOLLOW_ON_NOT_OFFERED` before anything is written.
 *
 * A31.7 drives the wizard's Ready step: the method, its two margins (empty, no default) and Run.
 * A31.8-A31.10 launch through the wizard's own request: an equivalence result's words, then B10's
 * accepted bootstrap validation and multiple imputation on a 0/1 model, and a text-coded group
 * for which neither is offered.
 * A31.5/A31.6 run bootstrap validation through the rule-run API on two small fixtures: a
 * separated outcome (refused by name, FR144) and a nearly separating one (the run summary
 * carries the separated resample count, non-zero, and reports the non-converged one).
 *
 * Scenarios: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A31 (A31-1 to A31-10).
 *
 * STATUS: AUTHORED, NOT RUN. No isolated stack serving this branch was available.
 *
 * Run: `API_BASE_URL=<gateway serving the branch> npx playwright test tests/AXI-2913/AXI-3199-*`.
 * Never against the shared demo gateway (:3000): it creates a tenant, a dataset and analyses.
 */

const FIXTURE = 'opening-templates-paul-header.csv';
const GROUPING = 'sexe';
const OUTCOME = 'igg4_g_l';
const TOST = 'stats.equivalence_tost';
const MWU = 'stats.mann_whitney_u';

let api: Api;
let t: Tenant;
let dataset: AnchoredDataset;

const operationsOf = (plan: any) => plan.nodes.filter((n: any) => n.operation).map((n: any) => n.operation.operationId);
const t1 = (extra: Record<string, unknown> = {}) => ({
  datasetId: dataset.datasetId,
  groupingColumn: GROUPING,
  groups: ['F', 'M'],
  outcome: OUTCOME,
  ...extra,
});

test.describe.serial('AXI-3199 guided routes for TOST, multiple imputation and bootstrap validation @SI-045 @SI-017 @SI-002', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000);
    await requireThrowawayStack('AXI-3199'); // FR130: never write to a shared stack
    api = await adminApi();
    t = await ensureTenant(api);
    const datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('FR143 — A31.1 T1 with method equivalence_tost and both margins compiles a stats.equivalence_tost step carrying the margins @SI-045', async () => {
    const compiled = await compileTemplate(api, t, dataset, 'T1', t1({
      method: 'equivalence_tost',
      equivalenceLowerMargin: -0.5,
      equivalenceUpperMargin: 0.5,
    }));

    expect(compiled.body.ok, JSON.stringify(compiled.body)).toBe(true);
    const ops = operationsOf(compiled.body.plan);
    expect(ops).toContain(TOST);
    expect(ops).not.toContain(MWU);
    const step = compiled.body.plan.nodes.find((n: any) => n.operation?.operationId === TOST);
    expect(step.operation.operationParams).toMatchObject({
      design: 'equivalence',
      lowerMargin: -0.5,
      upperMargin: 0.5,
      groupFrom: 'F',
      groupTo: 'M',
    });
  });

  test('FR143/NFR4 — A31.2 T1 with method equivalence_tost and no margin is refused by name before any plan @SI-045', async () => {
    const refused = await compileTemplate(api, t, dataset, 'T1', t1({ method: 'equivalence_tost', equivalenceLowerMargin: -0.5 }));

    expect(refused.status, JSON.stringify(refused.body)).toBeLessThan(300);
    expect(refused.body).toMatchObject({ ok: false, code: 'GUARD_UNMET' });
    expect(JSON.stringify(refused.body)).toMatch(/equivalenceUpperMargin is required for design 'equivalence' and has no default/);
  });

  test('AC15/NFR6 — A31.3 T1 with no method declared compiles the same plan as before (Mann-Whitney) @SI-045', async () => {
    const absent = await compileTemplate(api, t, dataset, 'T1', t1());
    const explicit = await compileTemplate(api, t, dataset, 'T1', t1({ method: 'mann_whitney_u' }));

    for (const res of [absent, explicit]) expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    expect(absent.body.plan.planId).toBe(explicit.body.plan.planId);
    expect(operationsOf(absent.body.plan)).toContain(MWU);
  });

  test('FR143 — A31.4 a governed plan with bootstrap validation and no logistic fit upstream is refused 422 by name @SI-002', async () => {
    const plan = {
      planId: `PL-AXI-3199-${Date.now()}`,
      revision: 1,
      question: 'Is the responder model optimistic?',
      sendData: false,
      reasoning: {},
      datasetsUsed: [],
      datasetsAvailableNotUsed: [],
      declaredFamily: null,
      nodes: [
        {
          id: 'boot',
          nodeType: 'model_check',
          stepLabel: 'Validate the responder model',
          dependsOn: [],
          params: {},
          operation: {
            operationId: 'stats.bootstrap_optimism_validation',
            operationParams: { repetitions: 200, seed: 1 },
            roleBindings: { outcomeColumn: 'rechutes', covariates: ['age'] },
          },
        },
      ],
    };
    const res = await api.post('/api/v1/governed-execution/submit', {
      projectId: t.projectId,
      plan,
      datasetId: dataset.datasetId,
      workspaceId: t.workspaceId,
    }, t.headers);

    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(JSON.stringify(res.body)).toMatch(/FIT_FOLLOW_ON_NOT_OFFERED|no stats\.logistic_regression fit of this plan is upstream/);
  });
});

const BOOT = 'stats.bootstrap_optimism_validation';
const FIXTURES = join(process.cwd(), 'tests', 'AXI-2913', 'fixtures');

test.describe.serial('AXI-3199 bootstrap validation separation guard (FR144, EC35) @SI-017 @SI-021', () => {
  let rapi: RuleRunApi;
  let rt: RuleRunTenant;

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    await requireThrowawayStack('AXI-3199'); // FR130: never write to a shared stack
    rapi = await ruleRunApi();
    rt = await ensureRuleRunTenant(rapi);
    await serveCarriers([BOOT]);
  });

  test.afterAll(async () => {
    await rapi?.ctx.dispose();
  });

  async function runBootstrap(fixture: string, name: string) {
    const datasetId = await ingestFixture(rapi, rt, fixture, FIXTURES);
    await assignProfileAndVerify(rapi, rt, ['patient_id', 'timepoint']);
    const analysis = await ensureAnalysis(rapi, rt, name, datasetId);
    const submit = await rapi.post('/api/v1/rule-runs', {
      ruleId: rt.ruleIds[BOOT],
      runKind: 'STATISTICAL',
      operationId: BOOT,
      roleBindings: { outcomeColumn: 'outcome', covariates: ['x'] },
      operationParams: { repetitions: 60, seed: 3 },
      projectId: rt.projectId,
      workspaceId: rt.workspaceId,
      datasetId,
      snapshotId: analysis.snapshotId,
      viewAnalysisId: analysis.analysisId,
      scope: 'FILTERED',
    }, rt.headers);
    expect(submit.status, JSON.stringify(submit.body)).toBeLessThan(300);
    return pollTerminal(rapi, rt, submit.body.ruleRunId);
  }

  test('FR144 — A31.5 a separated logistic fit is refused by name, never a validated-looking result', async () => {
    const run: any = await runBootstrap('axi3199-bootstrap-separated.csv', 'AXI-3199 separated');

    expect(run.status).toBe('FAILED');
    expect(JSON.stringify(run)).toMatch(/STATSMODELS_LMM_BOOTSTRAP_SEPARATION|separation: the logistic fit being validated/);
  });

  test('FR144 — A31.6 a nearly separating fit runs; its summary counts the separated resamples and reports the non-converged count', async () => {
    const run: any = await runBootstrap('axi3199-bootstrap-overlap.csv', 'AXI-3199 overlap');

    expect(['SUCCEEDED', 'DEDUPED']).toContain(run.status);
    const detail = (await rapi.get(`/api/v1/rule-runs/${run.dedupedFromRunId ?? run.id}`, rt.headers)).body;
    const summary = detail?.summaryJson ?? {};
    expect(summary.repetitionsSeparated, JSON.stringify(summary)).toBeGreaterThan(0);
    expect(summary.repetitionsNotConverged).toEqual(expect.any(Number));
    expect(summary.repetitionsUsable + summary.repetitionsDegenerate).toBe(60);
  });
});

const B10_FIXTURE = 'axi3199-b10-binary.csv';
const MI = 'stats.multiple_imputation';
const LOGIT = 'stats.logistic_regression';
const UI_QUESTION = 'Does IgG4 differ by sex?';

test.describe.serial('AXI-3199 the equivalence test and the follow-ons, as an investigator meets them (FR143) @SI-066 @SI-045 @SI-048', () => {
  let binary: AnchoredDataset;

  const b10 = (extra: Record<string, unknown> = {}) => ({
    datasetId: binary.datasetId,
    groupingColumn: 'treated',
    referenceGroup: ['0'],
    categoricalOutcome: 'relapse',
    outcomePositiveLevel: ['1'],
    modelCovariates: ['age'],
    ...extra,
  });
  /** B10's wizard body with the numbers a follow-on needs, carried on the covariates answer. */
  const b10Body = (parameters: Record<string, number>) => {
    const { datasetId: _id, ...slots } = b10();
    const body = wizardBody(t, binary, 'B10', 'Does relapse depend on treatment?', 'compare_groups', Object.entries(slots).map(([slot, value]) => ({ slot, value: value as string | string[] })));
    return { ...body, slots: body.slots.map((s) => (s.slot === 'modelCovariates' ? { ...s, parameters } : s)) };
  };
  async function resultsOf(runId: string): Promise<any> {
    const served = await api.get(`/api/v1/projects/${t.projectId}/runs/${runId}/result-page`, t.headers);
    expect(served.status, JSON.stringify(served.body)).toBe(200);
    return served.body;
  }

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    await requireThrowawayStack('AXI-3199'); // FR130: never write to a shared stack
    api = await adminApi();
    t = await ensureTenant(api);
    for (const [fixture, keep] of [[FIXTURE, (d: AnchoredDataset) => (dataset = d)], [B10_FIXTURE, (d: AnchoredDataset) => (binary = d)]] as const) {
      const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId: await ingestCsvFixture(api, t, fixture) });
      if (!anchored) throw new Error(`${fixture} could not be anchored`);
      keep(anchored);
    }
    await serveCarriers([TOST, 'stats.fisher_exact', 'describe.proportion_with_ci', 'stats.proportion_contrast', LOGIT, BOOT, MI]);
    await silenceTours(await adminToken());
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('FR143/NFR4 — A31.7 Ready offers the equivalence test; both margins start empty, a wrong sign is refused in words, and Run sends what was typed @SI-066', async ({ page }) => {
    test.setTimeout(240_000);
    const suggested = await api.post('/api/v1/guided-analysis/intent-prefill/suggest', { projectId: t.projectId, question: UI_QUESTION, datasets: [dataset] }, t.headers);
    expect(suggested.body, JSON.stringify(suggested.body)).toMatchObject({ status: 'answered' });
    const read = answered(UI_QUESTION, 'compare_groups', [['outcome', OUTCOME, 'IgG4'], ['groupingColumn', GROUPING, 'sex']]);
    await seedScope(page, t);
    await stubWizardRoutes(page, { suggestion: { kind: 'answer', body: { ...read, callId: suggested.body.callId } } });
    await gotoSettled(page, `/new-analysis?datasetId=${dataset.datasetId}`);
    await askQuestion(page, UI_QUESTION);
    await choose(page, 'na-choice-compare_groups');
    await choose(page, 'na-choice-T1');
    await choose(page, 'na-read-confirm');
    await expect(page.getByTestId('na-step-ready')).toBeVisible({ timeout: 30_000 });

    await expect(page.getByTestId('na-method-value')).toContainText('Mann-Whitney');
    await choose(page, 'na-change-method');
    await choose(page, 'na-method-equivalence_tost');
    const lower = page.getByTestId('na-number-equivalenceLowerMargin');
    const upper = page.getByTestId('na-number-equivalenceUpperMargin');
    await expect(lower).toHaveValue('');
    await expect(upper).toHaveValue('');
    await expect(page.getByTestId('na-method-numbers')).toContainText(`In the units of ${OUTCOME}`);
    await expect(page.getByTestId('na-run')).toBeDisabled();
    await lower.fill('0.5');
    await expect(page.getByTestId('na-number-problem-equivalenceLowerMargin')).toHaveText('Lower margin must be below 0.');
    await lower.fill('-0.5');
    await upper.fill('0.5');
    await expect(page.getByTestId('na-ready-lineage-method')).toContainText('Equivalence test');

    const launched = page.waitForResponse((r) => r.url().endsWith(WIZARD_RUNS) && r.request().method() === 'POST');
    await choose(page, 'na-run');
    const response = await launched;
    const sent = response.request().postDataJSON().slots.find((s: any) => s.slot === 'method');
    expect(sent).toMatchObject({ value: 'equivalence_tost', parameters: { equivalenceLowerMargin: -0.5, equivalenceUpperMargin: 0.5 } });
    expect((await response.json()).ok).toBe(true);
  });

  test('FR143 — A31.8 an equivalence run asks about equivalence and never answers that the groups differ @SI-045 @SI-048', async () => {
    test.setTimeout(300_000);
    // Margins far narrower than the interval: equivalence cannot be shown.
    const slots = [{ slot: 'groupingColumn', value: GROUPING }, { slot: 'groups', value: ['F', 'M'] }, { slot: 'outcome', value: OUTCOME }];
    const body: any = wizardBody(t, dataset, 'T1', 'Is IgG4 the same in both sexes?', 'compare_groups', slots);
    body.slots.push({ slot: 'method', value: 'equivalence_tost', provenance: 'decided', answeredAt: new Date().toISOString(), parameters: { equivalenceLowerMargin: -0.0001, equivalenceUpperMargin: 0.0001 } });

    const page = await resultsOf(await launchAndDrain(api, t, body));

    expect(page.results.map((r: any) => r.operationId)).toContain(TOST);
    expect(page.answer, JSON.stringify(page)).toHaveLength(1);
    expect(page.answer[0]).toMatch(/^Equivalence between .* was not shown/);
    expect(page.answer[0]).not.toMatch(/differs? between|significantly different/i);
  });

  test('FR143/FR144 — A31.9 a 0/1 model offers both follow-ons; an accepted bootstrap validation runs with the declared count @SI-045 @SI-017', async () => {
    test.setTimeout(300_000);
    const compiled = await compileTemplate(api, t, binary, 'B10', b10());
    expect(compiled.body.ok, JSON.stringify(compiled.body)).toBe(true);
    expect(compiled.body.fitFollowOns.map((o: any) => [o.operationId, o.offered])).toEqual([[BOOT, true], [MI, true]]);
    expect(operationsOf(compiled.body.plan)).not.toContain(BOOT);

    const page = await resultsOf(await launchAndDrain(api, t, b10Body({ bootstrapRepetitions: 60 })));

    const ops = page.results.map((r: any) => r.operationId);
    expect(ops).toEqual(expect.arrayContaining([LOGIT, BOOT]));
    expect(ops).not.toContain(MI);
  });

  test('FR143 — A31.10 an accepted imputation runs beside the complete-case model, and the page says which is which; a text-coded group is offered neither @SI-045 @SI-048', async () => {
    test.setTimeout(300_000);
    // One age in six is missing in the fixture, above the operation's own threshold.
    const page = await resultsOf(await launchAndDrain(api, t, b10Body({ imputationCount: 5, imputationSeed: 7 })));

    expect(page.results.map((r: any) => r.operationId)).toEqual(expect.arrayContaining([LOGIT, MI]));
    expect(JSON.stringify(page)).toContain('Complete-case fit: a subject with a missing value');
    expect(JSON.stringify(page)).toContain('Imputed fit: missing covariate values were imputed');

    const text = await compileTemplate(api, t, dataset, 'B10', {
      datasetId: dataset.datasetId, groupingColumn: GROUPING, referenceGroup: ['F'], categoricalOutcome: 'atteinte_pancreatique', outcomePositiveLevel: ['1'], modelCovariates: ['age'],
    });
    expect(text.body.ok, JSON.stringify(text.body)).toBe(true);
    for (const offer of text.body.fitFollowOns) expect(offer).toMatchObject({ offered: false, reason: expect.stringContaining('coded 0 and 1') });
  });
});
