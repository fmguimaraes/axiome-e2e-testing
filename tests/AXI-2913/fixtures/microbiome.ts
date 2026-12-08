import { mulberry32, normal, toCsv, pearson } from './seeded-random';
import type { ExpectedCell } from '../harness/guided-flow';

/**
 * AXI-2945 (epic AXI-2913 — FR117, SI-042). Committed, seeded generator for the
 * "microbiome" input type (count/coating tables). Expected values are
 * brute-force counts/means/correlations over the generated rows. AXI-2945
 * bounce round 1 (B3): M04/M05/M06/M12 are vector-output questions, each
 * compared against the run's real result rows — never `toBeDefined()`.
 */

const TAXA = ['taxon_a', 'taxon_b', 'taxon_c'] as const;

export interface MicrobiomeRow {
  sample_id: string;
  group: 'disease' | 'control';
  taxon_a_coating_pct: number;
  taxon_b_coating_pct: number;
  taxon_c_coating_pct: number;
  igg4_serum: number;
  reads_total: number;
}

export interface MicrobiomeFixture {
  csv: string;
  rows: MicrobiomeRow[];
  expected: Record<string, unknown>;
  tolerance: Record<string, number>;
  cells: Record<string, ExpectedCell[]>;
}

export function generateMicrobiomeFixture(seed: number): MicrobiomeFixture {
  const rand = mulberry32(seed);
  const n = 30; // 15 disease, 15 control
  const rows: MicrobiomeRow[] = [];
  for (let i = 0; i < n; i++) {
    const group: MicrobiomeRow['group'] = i < n / 2 ? 'disease' : 'control';
    const igg4Serum = Math.max(2, normal(rand, group === 'disease' ? 180 : 60, 40));
    // taxon_a's coating carries a real signal from serum IgG4 (M06/M12); taxon_b/c do not.
    rows.push({
      sample_id: `MB${String(i + 1).padStart(3, '0')}`,
      group,
      taxon_a_coating_pct: Number(Math.max(0, 0.15 * igg4Serum + normal(rand, 5, 4)).toFixed(2)),
      taxon_b_coating_pct: Number(Math.max(0, normal(rand, 10, 3)).toFixed(2)),
      taxon_c_coating_pct: Number(Math.max(0, normal(rand, 8, 3)).toFixed(2)),
      igg4_serum: Number(igg4Serum.toFixed(1)),
      reads_total: Math.round(Math.max(1000, normal(rand, 50000, 8000))),
    });
  }

  const byGroup = (taxon: typeof TAXA[number], group: MicrobiomeRow['group']) =>
    rows.filter((r) => r.group === group).map((r) => r[`${taxon}_coating_pct` as const]);
  const meanOf = (vals: number[]) => vals.reduce((a, b) => a + b, 0) / vals.length;

  const m04Means = { disease: meanOf(byGroup('taxon_a', 'disease')), control: meanOf(byGroup('taxon_a', 'control')) };

  const m05Cells: ExpectedCell[] = (['taxon_a', 'taxon_b'] as const).flatMap((t) =>
    (['disease', 'control'] as const).map((g): ExpectedCell => ({
      label: `M05 ${t} ${g} mean`,
      matchKeys: { taxon: t, group: g },
      valueKey: 'mean',
      expected: meanOf(byGroup(t, g)),
    })),
  );

  const correlationFor = (taxon: typeof TAXA[number]) => pearson(rows.map((r) => r[`${taxon}_coating_pct` as const]), rows.map((r) => r.igg4_serum));

  return {
    csv: toCsv(rows as unknown as Array<Record<string, unknown>>),
    rows,
    expected: {},
    tolerance: { group_mean: 10, correlation: 0.25 },
    cells: {
      M04: (['disease', 'control'] as const).map((g): ExpectedCell => ({
        label: `M04 ${g} mean`,
        matchKeys: { group: g },
        valueKey: 'mean',
        expected: m04Means[g],
      })),
      M05: m05Cells,
      M06: (['taxon_a', 'taxon_b'] as const).map((t): ExpectedCell => ({
        label: `M06 ${t} correlation`,
        matchKeys: { taxon: t },
        valueKey: 'r',
        expected: correlationFor(t),
      })),
      M12: TAXA.map((t): ExpectedCell => ({
        label: `M12 ${t} correlation`,
        matchKeys: { taxon: t },
        valueKey: 'r',
        expected: correlationFor(t),
      })),
    },
  };
}
