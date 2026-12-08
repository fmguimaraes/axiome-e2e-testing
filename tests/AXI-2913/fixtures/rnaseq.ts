import { mulberry32, normal, toCsv } from './seeded-random';

/**
 * AXI-2945 (epic AXI-2913 — FR117, SI-042). Committed, seeded generator for the
 * "rnaseq" input type (DE tables, gene-set tables, raw-count matrices).
 * Expected values are brute-force counts over the generated rows.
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
}

export function generateRnaseqFixture(seed: number): RnaseqFixture {
  const rand = mulberry32(seed);
  const n = 200;
  const rows: RnaseqRow[] = [];
  // Exactly 20 genes are built as significant DE hits (q < 0.05), by construction, for a known count target.
  for (let i = 0; i < n; i++) {
    const isHit = i < 20;
    const log2fc = isHit ? (rand() < 0.5 ? 1 : -1) * (1.5 + rand()) : normal(rand, 0, 0.3);
    const q = isHit ? rand() * 0.04 : 0.1 + rand() * 0.9;
    rows.push({
      gene_id: `GENE${String(i + 1).padStart(4, '0')}`,
      log2fc: Number(log2fc.toFixed(3)),
      p_value: Number((q * 0.5).toFixed(5)),
      q_value: Number(q.toFixed(4)),
      set_id: i < 20 ? 'SET_A' : i < 40 ? 'SET_B' : 'SET_C',
    });
  }

  const hitCount = rows.filter((r) => r.q_value < 0.05).length; // = 20, by construction
  const topNByFc = [...rows].sort((a, b) => Math.abs(b.log2fc) - Math.abs(a.log2fc)).slice(0, 10).map((r) => r.gene_id);

  return {
    csv: toCsv(rows as unknown as Array<Record<string, unknown>>),
    rows,
    expected: {
      R01_hit_count: hitCount,
      R02_top10: topNByFc,
      R04_qc_total_genes: n,
    },
    tolerance: {
      R01_hit_count: 0, // exact by construction
    },
  };
}
