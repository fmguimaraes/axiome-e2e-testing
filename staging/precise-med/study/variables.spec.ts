import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planQuestion, resolveTemplatePins, type PlanProject } from './plans';
import { centrePlanQuestions, MAIN_PLAN_QUESTIONS, METABOLITE_COLUMNS, type QuestionStub } from './questions';
import { fakeFieldId, FakeCaller, sapQuestionInputV2Problems, servedCatalog } from './testSupport';
import { projectVariableChangesOf, questionBody, specificationBody, STUDY_VARIABLES } from './variables';

// AXI-2904 rework (review round 3). Every planned-question body is checked against the server's own
// v2 question rules (`testSupport.ts:sapQuestionInputV2Problems`, each rule citing its
// `axiome-back/libs/contracts/src/sap/*.ts` line) AND against the exact slot -> variable map the
// opening-template catalog declares (`opening-template.catalog.ts`), so a body shaped against an
// invented contract (round 2: `{estimand: <string>, template: 'T3', bindings: {}, parameters: {covariates}}`)
// fails here, by field.

const ALL_QUESTIONS: readonly QuestionStub[] = [...MAIN_PLAN_QUESTIONS, ...centrePlanQuestions('adjusted')];
const FIELD_IDS = new Map(STUDY_VARIABLES.map((v, i) => [v.name, fakeFieldId(i + 1)] as const));
const NAME_BY_ID = new Map([...FIELD_IDS].map(([name, id]) => [id, name] as const));
const PINS = resolveTemplatePins(servedCatalog(), ALL_QUESTIONS);
const LIVE_PIN = 'org_additions@1.0.0+cid1:0123abcd';

async function emittedBody(key: string) {
  const q = ALL_QUESTIONS.find((x) => x.key === key)!;
  const caller = new FakeCaller(() => ({ status: 200, body: { revision: 8 } }));
  const project: PlanProject = { projectId: 'p-1', sapId: 's-1', sapVersionId: '', revision: 7, questionIdByKey: new Map([[key, 'q-uuid']]), fieldIdByName: new Map(FIELD_IDS), planTiming: '' };
  await planQuestion(caller, project, q, PINS);
  const call = caller.calls[0];
  assert.equal(call.method, 'PUT');
  assert.equal(call.actor, 'investigator');
  assert.equal(call.path, '/api/v1/projects/p-1/saps/s-1/draft/questions/q-uuid');
  assert.equal(project.revision, 8);
  const body = call.body as { basedOnRevision: number; analysisDatasetId: unknown; question: Record<string, any> };
  // `SapDraftQuestionBody` (`sap-draft.contract.ts:177-185`): a declared v2 plan names no dataset.
  assert.deepEqual(Object.keys(body).sort(), ['analysisDatasetId', 'basedOnRevision', 'question']);
  assert.equal(body.basedOnRevision, 7);
  assert.equal(body.analysisDatasetId, null);
  assert.deepEqual(sapQuestionInputV2Problems(body.question), []);
  return body.question;
}

const slotsOf = (question: Record<string, any>) =>
  (question.bindings as Array<{ slot: string; field: string }>).map((b) => [b.slot, NAME_BY_ID.get(b.field)]);
const BASE = { alpha: 0.05, sidedness: 'two_sided' };

// UT-STAGE-474: Q1 — T3@0.2, x = dn_olz_conc, y = delta_homa_ir, primary.
test('UT-STAGE-474: planQuestion emits Q1 as a contract-valid T3 body (x dn_olz_conc, y delta_homa_ir)', async () => {
  const q = await emittedBody('Q1');
  assert.deepEqual(q.template, { templateId: 'T3', templateVersion: '0.2' });
  assert.equal(q.role, 'primary');
  assert.deepEqual(slotsOf(q), [['x', 'dn_olz_conc'], ['y', 'delta_homa_ir']]);
  assert.deepEqual(q.parameters, BASE);
  assert.deepEqual(q.decisionCriterion, { kind: 'p_at_or_below_alpha' });
  assert.deepEqual(q.sensitivityAnalyses, []);
});

// UT-STAGE-475: Q2 — T1@0.2, groupingColumn = valproate, outcome = delta_homa_ir.
test('UT-STAGE-475: planQuestion emits Q2 as a contract-valid T1 body (groupingColumn valproate, outcome delta_homa_ir)', async () => {
  const q = await emittedBody('Q2');
  assert.deepEqual(q.template, { templateId: 'T1', templateVersion: '0.2' });
  assert.equal(q.role, 'secondary');
  assert.deepEqual(slotsOf(q), [['groupingColumn', 'valproate'], ['outcome', 'delta_homa_ir']]);
  assert.deepEqual(q.parameters, BASE);
});

// UT-STAGE-476: Q3 — T4@0.2 with exactly ONE adjustFor = bmi_baseline (lead decision; no site_code, no `covariates` key).
test('UT-STAGE-476: planQuestion emits Q3 as T4 adjusted for bmi_baseline only', async () => {
  const q = await emittedBody('Q3');
  assert.deepEqual(q.template, { templateId: 'T4', templateVersion: '0.2' });
  assert.deepEqual(slotsOf(q), [['x', 'dn_olz_conc'], ['y', 'delta_homa_ir'], ['adjustFor', 'bmi_baseline']]);
  assert.deepEqual(q.parameters, BASE);
});

// UT-STAGE-477: Q4 — T2@0.2, groupingColumn = conc_tertile, outcome = delta_homa_ir, parameters.stratifyBy = {column: valproate}.
test('UT-STAGE-477: planQuestion emits Q4 as T2 stratified by the valproate column', async () => {
  const q = await emittedBody('Q4');
  assert.deepEqual(q.template, { templateId: 'T2', templateVersion: '0.2' });
  assert.equal(q.role, 'exploratory');
  assert.deepEqual(slotsOf(q), [['groupingColumn', 'conc_tertile'], ['outcome', 'delta_homa_ir']]);
  assert.deepEqual(q.parameters, { ...BASE, stratifyBy: { column: 'valproate' } });
});

// UT-STAGE-478: Q5 — T5@0.2, 16 metabolites on `references`, delta_homa_ir + dn_olz_conc on `y`, familyScope global (BH over every cell).
test('UT-STAGE-478: planQuestion emits Q5 as T5 references x y with one global BH family', async () => {
  const q = await emittedBody('Q5');
  assert.deepEqual(q.template, { templateId: 'T5', templateVersion: '0.2' });
  assert.deepEqual(slotsOf(q), [...METABOLITE_COLUMNS.map((m) => ['references', m]), ['y', 'delta_homa_ir'], ['y', 'dn_olz_conc']]);
  assert.equal(METABOLITE_COLUMNS.length, 16);
  assert.deepEqual(q.parameters, { ...BASE, familyScope: 'global' });
});

// UT-STAGE-479: CQ1 — T1@0.2, groupingColumn = site, outcome = delta_homa_ir.
test('UT-STAGE-479: planQuestion emits CQ1 as T1 by site', async () => {
  const q = await emittedBody('CQ1');
  assert.deepEqual(q.template, { templateId: 'T1', templateVersion: '0.2' });
  assert.deepEqual(slotsOf(q), [['groupingColumn', 'site'], ['outcome', 'delta_homa_ir']]);
  assert.deepEqual(q.parameters, BASE);
});

// UT-STAGE-480: CQ2 — T4@0.2, x dn_olz_conc, y delta_homa_ir, ONE adjustFor = site_code.
test('UT-STAGE-480: planQuestion emits CQ2 as T4 adjusted for site_code', async () => {
  const q = await emittedBody('CQ2');
  assert.deepEqual(q.template, { templateId: 'T4', templateVersion: '0.2' });
  assert.equal(q.role, 'exploratory');
  assert.deepEqual(slotsOf(q), [['x', 'dn_olz_conc'], ['y', 'delta_homa_ir'], ['adjustFor', 'site_code']]);
  assert.deepEqual(q.parameters, BASE);
});

// UT-STAGE-481: the contract mirror itself fails the round-2 body shape (guards against a latently green validator).
test('UT-STAGE-481: sapQuestionInputV2Problems refuses the round-2 invented body', () => {
  const round2 = { estimand: 'dn_olz_conc vs delta_homa_ir', template: 'T3', bindings: {}, parameters: { covariates: ['bmi_baseline'] } };
  const problems = sapQuestionInputV2Problems(round2);
  for (const field of ['text', 'role', 'estimand', 'template', 'bindings', 'parameters.alpha', 'parameters.sidedness', 'decisionCriterion', 'sensitivityAnalyses']) {
    assert.ok(problems.includes(field), `expected a problem on ${field}, got ${problems.join(', ')}`);
  }
});

// UT-STAGE-482: questionBody never sends a variable NAME where the contract wants a fieldId uuid — it throws.
test('UT-STAGE-482: questionBody throws when a bound variable has no server fieldId', () => {
  const missing = new Map(FIELD_IDS);
  missing.delete('delta_homa_ir');
  assert.throws(() => questionBody(MAIN_PLAN_QUESTIONS[0], missing, PINS), /no server fieldId for "delta_homa_ir"/);
});

// UT-STAGE-483: specificationBody — canonicalField + profilePin together on every field, levels only on grouping fields, no client fieldId.
test('UT-STAGE-483: specificationBody declares each field with its canonical field and the live pin, never a fieldId', () => {
  const { fields } = specificationBody(STUDY_VARIABLES, LIVE_PIN);
  assert.equal(fields.length, STUDY_VARIABLES.length);
  for (const f of fields) {
    assert.equal('fieldId' in f, false);
    assert.equal(f.canonicalField, f.name);
    assert.equal(f.profilePin, LIVE_PIN);
    assert.equal(f.levels !== undefined, f.semanticRole !== 'continuous', `${f.name}: levels iff grouping (levelsErrors)`);
  }
  assert.deepEqual(fields.find((f) => f.name === 'conc_tertile')?.levels, ['low', 'mid', 'high']);
  assert.throws(() => specificationBody(STUDY_VARIABLES, 'org_additions@1.0.0'), /cid1/);
});

// UT-STAGE-484: projectVariableChangesOf — `parseAdd` shape: action add, label, role null, the column header as the alias.
test('UT-STAGE-484: projectVariableChangesOf builds parseAdd-valid adds keyed on the column header', () => {
  const changes = projectVariableChangesOf(STUDY_VARIABLES);
  assert.ok(changes.length <= 50, 'MAX_VARIABLE_CHANGES');
  for (const c of changes) {
    assert.equal(c.action, 'add');
    assert.match(c.field, /^[a-z0-9]+(?:_[a-z0-9]+)*$/);
    assert.ok(c.label.length > 0 && c.label.length <= 200);
    assert.equal(c.role, null);
    assert.deepEqual(c.aliases, [c.field]);
  }
  const names = changes.map((c) => c.field);
  for (const bound of ['dn_olz_conc', 'delta_homa_ir', 'bmi_baseline', 'site_code', 'valproate', 'conc_tertile', 'site', ...METABOLITE_COLUMNS]) assert.ok(names.includes(bound), bound);
});
