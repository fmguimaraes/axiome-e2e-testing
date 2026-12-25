import { partialCorrelation, ranks, spearman } from './seeded-random';
import { bruteForceU } from './route-fixtures';

/**
 * AXI-3194 (epic AXI-2913 — FR117, FR128; @SI-042). Independent oracles for the per-area
 * acceptance scenarios, computed from the generated rows by brute force — never by the stats
 * kernel under test. Each returns the quantity the scenario's ROUTE computes on the route's own
 * input (the whole uploaded table), so a scenario never compares a correct statistic computed on
 * a different input (the AXI-2929 requirements-check rule).
 */

/** An expected result cell (kept for the fixtures' documented answers). */
export interface ExpectedCell {
  label: string;
  matchKeys: Record<string, unknown>;
  valueKey: string;
  expected: number;
}

/** Mann-Whitney U in both orientations (a kernel may report either group's U). */
export function bothU(a: number[], b: number[]): [number, number] {
  const u = bruteForceU(a, b);
  return [u, a.length * b.length - u];
}

/** Kruskal-Wallis H with the standard tie correction, over the pooled ranks of every group. */
export function kruskalH(groups: number[][]): number {
  const pooled = groups.flat();
  const n = pooled.length;
  const r = ranks(pooled);
  let offset = 0;
  let sum = 0;
  for (const g of groups) {
    const rankSum = r.slice(offset, offset + g.length).reduce((a, b) => a + b, 0);
    sum += (rankSum * rankSum) / g.length;
    offset += g.length;
  }
  const h = (12 / (n * (n + 1))) * sum - 3 * (n + 1);
  return h / tieCorrection(pooled);
}

function tieCorrection(values: number[]): number {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let ties = 0;
  for (const t of counts.values()) ties += t * t * t - t;
  const n = values.length;
  return 1 - ties / (n * n * n - n);
}

/** Partial Spearman of x and y given z: the partial-correlation formula over the three rank correlations. */
export function partialSpearman(x: number[], y: number[], z: number[]): number {
  return partialCorrelation(spearman(x, y), spearman(x, z), spearman(y, z));
}

/** The rows of a result table that mention every one of `names` (a pair of variables, a group). */
export function rowsMentioningAll<T extends Record<string, unknown>>(rows: readonly T[], names: readonly string[]): T[] {
  return rows.filter((row) => names.every((n) => Object.values(row).includes(n)));
}
