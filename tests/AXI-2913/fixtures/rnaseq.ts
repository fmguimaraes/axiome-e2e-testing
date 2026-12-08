import { mulberry32, normal, toCsv } from './seeded-random';
import type { ExpectedCell } from '../harness/guided-flow';

/**
 * AXI-2945 (epic AXI-2913 — FR117, SI-042). Committed, seeded generator for the
 * "rnaseq" input type (DE tables, gene-set tables, raw-count matrices).
 * Expected values are brute-force counts over the generated rows. AXI-2945
 * bounce round 1 (B2): R02 now asserts the TOP-20 UP-REGULATED SIGNIFICANT
 * genes the question actually names, not an unfiltered top-10-by-magnitude
 * list; it is a vector output and is compared against the run's real rows.
 */

export interface RnaseqRow {
  gene_id: string;
  log2fc: number;
  p_value: number;
  q_value: number;
  set_id: string;
}

export interface RnaseqFixture {
  csv: string;
  rows: RnaseqRow[];
  expected: Record<string, unknown>;
  tolerance: Record<string, number>;
  cells: Record<string, ExpectedCell[]>;
}

export function generateRnaseqFixture(seed: number): RnaseqFixture {
  const rand = mulberry32(seed);
  const n = 200;
  const rows: RnaseqRow[] = [];
  // Exactly 24 genes are significant hits (q < 0.05 & |log2FC| >= 1): genes 0..19 are
  // UP-regulated with STRICTLY DESCENDING |log2fc| (so "top 20 up" has one deterministic
  // order), genes 20..23 are DOWN-regulated significant hits.
  for (let i = 0; i < n; i++) {
    const isUpHit = i < 20;
    const isDownHit = i >= 20 && i < 24;
    let log2fc: number;
    if (isUpHit) log2fc = 5 - i * 0.2; // 5.0, 4.8, ..., 1.2 — strictly descending, all >= 1
    else if (isDownHit) log2fc = -(1.5 + (i - 20) * 0.1); // -1.5, -1.6, -1.7, -1.8
    else log2fc = normal(rand, 0, 0.3);
    const q = isUpHit || isDownHit ? rand() * 0.04 : 0.1 + rand() * 0.9;
    rows.push({
      gene_id: `GENE${String(i + 1).padStart(4, '0')}`,
      log2fc: Number(log2fc.toFixed(3)),
      p_value: Number((q * 0.5).toFixed(5)),
      q_value: Number(q.toFixed(4)),
      set_id: i < 20 ? 'SET_A' : i < 40 ? 'SET_B' : 'SET_C',
    });
  }

  const significantHits = rows.filter((r) => r.q_value < 0.05 && Math.abs(r.log2fc) >= 1);
  const top20Up = significantHits
    .filter((r) => r.log2fc > 0)
    .sort((a, b) => b.log2fc - a.log2fc)
    .slice(0, 20);

  return {
    csv: toCsv(rows as unknown as Array<Record<string, unknown>>),
    rows,
    expected: {
      R01_hit_count: significantHits.length, // = 24, by construction
      R04_qc_total_genes: n,
    },
    tolerance: {
      R01_hit_count: 0, // exact by construction
      R04_qc_total_genes: 0, // exact by construction
      R02_log2fc: 0.05,
    },
    cells: {
      R02: top20Up.map((r, rank): ExpectedCell => ({
        label: `R02 rank ${rank + 1}`,
        matchKeys: { gene_id: r.gene_id },
        valueKey: 'log2fc',
        expected: r.log2fc,
      })),
    },
  };
}
