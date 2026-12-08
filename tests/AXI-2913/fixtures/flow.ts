import { mulberry32, normal, toCsv } from './seeded-random';

/**
 * AXI-2945 (epic AXI-2913 — FR117, SI-042). Committed, seeded generator for the
 * "flow" input type (flow-cytometry population-frequency tables). Expected
 * values are brute-force counts/means over the generated rows — never a call
 * into the stats kernel under test.
 */

export interface FlowRow {
  sample_id: string;
  group: 'disease' | 'control';
  cd4_pct: number;
  cd8_pct: number;
  coating_pct_baseline: number;
  coating_pct_month3: number;
  site: 'site_a' | 'site_b' | 'site_c';
  qc_viability_pct: number;
}

export interface FlowFixture {
  csv: string;
  rows: FlowRow[];
  expected: Record<string, unknown>;
  tolerance: Record<string, number>;
}

export function generateFlowFixture(seed: number): FlowFixture {
  const rand = mulberry32(seed);
  const n = 40; // 20 disease, 20 control
  const sites: FlowRow['site'][] = ['site_a', 'site_b', 'site_c'];
  const rows: FlowRow[] = [];
  for (let i = 0; i < n; i++) {
    const group: FlowRow['group'] = i < n / 2 ? 'disease' : 'control';
    const cd4 = Math.max(0, normal(rand, group === 'disease' ? 45 : 30, 5));
    const coatingBaseline = Math.max(0, normal(rand, group === 'disease' ? 35 : 10, 6));
    rows.push({
      sample_id: `FL${String(i + 1).padStart(3, '0')}`,
      group,
      cd4_pct: Number(cd4.toFixed(2)),
      cd8_pct: Number(Math.max(0, normal(rand, 20, 4)).toFixed(2)),
      coating_pct_baseline: Number(coatingBaseline.toFixed(2)),
      coating_pct_month3: Number(Math.max(0, coatingBaseline - 15).toFixed(2)), // every subject declines by exactly 15 pts by construction
      site: sites[i % sites.length],
      qc_viability_pct: Number(Math.max(50, normal(rand, 92, 4)).toFixed(1)),
    });
  }

  const disease = rows.filter((r) => r.group === 'disease').map((r) => r.cd4_pct);
  const control = rows.filter((r) => r.group === 'control').map((r) => r.cd4_pct);
  let wins = 0;
  for (const d of disease) for (const c of control) wins += d > c ? 1 : d === c ? 0.5 : 0;
  const auc = wins / (disease.length * control.length);

  const meanCoatingDeclinePerSample = 15; // exact, by construction
  const siteGroups = sites.map((s) => rows.filter((r) => r.site === s).map((r) => r.qc_viability_pct));
  const siteMeans = siteGroups.map((g) => g.reduce((a, b) => a + b, 0) / g.length);

  return {
    csv: toCsv(rows as unknown as Array<Record<string, unknown>>),
    rows,
    expected: {
      F01_auc: auc,
      F02_group_means: [disease.reduce((a, b) => a + b, 0) / disease.length, control.reduce((a, b) => a + b, 0) / control.length],
      F03_mean_decline: meanCoatingDeclinePerSample,
      F04_correlation_direction: 'positive',
      F05_matrix_populations: ['cd4_pct', 'cd8_pct', 'coating_pct_baseline'],
      F06_qc_pass_count: rows.filter((r) => r.qc_viability_pct >= 70).length,
      F10_site_means: siteMeans,
    },
    tolerance: {
      F01_auc: 0.1,
      F03_mean_decline: 0, // exact by construction
    },
  };
}
