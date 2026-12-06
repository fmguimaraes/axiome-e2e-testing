import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareAll, compareValue } from './compare';
import { allMatched, compareDeltas, compareQuestions, isCentreKey, questionTraceEntry, resultPageDeepLink, withEvidence, workflowRerunTraceEntry } from './procedure';
import { partialRow, readyPage, realExpectedResults, result } from './testSupport';
import { verdictOf } from './trace';

// AXI-2904 rework (review round 2): deltas come from the REAL expected-results.json (verbatim fixture copy).
const EXPECTED = realExpectedResults();

// UT-STAGE-417: compareDeltas — every one of the 80 real subjects matches within 1e-9; a missing subject mismatches.
test('UT-STAGE-417: compareDeltas matches served deltas within 1e-9, and mismatches a missing subject', () => {
  const matched = compareDeltas(EXPECTED, { ...EXPECTED.delta });
  assert.equal(matched.length, 80);
  assert.ok(matched.map(compareValue).every((o) => o.match));
  const { 'MLG-040': _dropped, ...missingOne } = EXPECTED.delta;
  const outcomes = compareDeltas(EXPECTED, missingOne).map(compareValue);
  assert.equal(outcomes.find((o) => o.id === 'delta.MLG-040')?.match, false);
});

// UT-STAGE-491: Q3 is compared against `questions.Q3.variants.bmi` — a row holding the bmi_site values mismatches (lead decision 2026-12-06).
test('UT-STAGE-491: compareQuestions compares Q3 against the bmi variant, never bmi_site', () => {
  const variants = (EXPECTED.questions.Q3 as { variants: Record<string, { spearman: { r: number; pValue: number; n: number } }> }).variants;
  const pageWith = (v: { r: number; pValue: number; n: number }) => readyPage([result('stats.partial_correlation', [partialRow(v.r, v.pValue, v.n, ['bmi_baseline'])], { method: 'spearman' })]);
  const bmi = compareQuestions(EXPECTED, ['Q3'], () => pageWith(variants.bmi.spearman));
  assert.ok(bmi.Q3.map(compareValue).every((o) => o.match));
  const bmiSite = compareQuestions(EXPECTED, ['Q3'], () => pageWith(variants.bmi_site.spearman));
  assert.equal(bmiSite.Q3.map(compareValue).every((o) => o.match), false);
});

// UT-STAGE-492: CQ2 is compared against `centre.CQ2.spearman` (real file), and only the planned keys are compared (no CQ2 under per_centre).
test('UT-STAGE-492: compareQuestions compares CQ2 against centre.CQ2 spearman, and only the keys planned', () => {
  const cq2 = (EXPECTED.centre.CQ2 as { covariate: string; spearman: { r: number; pValue: number; n: number }; pearson: { r: number; pValue: number; n: number } });
  assert.equal(cq2.covariate, 'site_code');
  const page = (v: { r: number; pValue: number; n: number }) => readyPage([result('stats.partial_correlation', [partialRow(v.r, v.pValue, v.n, ['site_code'])], { method: 'spearman' })]);
  const out = compareQuestions(EXPECTED, ['CQ2'], () => page(cq2.spearman));
  assert.deepEqual(out.CQ2.map((v) => v.id), ['CQ2.spearman.r', 'CQ2.spearman.pValue', 'CQ2.spearman.n']);
  assert.ok(out.CQ2.map(compareValue).every((o) => o.match));
  assert.equal(compareQuestions(EXPECTED, ['CQ2'], () => page(cq2.pearson)).CQ2.map(compareValue).every((o) => o.match), false);
  assert.deepEqual(Object.keys(compareQuestions(EXPECTED, ['CQ1'], () => undefined)), ['CQ1']);
});

// UT-STAGE-493: the centre project's questions are exactly the CQ<n> keys.
test('UT-STAGE-493: isCentreKey routes CQ1/CQ2 to the centre project, Q1-Q5 to the main one', () => {
  assert.deepEqual(['Q1', 'Q5', 'CQ1', 'CQ2'].map(isCentreKey), [false, false, true, true]);
});

// UT-STAGE-430: an empty comparison is NO evidence — withEvidence turns it into one never-matching value.
test('UT-STAGE-430: withEvidence turns an empty comparison into a never-matching noValuesCompared value', () => {
  const guarded = withEvidence([], 'Q5');
  assert.equal(guarded.length, 1);
  assert.equal(guarded[0].id, 'Q5.noValuesCompared');
  assert.equal(compareValue(guarded[0]).match, false);
  assert.notEqual(verdictOf(compareAll(guarded)), 'ALL VALUES MATCH');
});

// UT-STAGE-431: a question trace row with nothing compared reads match: false (never `[].every` -> true).
test('UT-STAGE-431: questionTraceEntry and workflowRerunTraceEntry read match false on an empty comparison', () => {
  assert.equal(allMatched([]), false);
  const entry = questionTraceEntry({ key: 'Q1', template: 'T3', projectId: 'p', runId: 'GR-1', page: readyPage([]), verdict: undefined, evidence: null }, []);
  assert.equal(entry.match, false);
  const rerun = workflowRerunTraceEntry('p', { datasetId: 'd', runId: 'GR-2', page: undefined }, []);
  assert.equal(rerun.match, false);
});

// UT-STAGE-432: the trace row's evidence carries the page's own analysisId and the analysis' evidence — never '' / 0.
test('UT-STAGE-432: questionTraceEntry fills viewAnalysisId from the page analysisId and the plan verdict by question', () => {
  const verdict = { questionId: 'q-1', state: 'finished', verdict: 'met', viewAnalysisId: 'va-run-1', governedRunId: 'GR-1', mainPValue: 1e-9 };
  const entry = questionTraceEntry({ key: 'Q1', template: 'T3', projectId: 'p', runId: 'GR-1', page: readyPage([], 'va-run-1'), verdict, evidence: { id: 'ev-1', version: 1 } }, []);
  assert.deepEqual(entry.evidence, { id: 'ev-1', version: 1, viewAnalysisId: 'va-run-1' });
  assert.equal(entry.verdict, 'met');
  const none = questionTraceEntry({ key: 'Q2', template: 'T1', projectId: 'p', runId: 'GR-2', page: undefined, verdict: undefined, evidence: null }, []);
  assert.deepEqual(none.evidence, { id: null, version: null, viewAnalysisId: null });
});

// UT-STAGE-504 (AXI-2908, AC13): the trace deep link is the front ResultPage route
// (`axiome-front/src/App.tsx:434`), never the gateway's `/result-page` read route.
test('UT-STAGE-504: resultPageDeepLink is the front /projects/:p/runs/:r route', () => {
  // Arrange
  const projectId = 'p1';
  // Act
  const link = resultPageDeepLink(projectId, 'run-9');
  // Assert
  assert.equal(link, '/projects/p1/runs/run-9');
});
