import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareValue, type ComparedValue } from './compare';
import {
  compareCorrelation,
  compareCorrelationMatrix,
  compareDunnPosthoc,
  compareKruskalWallis,
  compareMannWhitney,
  comparePartialCorrelation,
  type ExpectedCorrelation,
  type ExpectedKruskalStratum,
  type ExpectedMannWhitney,
  type ExpectedMatrixCell,
  type ExpectedPartialCorrelationVariant,
} from './served';
import { dunnRow, kruskalRow, mannWhitneyRow, matrixCell, partialRow, readyPage, realExpectedResults, result } from './testSupport';

// AXI-2904 rework (review round 2): every expected value is read from the REAL expected-results.json
// (verbatim fixture copy), every served row is shaped by the operation's declared output columns
// (testSupport.ts builders, each citing operation-registry.ts). Nothing here is hand-shaped to agree
// with served.ts.
const EXPECTED = realExpectedResults();
const q = <T>(key: string) => EXPECTED.questions[key] as unknown as T;
const c = <T>(key: string) => EXPECTED.centre[key] as unknown as T;
const allMatch = (values: ComparedValue[]) => values.length > 0 && values.map(compareValue).every((o) => o.match);

// UT-STAGE-407 (round 2): Q1/T3 is a ONE-cell stats.correlation_matrix (correlate-family.template-shape.ts:17-50).
test('UT-STAGE-407: compareCorrelation reads Q1 off the T3 correlation_matrix cell', () => {
  const e = q<ExpectedCorrelation>('Q1');
  const page = readyPage([result('stats.correlation_matrix', [matrixCell(e.x, e.y, e.rho, e.pValue, e.n)], { method: 'spearman', familyScope: 'global' })]);
  assert.ok(allMatch(compareCorrelation(page, e, 'Q1')));
});

// UT-STAGE-408: a wrong rho, a missing page, and a stats.correlation result (what T3 never compiles) all mismatch.
test('UT-STAGE-408: compareCorrelation mismatches on a wrong rho, a missing page, and a stats.correlation-only page', () => {
  const e = q<ExpectedCorrelation>('Q1');
  const wrong = readyPage([result('stats.correlation_matrix', [matrixCell(e.x, e.y, 0.1, e.pValue, e.n)])]);
  const roundOneShape = readyPage([result('stats.correlation', [{ coefficient: e.rho, pValue: e.pValue, n: e.n }])]);
  assert.equal(allMatch(compareCorrelation(wrong, e, 'Q1')), false);
  assert.equal(allMatch(compareCorrelation(undefined, e, 'Q1')), false);
  assert.equal(allMatch(compareCorrelation(roundOneShape, e, 'Q1')), false);
});

// UT-STAGE-409: Q2/T1 matches in both U orientations, against pValue.asymptotic, with no method param at all.
test('UT-STAGE-409: compareMannWhitney matches both U orientations against the asymptotic p', () => {
  const e = q<ExpectedMannWhitney>('Q2');
  const [n1, n2] = [e.nByLevel.yes, e.nByLevel.no];
  const asRecorded = readyPage([result('stats.mann_whitney_u', [mannWhitneyRow(n1, n2, e.U, e.pValue.asymptotic)], { alternative: 'two_sided' })]);
  const flipped = readyPage([result('stats.mann_whitney_u', [mannWhitneyRow(n2, n1, n1 * n2 - e.U, e.pValue.asymptotic)], { alternative: 'two_sided' })]);
  assert.ok(allMatch(compareMannWhitney(asRecorded, e, 'Q2')));
  assert.ok(allMatch(compareMannWhitney(flipped, e, 'Q2')));
});

// UT-STAGE-410 (round 2): a served p equal to the EXACT p is a mismatch — pg.mwu's default is asymptotic here.
test('UT-STAGE-410: compareMannWhitney mismatches a served exact p (asymptotic is the served convention)', () => {
  const e = q<ExpectedMannWhitney>('Q2');
  const servedExact = readyPage([result('stats.mann_whitney_u', [mannWhitneyRow(e.nByLevel.yes, e.nByLevel.no, e.U, e.pValue.exact)])]);
  const pValue = compareMannWhitney(servedExact, e, 'Q2').map(compareValue).find((o) => o.id === 'Q2.pValue');
  assert.equal(pValue?.match, false);
});

// UT-STAGE-419: CQ1 (real file: nByLevel Krakow/Malaga 40/40, U 689.5, pValue {asymptotic, exact}) reads the same shape as Q2.
test('UT-STAGE-419: compareMannWhitney reads CQ1 from the real expected-results shape', () => {
  const e = c<ExpectedMannWhitney>('CQ1');
  assert.deepEqual(Object.keys(e.pValue).sort(), ['asymptotic', 'exact']);
  const page = readyPage([result('stats.mann_whitney_u', [mannWhitneyRow(e.nByLevel.Malaga, e.nByLevel.Krakow, e.nByLevel.Krakow * e.nByLevel.Malaga - e.U, e.pValue.asymptotic)])]);
  assert.ok(allMatch(compareMannWhitney(page, e, 'CQ1')));
});

// UT-STAGE-411 (round 2; round 3: Q3 compares the `bmi` variant): Q3/T4 — the ONE partial_correlation row against the SPEARMAN entry (no method column).
test('UT-STAGE-411: comparePartialCorrelation matches the one row against the spearman variant', () => {
  const v = q<{ variants: Record<string, ExpectedPartialCorrelationVariant> }>('Q3').variants.bmi;
  const page = readyPage([result('stats.partial_correlation', [partialRow(v.spearman.r, v.spearman.pValue, v.spearman.n, ['bmi_baseline'])], { method: 'spearman' })]);
  const values = comparePartialCorrelation(page, v, 'Q3');
  assert.ok(allMatch(values));
  assert.deepEqual(values.map((x) => x.id), ['Q3.spearman.r', 'Q3.spearman.pValue', 'Q3.spearman.n']);
});

// UT-STAGE-412 (round 2): a row carrying the PEARSON values does not pass for the spearman variant.
test('UT-STAGE-412: comparePartialCorrelation mismatches a row holding the pearson values', () => {
  const v = q<{ variants: Record<string, ExpectedPartialCorrelationVariant> }>('Q3').variants.bmi;
  const page = readyPage([result('stats.partial_correlation', [partialRow(v.pearson.r, v.pearson.pValue, v.pearson.n, ['bmi_baseline'])], { method: 'spearman' })]);
  assert.equal(allMatch(comparePartialCorrelation(page, v, 'Q3')), false);
});

// UT-STAGE-420: a served operationParams.method other than spearman fails closed — never a switch to the pearson variant.
test('UT-STAGE-420: comparePartialCorrelation fails closed on a served method other than spearman', () => {
  const v = q<{ variants: Record<string, ExpectedPartialCorrelationVariant> }>('Q3').variants.bmi;
  const page = readyPage([result('stats.partial_correlation', [partialRow(v.spearman.r, v.spearman.pValue, v.spearman.n, ['bmi_baseline'])], { method: 'pearson' })]);
  assert.equal(allMatch(comparePartialCorrelation(page, v, 'Q3')), false);
});

function q4Page(strata: Record<string, ExpectedKruskalStratum>, flipPairs = false) {
  const kw = Object.entries(strata).map(([s, e]) => kruskalRow(s, e.kruskal.H, e.kruskal.pValue, e.kruskal.n));
  const dunn = Object.entries(strata).flatMap(([s, e]) => e.dunnHolm.map((p) => (flipPairs ? dunnRow(s, p.groupB, p.groupA, p.pAdj) : dunnRow(s, p.groupA, p.groupB, p.pAdj))));
  return readyPage([result('stats.kruskal_wallis', kw), result('stats.dunn_posthoc', dunn)]);
}

// UT-STAGE-413: Q4/T2 — both strata, Kruskal rows and every Dunn pair from the real file.
test('UT-STAGE-413: compareKruskalWallis and compareDunnPosthoc match every real Q4 stratum and pair', () => {
  const strata = q<{ strata: Record<string, ExpectedKruskalStratum> }>('Q4').strata;
  const page = q4Page(strata);
  assert.ok(allMatch(compareKruskalWallis(page, strata, 'Q4')));
  assert.ok(allMatch(compareDunnPosthoc(page, strata, 'Q4')));
});

// UT-STAGE-421: a Dunn pair served in the other group order still matches (adjusted p is symmetric in the pair).
test('UT-STAGE-421: compareDunnPosthoc matches a pair served as (groupB, groupA)', () => {
  const strata = c<{ strata: Record<string, ExpectedKruskalStratum> }>('malagaT2Rerun').strata;
  assert.ok(allMatch(compareDunnPosthoc(q4Page(strata, true), strata, 'Q4.malaga')));
});

// UT-STAGE-414: a stratum's pair absent from the served rows mismatches.
test('UT-STAGE-414: compareDunnPosthoc mismatches when a group pair is missing from the served rows', () => {
  const strata = q<{ strata: Record<string, ExpectedKruskalStratum> }>('Q4').strata;
  const page = readyPage([result('stats.dunn_posthoc', [dunnRow('no', 'low', 'mid', strata.no.dunnHolm[0].pAdj)])]);
  assert.equal(allMatch(compareDunnPosthoc(page, strata, 'Q4')), false);
});

// UT-STAGE-422: two Kruskal rows for one stratum is not the planned question — the stratum reads undefined.
test('UT-STAGE-422: compareKruskalWallis mismatches a stratum served twice', () => {
  const strata = q<{ strata: Record<string, ExpectedKruskalStratum> }>('Q4').strata;
  const e = strata.no.kruskal;
  const page = readyPage([result('stats.kruskal_wallis', [kruskalRow('no', e.H, e.pValue, e.n), kruskalRow('no', e.H, e.pValue, e.n)])]);
  const h = compareKruskalWallis(page, strata, 'Q4').map(compareValue).find((o) => o.id === 'Q4.no.H');
  assert.equal(h?.match, false);
});

// UT-STAGE-415: Q5/T5 — all 32 real cells, served with the metabolite as reference.
test('UT-STAGE-415: compareCorrelationMatrix matches all 32 real Q5 cells', () => {
  const cells = q<{ cells: ExpectedMatrixCell[] }>('Q5').cells;
  const page = readyPage([result('stats.correlation_matrix', cells.map((x) => matrixCell(x.feature, x.variable, x.rho, x.pValue, 80, x.qValue)))]);
  assert.equal(cells.length, 32);
  assert.ok(allMatch(compareCorrelationMatrix(page, cells, 'Q5')));
});

// UT-STAGE-423: a cell served the other way round (outcome as reference) still matches — rho/p/q are symmetric.
test('UT-STAGE-423: compareCorrelationMatrix matches a cell served as (variable, reference)', () => {
  const cells = q<{ cells: ExpectedMatrixCell[] }>('Q5').cells.slice(0, 2);
  const page = readyPage([result('stats.correlation_matrix', cells.map((x) => matrixCell(x.variable, x.feature, x.rho, x.pValue, 80, x.qValue)))]);
  assert.ok(allMatch(compareCorrelationMatrix(page, cells, 'Q5')));
});

// UT-STAGE-416: a cell absent from the served rows mismatches.
test('UT-STAGE-416: compareCorrelationMatrix mismatches when a cell is absent from the served rows', () => {
  const cells = q<{ cells: ExpectedMatrixCell[] }>('Q5').cells;
  const page = readyPage([result('stats.correlation_matrix', [])]);
  assert.equal(allMatch(compareCorrelationMatrix(page, cells, 'Q5')), false);
});

// UT-STAGE-494 (round 3): CQ2/T4 reads the same ONE row against the real `centre.CQ2` Spearman entry (site_code covariate).
test('UT-STAGE-494: comparePartialCorrelation reads CQ2 against the real centre.CQ2 spearman values', () => {
  const v = c<ExpectedPartialCorrelationVariant & { covariate: string; template: string }>('CQ2');
  assert.equal(v.template, 'T4');
  assert.equal(v.covariate, 'site_code');
  const page = readyPage([result('stats.partial_correlation', [partialRow(v.spearman.r, v.spearman.pValue, v.spearman.n, ['site_code'])], { method: 'spearman' })]);
  assert.ok(allMatch(comparePartialCorrelation(page, v, 'CQ2')));
  const pearsonPage = readyPage([result('stats.partial_correlation', [partialRow(v.pearson.r, v.pearson.pValue, v.pearson.n, ['site_code'])], { method: 'spearman' })]);
  assert.equal(allMatch(comparePartialCorrelation(pearsonPage, v, 'CQ2')), false);
});
