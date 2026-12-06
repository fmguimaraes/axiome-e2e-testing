import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boundVariablesOf, centrePlanQuestions, MAIN_PLAN_QUESTIONS } from './questions';

// UT-STAGE-374: the main plan holds exactly README §6's five questions, in order.
test('UT-STAGE-374: MAIN_PLAN_QUESTIONS holds Q1-Q5 in README §6 order', () => {
  assert.deepEqual(MAIN_PLAN_QUESTIONS.map((q) => q.key), ['Q1', 'Q2', 'Q3', 'Q4', 'Q5']);
  assert.equal(MAIN_PLAN_QUESTIONS[0].role, 'primary');
});

// UT-STAGE-471: Q3 is T4 with exactly ONE adjustFor binding, bmi_baseline (lead decision 2026-12-06; site_code never added).
test('UT-STAGE-471: Q3 binds exactly one adjustFor, bmi_baseline', () => {
  const q3 = MAIN_PLAN_QUESTIONS.find((q) => q.key === 'Q3')!;
  assert.equal(q3.templateId, 'T4');
  assert.deepEqual(q3.bindings.filter((b) => b.slot === 'adjustFor').map((b) => b.variable), ['bmi_baseline']);
  assert.equal(q3.bindings.some((b) => b.variable === 'site_code'), false);
});

// UT-STAGE-472: G2 `adjusted` — the centre project plans CQ1 and CQ2 (T4, adjustFor = site_code alone) (FR21).
test('UT-STAGE-472: centrePlanQuestions(adjusted) holds CQ1 and CQ2, CQ2 adjusted for site_code alone', () => {
  const questions = centrePlanQuestions('adjusted');
  assert.deepEqual(questions.map((q) => q.key), ['CQ1', 'CQ2']);
  const cq2 = questions[1];
  assert.equal(cq2.templateId, 'T4');
  assert.deepEqual(cq2.bindings.map((b) => [b.slot, b.variable]), [['x', 'dn_olz_conc'], ['y', 'delta_homa_ir'], ['adjustFor', 'site_code']]);
});

// UT-STAGE-473: G2 `per_centre` — no CQ2, the centre project holds exactly CQ1 (EC6).
test('UT-STAGE-473: centrePlanQuestions(per_centre) holds exactly CQ1', () => {
  assert.deepEqual(centrePlanQuestions('per_centre').map((q) => q.key), ['CQ1']);
});

test('boundVariablesOf lists each bound variable once, in first-use order', () => {
  assert.deepEqual(boundVariablesOf(centrePlanQuestions('adjusted')), ['site', 'delta_homa_ir', 'dn_olz_conc', 'site_code']);
});
