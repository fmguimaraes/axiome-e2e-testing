import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareAll, compareDeltaBySubject, compareValue, normalizedStatistic, withinTolerance } from './compare';

// UT-STAGE-365: a statistic within 1e-6 matches; just outside it does not (§10.2).
test('UT-STAGE-365: withinTolerance bounds a statistic at 1e-6', () => {
  assert.equal(withinTolerance({ id: 'Q1.rho', kind: 'statistic', expected: 0.42, actual: 0.420_0005 }), true);
  assert.equal(withinTolerance({ id: 'Q1.rho', kind: 'statistic', expected: 0.42, actual: 0.4201 }), false);
});

// UT-STAGE-366: a p-value's tolerance is the larger of 1e-9 and 1e-4 x expected (§10.2).
test('UT-STAGE-366: withinTolerance widens a p-value tolerance with its magnitude', () => {
  assert.equal(withinTolerance({ id: 'Q1.p', kind: 'pValue', expected: 0.01, actual: 0.0100009 }), true);
  assert.equal(withinTolerance({ id: 'Q1.p', kind: 'pValue', expected: 0.01, actual: 0.0100011 }), false);
});

// UT-STAGE-367: n is exact — no tolerance at all.
test('UT-STAGE-367: withinTolerance requires an exact n', () => {
  assert.equal(withinTolerance({ id: 'Q1.n', kind: 'n', expected: 80, actual: 80 }), true);
  assert.equal(withinTolerance({ id: 'Q1.n', kind: 'n', expected: 80, actual: 79 }), false);
});

// UT-STAGE-368: a delta value (FR22) is held to 1e-9, tighter than a general statistic.
test('UT-STAGE-368: withinTolerance holds a delta to 1e-9', () => {
  assert.equal(withinTolerance({ id: 'delta.KRK-001', kind: 'delta', expected: 1.5, actual: 1.500000002 }), false);
  assert.equal(withinTolerance({ id: 'delta.KRK-001', kind: 'delta', expected: 1.5, actual: 1.5 }), true);
});

test('compareValue annotates match without losing the original fields', () => {
  const outcome = compareValue({ id: 'Q1.n', kind: 'n', expected: 80, actual: 80 });
  assert.deepEqual(outcome, { id: 'Q1.n', kind: 'n', expected: 80, actual: 80, match: true });
});

// UT-STAGE-369: compareAll reports the first mismatch only, once (FR28: stop at the first).
test('UT-STAGE-369: compareAll reports the first mismatch only, once', () => {
  const comparison = compareAll([
    { id: 'a', kind: 'n', expected: 80, actual: 80 },
    { id: 'b', kind: 'n', expected: 80, actual: 79 },
    { id: 'c', kind: 'n', expected: 80, actual: 70 },
  ]);
  assert.equal(comparison.firstMismatch?.id, 'b');
  assert.equal(comparison.results.length, 3);
});

// UT-STAGE-405: finding 1/UT-STAGE-396 tightening — an undefined served or expected value never reads as a match.
test('UT-STAGE-405: withinTolerance never matches when either side is undefined', () => {
  assert.equal(withinTolerance({ id: 'Q1.rho', kind: 'statistic', expected: 0.42, actual: undefined }), false);
  assert.equal(withinTolerance({ id: 'Q1.rho', kind: 'statistic', expected: undefined, actual: 0.42 }), false);
  assert.equal(withinTolerance({ id: 'Q1.rho', kind: 'statistic', expected: undefined, actual: undefined }), false);
});

// UT-STAGE-406: normalizedStatistic (lead instruction 2026-12-06) reduces U to an orientation-independent value.
test('UT-STAGE-406: normalizedStatistic matches U regardless of which group was read first', () => {
  // n1=22, n2=58 -> product 1276; U read for either orientation reduces to the same value.
  assert.equal(normalizedStatistic(1166, 1276), 110);
  assert.equal(normalizedStatistic(1276 - 1166, 1276), 110);
});

test('normalizedStatistic is undefined when the value or the product is not finite — never a silent pass', () => {
  assert.equal(normalizedStatistic(undefined, 1276), undefined);
  assert.equal(normalizedStatistic(1166, Number.NaN), undefined);
});

test('compareDeltaBySubject builds one delta-kind entry per subject', () => {
  const values = compareDeltaBySubject({ 'KRK-001': 1.5, 'KRK-002': -0.3 }, { 'KRK-001': 1.5, 'KRK-002': -0.3 }, 'delta');
  assert.deepEqual(values.map((v) => v.id), ['delta.KRK-001', 'delta.KRK-002']);
  assert.ok(values.every((v) => v.kind === 'delta'));
});
