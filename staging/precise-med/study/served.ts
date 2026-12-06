/**
 * AXI-2904 rework (review round 1, Blocking finding 1 — FR22/FR24/FR28, §10.2). Turns a question's
 * served `ResultPage.results[]` rows into the `ComparedValue[]` `compare.ts` judges — the SAME
 * fail-closed shape `tests/AXI-2630/reproduction/read-results.ts` established: a value the page
 * does not carry reads `undefined`, never defaulted or derived, so `compareValue` reports it as a
 * mismatch instead of a silent pass.
 *
 * AXI-2904 rework (review round 2 — "reader keyed on a field the backend never emits"). Every
 * reader below is keyed on the operation the TEMPLATE actually compiles and on that operation's
 * declared output columns (`axiome-back/apps/organization-service/src/rule-runs/kernel/operation-registry.ts`);
 * `rows` are the result table rows and `run.operationParams` the run's own params
 * (`result-page.service.ts:548-566`, `libs/contracts/src/result-page/result-page.contract.ts` `ResultPageResult`):
 *
 *  - T3 (Q1, the per-centre primary reruns) compiles `stats.correlation_matrix`, NOT
 *    `stats.correlation`: `correlateFamilyTemplateShape` binds `referenceColumns: [x]`,
 *    `variableColumns: [y]`, `method: 'spearman'`, `familyScope: 'global'`
 *    (`guided-analysis/plan/compile/template-shapes/correlate-family.template-shape.ts:17-50`; recipe
 *    `templates/opening/opening-template.recipes.ts:240-242`). One cell, columns `reference, variable,
 *    rho, pValue, qValue, significance, n, ...` (`operation-registry.ts:1943-1958`).
 *  - T1 (Q2, CQ1) `stats.mann_whitney_u`: one row, `measurement, nGroupFrom, nGroupTo, uStatistic,
 *    pValue, ...` (`operation-registry.ts:1259-1287`). The operation declares NO `method` parameter
 *    (`operation-registry.ts:1245-1257`: `alternative` only); bio-compute calls
 *    `pg.mwu(group_to, group_from, alternative=...)` (`axiome-bio-compute/src/adapters/pingouin_ttest.py:958`),
 *    whose default `method='auto'` gives the ASYMPTOTIC (continuity-corrected) p at these group sizes
 *    (22/58, 40/40) — so the served p is always compared with `pValue.asymptotic` (lead decision,
 *    review round 2). U keeps the orientation-free `min(U, n1*n2 - U)` comparison.
 *  - T4 (Q3, and CQ2 when G2 is `adjusted`) `stats.partial_correlation`, ALWAYS `method: 'spearman'` (`correlate-partial.template-shape.ts:33-40`):
 *    ONE row `coefficient, pValue, ciLow, ciHigh, n, covariates, reason` (`operation-registry.ts:1761-1768`) —
 *    there is NO `method` column. Compared with the variant's `spearman` entry only; a served
 *    `run.operationParams.method` other than `spearman` is a mismatch (fail closed), never a reason
 *    to switch variants.
 *  - T2 (Q4, the Málaga rerun) `stats.kruskal_wallis` (`measurement, n, nGroups, hStatistic, dof, pValue, ...`,
 *    `operation-registry.ts:1366-1395`) + `stats.dunn_posthoc` (`measurement, groupA, groupB, ..., pValue,
 *    adjustedPValue, adjustmentMethod`, `operation-registry.ts:1455-1474`), both with
 *    `featureColumn` = the stratify-by column, so each row's `feature` (alsoEmits) is the stratum
 *    (`omnibus-with-dunn.template-shape.ts:86-112`). Holm runs per (measurement, feature)
 *    (`operation-registry.ts:1490-1500`). A Dunn pair is matched in EITHER group order: Dunn's
 *    adjusted p is symmetric in the pair, and nothing in the contract fixes which side is `groupA`.
 *  - T5 (Q5) `stats.correlation_matrix`, cells `reference, variable, rho, pValue, qValue`; a cell is
 *    matched in either orientation (rho, p and the global BH q are symmetric in the pair).
 */
import { normalizedStatistic, type ComparedValue } from './compare';
import type { ResultPage, ResultPageResult } from './launch';

function num(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

type Row = Record<string, unknown>;

function resultOf(page: ResultPage | undefined, operationId: string): ResultPageResult | undefined {
  return page?.results?.find((r) => r.operationId === operationId);
}

function rowsOf(page: ResultPage | undefined, operationId: string): Row[] {
  return resultOf(page, operationId)?.rows ?? [];
}

/** A one-row result: more than one row means the served question was not the one planned. */
function onlyRow(page: ResultPage | undefined, operationId: string): Row {
  const rows = rowsOf(page, operationId);
  return rows.length === 1 ? rows[0] : {};
}

function paramOf(page: ResultPage | undefined, operationId: string, key: string): unknown {
  const params = resultOf(page, operationId)?.run?.operationParams;
  return params && typeof params === 'object' ? (params as Row)[key] : undefined;
}

/** PURE — the row whose unordered `(aKey, bKey)` pair is `{a, b}`; `{}` when absent. */
function rowForPair(rows: readonly Row[], aKey: string, bKey: string, a: string, b: string, extra: (r: Row) => boolean = () => true): Row {
  const same = (r: Row) => (text(r[aKey]) === a && text(r[bKey]) === b) || (text(r[aKey]) === b && text(r[bKey]) === a);
  return rows.find((r) => extra(r) && same(r)) ?? {};
}

export interface ExpectedCorrelation {
  x: string;
  y: string;
  n: number;
  rho: number;
  pValue: number;
}

/** Q1/T3 and the per-centre Spearman reruns (centre.perCentrePrimary) — the single (x, y) matrix cell. */
export function compareCorrelation(page: ResultPage | undefined, expected: ExpectedCorrelation, key: string): ComparedValue[] {
  const rows = rowsOf(page, 'stats.correlation_matrix');
  const cell = rows.length === 1 ? rowForPair(rows, 'reference', 'variable', expected.x, expected.y) : {};
  return [
    { id: `${key}.rho`, kind: 'statistic', expected: expected.rho, actual: num(cell.rho) },
    { id: `${key}.pValue`, kind: 'pValue', expected: expected.pValue, actual: num(cell.pValue) },
    { id: `${key}.n`, kind: 'n', expected: expected.n, actual: num(cell.n) },
  ];
}

export interface ExpectedMannWhitney {
  nByLevel: Record<string, number>;
  U: number;
  pValue: { asymptotic: number; exact: number };
}

function sortedAsc(values: Array<number | undefined>): Array<number | undefined> {
  return [...values].sort((a, b) => (a ?? Number.NaN) - (b ?? Number.NaN));
}

/** Q2/T1 and CQ1 — same served shape; p always against `pValue.asymptotic` (see header). */
export function compareMannWhitney(page: ResultPage | undefined, expected: ExpectedMannWhitney, key: string): ComparedValue[] {
  const row = onlyRow(page, 'stats.mann_whitney_u');
  const servedNs = sortedAsc([num(row.nGroupFrom), num(row.nGroupTo)]);
  const expectedNs = sortedAsc(Object.values(expected.nByLevel));
  const servedProduct = (servedNs[0] ?? NaN) * (servedNs[1] ?? NaN);
  const expectedProduct = (expectedNs[0] ?? NaN) * (expectedNs[1] ?? NaN);
  return [
    { id: `${key}.U`, kind: 'statistic', expected: normalizedStatistic(expected.U, expectedProduct), actual: normalizedStatistic(num(row.uStatistic), servedProduct) },
    { id: `${key}.pValue`, kind: 'pValue', expected: expected.pValue.asymptotic, actual: num(row.pValue) },
    { id: `${key}.n.0`, kind: 'n', expected: expectedNs[0], actual: servedNs[0] },
    { id: `${key}.n.1`, kind: 'n', expected: expectedNs[1], actual: servedNs[1] },
  ];
}

export interface ExpectedPartialCorrelationVariant {
  pearson: { r: number; pValue: number; n: number };
  spearman: { r: number; pValue: number; n: number };
}

/** PURE — T4 always runs Spearman; a served method param naming anything else fails closed. */
function servedSpearman(page: ResultPage | undefined): boolean {
  const method = paramOf(page, 'stats.partial_correlation', 'method');
  return method === undefined || method === 'spearman';
}

/**
 * Q3/T4 and CQ2/T4 — the ONE row, compared with the expected entry's `spearman` values: Q3 against
 * `questions.Q3.variants.bmi`, CQ2 against `centre.CQ2` (T4 takes ONE covariate, lead decision
 * 2026-12-06; `variants.bmi_site` is never compared).
 */
export function comparePartialCorrelation(page: ResultPage | undefined, variant: ExpectedPartialCorrelationVariant, key: string): ComparedValue[] {
  const row = servedSpearman(page) ? onlyRow(page, 'stats.partial_correlation') : {};
  const expected = variant.spearman;
  return [
    { id: `${key}.spearman.r`, kind: 'statistic', expected: expected.r, actual: num(row.coefficient) },
    { id: `${key}.spearman.pValue`, kind: 'pValue', expected: expected.pValue, actual: num(row.pValue) },
    { id: `${key}.spearman.n`, kind: 'n', expected: expected.n, actual: num(row.n) },
  ];
}

export interface ExpectedKruskalStratum {
  kruskal: { H: number; pValue: number; n: number };
  dunnHolm: Array<{ groupA: string; groupB: string; pAdj: number }>;
}

/** PURE — exactly one row per stratum; two rows for one stratum is not the planned question. */
function onlyStratumRow(rows: readonly Row[], stratum: string): Row {
  const hits = rows.filter((r) => text(r.feature) === stratum);
  return hits.length === 1 ? hits[0] : {};
}

/** Q4/T2 and `centre.malagaT2Rerun` — `stats.kruskal_wallis`, one row per stratum (`feature`). */
export function compareKruskalWallis(page: ResultPage | undefined, strata: Record<string, ExpectedKruskalStratum>, key: string): ComparedValue[] {
  const rows = rowsOf(page, 'stats.kruskal_wallis');
  const out: ComparedValue[] = [];
  for (const [stratumKey, expected] of Object.entries(strata)) {
    const row = onlyStratumRow(rows, stratumKey);
    out.push({ id: `${key}.${stratumKey}.H`, kind: 'statistic', expected: expected.kruskal.H, actual: num(row.hStatistic) });
    out.push({ id: `${key}.${stratumKey}.pValue`, kind: 'pValue', expected: expected.kruskal.pValue, actual: num(row.pValue) });
    out.push({ id: `${key}.${stratumKey}.n`, kind: 'n', expected: expected.kruskal.n, actual: num(row.n) });
  }
  return out;
}

/** Q4/T2 and `centre.malagaT2Rerun` — `stats.dunn_posthoc`, keyed by stratum + UNORDERED group pair. */
export function compareDunnPosthoc(page: ResultPage | undefined, strata: Record<string, ExpectedKruskalStratum>, key: string): ComparedValue[] {
  const rows = rowsOf(page, 'stats.dunn_posthoc');
  const out: ComparedValue[] = [];
  for (const [stratumKey, expected] of Object.entries(strata)) {
    for (const pair of expected.dunnHolm) {
      const row = rowForPair(rows, 'groupA', 'groupB', pair.groupA, pair.groupB, (r) => text(r.feature) === stratumKey);
      out.push({ id: `${key}.dunn.${stratumKey}.${pair.groupA}-${pair.groupB}`, kind: 'pValue', expected: pair.pAdj, actual: num(row.adjustedPValue) });
    }
  }
  return out;
}

export interface ExpectedMatrixCell {
  feature: string;
  variable: string;
  rho: number;
  pValue: number;
  qValue: number;
}

/** Q5/T5 — `stats.correlation_matrix` cells, keyed by the unordered `(reference, variable)` pair. */
export function compareCorrelationMatrix(page: ResultPage | undefined, cells: readonly ExpectedMatrixCell[], key: string): ComparedValue[] {
  const rows = rowsOf(page, 'stats.correlation_matrix');
  const out: ComparedValue[] = [];
  for (const cell of cells) {
    const row = rowForPair(rows, 'reference', 'variable', cell.feature, cell.variable);
    const cellKey = `${key}.${cell.feature}.${cell.variable}`;
    out.push({ id: `${cellKey}.rho`, kind: 'statistic', expected: cell.rho, actual: num(row.rho) });
    out.push({ id: `${cellKey}.pValue`, kind: 'pValue', expected: cell.pValue, actual: num(row.pValue) });
    out.push({ id: `${cellKey}.qValue`, kind: 'pValue', expected: cell.qValue, actual: num(row.qValue) });
  }
  return out;
}
