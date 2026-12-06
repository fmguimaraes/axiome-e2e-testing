/**
 * AXI-2904 (§10.2 tolerances, FR22, FR24, FR28). PURE value comparison: statistics (rho, r, U, H)
 * within |delta| <= 1e-6; p/q-values within |delta| <= max(1e-9, 1e-4 * expected); n exact. The run
 * stops at the FIRST mismatch (FR28) — `compareAll` returns that one entry and never keeps going,
 * so a caller can report "value, expected, actual, step and ids" without re-deriving which failed.
 */

export type ValueKind = 'statistic' | 'pValue' | 'n' | 'delta';

export interface ComparedValue {
  id: string;
  kind: ValueKind;
  /**
   * AXI-2904 rework (review round 1, finding 1): `expected`/`actual` are `number | undefined` —
   * widened from `number` — so a served reader can report "the page never carried this value"
   * (`served.ts`'s `num()`, same fail-closed contract as `read-results.ts`) without defaulting to
   * 0 or dropping the comparison. `withinTolerance` below treats either side's `undefined` as a
   * mismatch (`NaN <= tolerance` is always `false`), never a silent pass.
   */
  expected: number | undefined;
  actual: number | undefined;
}

export interface ValueOutcome extends ComparedValue {
  match: boolean;
}

const STATISTIC_TOLERANCE = 1e-6;
/** FR22 — each served Δhoma_ir vs. `expected-results.json`'s per-subject delta: a tighter bound than §10.2's general statistic tolerance. */
const DELTA_TOLERANCE = 1e-9;
const P_VALUE_ABS_FLOOR = 1e-9;
const P_VALUE_REL_FACTOR = 1e-4;

function toleranceFor(kind: ValueKind, expected: number): number {
  if (kind === 'n') return 0;
  if (kind === 'delta') return DELTA_TOLERANCE;
  if (kind === 'statistic') return STATISTIC_TOLERANCE;
  return Math.max(P_VALUE_ABS_FLOOR, P_VALUE_REL_FACTOR * Math.abs(expected));
}

/** PURE — within tolerance for its kind (n is exact: tolerance 0). Either side `undefined` -> NaN -> never within. */
export function withinTolerance(value: ComparedValue): boolean {
  if (value.expected === undefined || value.actual === undefined) return false;
  return Math.abs(value.actual - value.expected) <= toleranceFor(value.kind, value.expected);
}

export function compareValue(value: ComparedValue): ValueOutcome {
  return { ...value, match: withinTolerance(value) };
}

export interface Comparison {
  results: ValueOutcome[];
  firstMismatch: ValueOutcome | null;
}

/** Compares every value in order; `firstMismatch` is set once and never overwritten (FR28: stop at the first). */
export function compareAll(values: readonly ComparedValue[]): Comparison {
  const results: ValueOutcome[] = [];
  let firstMismatch: ValueOutcome | null = null;
  for (const value of values) {
    const outcome = compareValue(value);
    results.push(outcome);
    if (!outcome.match && !firstMismatch) firstMismatch = outcome;
  }
  return { results, firstMismatch };
}

export function compareDeltaBySubject(expected: Record<string, number>, actual: Record<string, number | undefined>, idPrefix: string): ComparedValue[] {
  return Object.entries(expected).map(([subjectId, value]) => ({
    id: `${idPrefix}.${subjectId}`,
    kind: 'delta' as const,
    expected: value,
    actual: actual[subjectId],
  }));
}

/**
 * AXI-2904 rework (review round 1, finding 1 — Mann-Whitney orientation, lead instruction
 * 2026-12-06). pingouin reports U for whichever group it reads first; this reduces a U statistic
 * to the orientation-INDEPENDENT value `min(U, n1*n2 - U)` so a served/expected pair compares
 * equal regardless of which group the server called "from" vs. "to". `product` must be the SAME
 * side's own `n1*n2` (never mixed across served/expected) — an undefined/NaN input propagates to
 * NaN, which `withinTolerance` already treats as a mismatch, never a silent pass.
 */
export function normalizedStatistic(value: number | undefined, product: number): number | undefined {
  if (value === undefined || !Number.isFinite(product)) return undefined;
  return Math.min(value, product - value);
}
