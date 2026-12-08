import { mulberry32, normal, toCsv } from './seeded-random';

/**
 * AXI-2945 (epic AXI-2913 — FR117, SI-042). Committed, seeded generator for the
 * "microbiome" input type (count/coating tables). Expected values are
 * brute-force counts/means over the generated rows.
 */

export interface MicrobiomeRow {
  sample_id: string;
  group: 'disease' | 'control';
  taxon_a_coating_pct: number;
  taxon_b_coating_pct: number;
  reads_total: number;
  stratify_batch: 'b1' | 'b2';
}

export interface MicrobiomeFixture {
  csv: string;
  rows: MicrobiomeRow[];
  expected: Record<string, unknown>;
  tolerance: Record<string, number>;
}

export function generateMicrobiomeFixture(seed: number): MicrobiomeFixture {
  const rand = mulberry32(seed);
  const n = 30; // 15 disease, 15 control
  const rows: MicrobiomeRow[] = [];
  for (let i = 0; i < n; i++) {
    const group: MicrobiomeRow['group'] = i < n / 2 ? 'disease' : 'control';
    rows.push({
      sample_id: `MB${String(i + 1).padStart(3, '0')}`,
      group,
      taxon_a_coating_pct: Number(Math.max(0, normal(rand, group === 'disease' ? 40 : 12, 7)).toFixed(2)),
      taxon_b_coating_pct: Number(Math.max(0, normal(rand, 10, 3)).toFixed(2)),
      reads_total: Math.round(Math.max(1000, normal(rand, 50000, 8000))),
      stratify_batch: i % 2 === 0 ? 'b1' : 'b2',
    });
  }

  const disease = rows.filter((r) => r.group === 'disease').map((r) => r.taxon_a_coating_pct);
  const control = rows.filter((r) => r.group === 'control').map((r) => r.taxon_a_coating_pct);
  const diseaseMean = disease.reduce((a, b) => a + b, 0) / disease.length;
  const controlMean = control.reduce((a, b) => a + b, 0) / control.length;

  const batchGroups = (['b1', 'b2'] as const).map((b) => rows.filter((r) => r.stratify_batch === b).map((r) => r.taxon_a_coating_pct));
  const batchMeans = batchGroups.map((g) => g.reduce((a, b) => a + b, 0) / g.length);

  return {
    csv: toCsv(rows as unknown as Array<Record<string, unknown>>),
    rows,
    expected: {
      M04_group_means: [diseaseMean, controlMean],
      M05_batch_means: batchMeans,
      M06_matrix_taxa: ['taxon_a_coating_pct', 'taxon_b_coating_pct'],
      M12_matrix_taxa: ['taxon_a_coating_pct', 'taxon_b_coating_pct'],
    },
    tolerance: {
      M04_group_means: 8,
    },
  };
}
