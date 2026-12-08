import { mulberry32, normal, toCsv, pearson } from './seeded-random';
import type { ExpectedCell } from '../harness/guided-flow';

/**
 * AXI-2945 (epic AXI-2913 — FR117, SI-042). Committed, seeded generator for the
 * "flow" input type (flow-cytometry population-frequency tables). Expected
 * values are brute-force counts/means/correlations over the generated rows —
 * never a call into the stats kernel under test. AXI-2945 bounce round 1
 * (B2/B3): every column below is the one the question actually names
 * (plasmablast, CD4 CTL, Tfh2 — not an interchangeable stand-in), and every
 * vector-output question is asserted against the run's real result rows.
 */

const POPULATION_COUNT = 12;
const CLINICAL_VAR_COUNT = 4;
const SITES = ['site_a', 'site_b', 'site_c'] as const;
const GROUPS = ['control', 'inactive', 'active'] as const;

export interface FlowRow {
  sample_id: string;
  group: typeof GROUPS[number];
  site: typeof SITES[number];
  plasmablast_pct_baseline: number;
  plasmablast_pct_month3: number;
  cd4_ctl_pct: number;
  tfh2_pct: number;
  igg4_serum: number;
  parent_event_count: number;
  /** `pop_0`..`pop_11` (F05's 12 populations) and `clin_0`..`clin_3` (F05's 4 clinical
   *  variables) are added dynamically below — read generically, never typed per-name. */
  [dynamicColumn: string]: number | string;
}

export interface FlowFixture {
  csv: string;
  rows: FlowRow[];
  expected: Record<string, unknown>;
  tolerance: Record<string, number>;
  cells: Record<string, ExpectedCell[]>;
}

function bruteForceAuc(positive: number[], negative: number[]): number {
  let wins = 0;
  for (const p of positive) for (const n of negative) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (positive.length * negative.length);
}

export function generateFlowFixture(seed: number): FlowFixture {
  const rand = mulberry32(seed);
  const n = 45; // 15 control, 15 inactive, 15 active
  const rows: FlowRow[] = [];
  for (let i = 0; i < n; i++) {
    const group = GROUPS[Math.floor(i / 15)];
    const plasmablastBaseline = Math.max(0, normal(rand, group === 'active' ? 8 : group === 'inactive' ? 3 : 1, 1.5));
    const cd4Ctl = Math.max(0, normal(rand, group === 'active' ? 45 : group === 'inactive' ? 32 : 20, 5));
    const igg4Serum = Math.max(2, normal(rand, 150, 50));
    // Tfh2 carries a real signal from serum IgG4 so F04's correlation is genuine, not noise.
    const tfh2 = Math.max(0, 0.02 * igg4Serum + normal(rand, 5, 2));
    const row: FlowRow = {
      sample_id: `FL${String(i + 1).padStart(3, '0')}`,
      group,
      site: SITES[i % SITES.length],
      plasmablast_pct_baseline: Number(plasmablastBaseline.toFixed(3)),
      plasmablast_pct_month3: Number(Math.max(0, plasmablastBaseline - 4).toFixed(3)), // exact decline of 4 pts by construction
      cd4_ctl_pct: Number(cd4Ctl.toFixed(2)),
      tfh2_pct: Number(tfh2.toFixed(2)),
      igg4_serum: Number(igg4Serum.toFixed(1)),
      // Site B is deliberately under-powered (parent_event_count < 100) for F06's admissibility check.
      parent_event_count: Math.round(Math.max(20, normal(rand, SITES[i % SITES.length] === 'site_b' ? 70 : 250, 40))),
    };
    for (let p = 0; p < POPULATION_COUNT; p++) row[`pop_${p}`] = Number(Math.max(0, normal(rand, 10 + p, 3)).toFixed(2));
    for (let c = 0; c < CLINICAL_VAR_COUNT; c++) row[`clin_${c}`] = Number(normal(rand, 50 + c * 10, 10).toFixed(2));
    rows.push(row);
  }

  const active = rows.filter((r) => r.group === 'active').map((r) => r.plasmablast_pct_baseline);
  const control = rows.filter((r) => r.group === 'control').map((r) => r.plasmablast_pct_baseline);
  const auc = bruteForceAuc(active, control);

  const groupMeans = GROUPS.map((g) => {
    const vals = rows.filter((r) => r.group === g).map((r) => r.cd4_ctl_pct);
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  });

  const meanDecline = rows.reduce((a, r) => a + (r.plasmablast_pct_baseline - r.plasmablast_pct_month3), 0) / rows.length;

  const correlationDirectionIgg4 = pearson(rows.map((r) => r.tfh2_pct), rows.map((r) => r.igg4_serum));

  const matrixCells: ExpectedCell[] = [];
  for (let p = 0; p < POPULATION_COUNT; p++) {
    for (let c = 0; c < CLINICAL_VAR_COUNT; c++) {
      const r = pearson(rows.map((row) => row[`pop_${p}`] as number), rows.map((row) => row[`clin_${c}`] as number));
      matrixCells.push({ label: `F05 pop_${p}×clin_${c}`, matchKeys: { population: `pop_${p}`, variable: `clin_${c}` }, valueKey: 'r', expected: r });
    }
  }

  const admissibleCount = rows.filter((r) => r.parent_event_count >= 100).length;

  const siteMeans = SITES.map((s) => {
    const vals = rows.filter((r) => r.site === s).map((r) => r.cd4_ctl_pct);
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  });

  return {
    csv: toCsv(rows as unknown as Array<Record<string, unknown>>),
    rows,
    expected: {
      F01_auc: auc,
      F03_mean_decline: meanDecline,
      F04_correlation: correlationDirectionIgg4,
      F06_admissible_count: admissibleCount,
    },
    tolerance: {
      F01_auc: 0.1,
      F03_mean_decline: 0.1, // a float mean (control-arm clamping makes the per-subject decline non-constant); small tolerance absorbs kernel/JS rounding, never a zero-tolerance float compare
      F04_correlation: 0.25,
      F06_admissible_count: 0,
      group_mean: 8,
      matrix_cell: 0.3,
      site_mean: 8,
    },
    cells: {
      F02: GROUPS.map((g, i): ExpectedCell => ({ label: `F02 ${g} CD4-CTL mean`, matchKeys: { group: g }, valueKey: 'mean', expected: groupMeans[i] })),
      F05: matrixCells,
      F10: SITES.map((s, i): ExpectedCell => ({ label: `F10 ${s} mean`, matchKeys: { site: s }, valueKey: 'mean', expected: siteMeans[i] })),
    },
  };
}
