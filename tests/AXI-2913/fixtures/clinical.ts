import { mulberry32, normal, toCsv, pearson, spearman, partialCorrelation, median, iqr } from './seeded-random';
import type { ExpectedCell } from './oracles';

/**
 * AXI-2945 (epic AXI-2913 — FR117, SI-042). Committed, seeded generator for the
 * "clinical" input type (one row per subject or visit) — IgG4-RD vs disease
 * mimickers, serum IgG4, Responder Index, organ involvement, relapse.
 *
 * Every `expected*` value is computed INDEPENDENTLY of the stats kernel under
 * test — a brute-force count/ratio/correlation over the generated rows
 * (`seeded-random.ts`'s `pearson`/`spearman`/`partialCorrelation`/`median`/
 * `iqr`, none of them calling the production stats library), or an exact
 * value fixed BY CONSTRUCTION. AXI-2945 bounce round 1 (B2): every scalar
 * oracle below now asserts the quantity its OWN chain actually computes,
 * using the variables the question names, not a reused unrelated field.
 */

export interface ClinicalRow {
  subject_id: string;
  group: 'igg4_rd' | 'mimicker';
  phenotype_group: 'pancreato_hepato_biliary' | 'retroperitoneal_aortic' | 'head_neck_limited' | 'mikulicz_systemic' | '';
  igg4_serum_baseline: number;
  igg4_serum_month6: number | null;
  igg4_serum_month12: number | null;
  below_lloq_baseline: 0 | 1;
  responder_index_baseline: number;
  responder_index_month6: number;
  plasmablast_count: number;
  complement_c3: number;
  kidney_involved: 0 | 1;
  /** AXI-3194: the same flag as a two-level label, so the T1 route can bind it as its grouping column (no random draw). */
  kidney_involvement: 'involved' | 'not_involved';
  organs_involved: number;
  relapsed: 0 | 1;
  time_to_relapse_days: number;
  age: number;
  sex: 'M' | 'F';
}

export interface ClinicalFixture {
  csv: string;
  rows: ClinicalRow[];
  expected: Record<string, unknown>;
  tolerance: Record<string, number>;
  /** Vector-output cells for the Y questions whose chain returns a result table (B3). */
  cells: Record<string, ExpectedCell[]>;
}

/** Brute-force AUC (= Mann–Whitney U / (n1·n2)), counting pairs directly — no stats library. */
function bruteForceAuc(positive: number[], negative: number[]): number {
  let wins = 0;
  for (const p of positive) for (const n of negative) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (positive.length * negative.length);
}

const LLOQ_MGDL = 8;
const PHENOTYPES: ClinicalRow['phenotype_group'][] = [
  'pancreato_hepato_biliary', 'retroperitoneal_aortic', 'head_neck_limited', 'mikulicz_systemic',
];
/** Fixed, well-separated phenotype means (C02) so the four-group difference is unambiguous. */
const PHENOTYPE_MEANS = [260, 150, 220, 190];

export function generateClinicalFixture(seed: number): ClinicalFixture {
  const rand = mulberry32(seed);
  const n = 60; // 30 IgG4-RD, 30 mimicker — balanced by construction
  const rows: ClinicalRow[] = [];
  for (let i = 0; i < n; i++) {
    const group: ClinicalRow['group'] = i < n / 2 ? 'igg4_rd' : 'mimicker';
    const isIgg4Rd = group === 'igg4_rd';
    const phenotypeIdx = isIgg4Rd ? i % PHENOTYPES.length : -1;
    const phenotypeMean = isIgg4Rd ? PHENOTYPE_MEANS[phenotypeIdx] : 60;
    let baseline = Math.max(2, normal(rand, phenotypeMean, 15));
    // Exactly 3 mimicker subjects (indices 30,31,32) are forced below the assay LLOQ, by construction.
    const belowLloq = !isIgg4Rd && i < 33 && i >= 30 ? 1 : 0;
    if (belowLloq) baseline = LLOQ_MGDL - 1 - (i - 30); // 4, 3, 2 — distinct, all < LLOQ
    const month6 = isIgg4Rd ? Math.max(5, baseline - 90) : Math.max(5, baseline - 5);
    // Month-6 and month-12 visits are missing for a known subset, so subject coverage (C20) is exact.
    const hasMonth6 = i % 10 !== 0; // 6 of 60 missing month-6
    const hasMonth12 = i % 7 !== 0; // 8 of 60 missing month-12 (some overlap with missing month-6)
    const riBaseline = normal(rand, 6, 1.2);
    const riMonth6 = isIgg4Rd && i < 12 ? riBaseline - (2 + rand() * 1.5) : riBaseline - rand() * 1.5;
    // Plasmablast count carries a real signal from BOTH RI and serum IgG4, so the raw and
    // partial correlations (C04) are genuinely different quantities, not both ~0.
    const plasmablastCount = Math.max(0, 50 + 8 * riBaseline + 0.3 * baseline + normal(rand, 0, 20));
    const kidneyInvolved = isIgg4Rd && i < 10 ? 1 : 0;
    const complementC3 = Math.max(10, normal(rand, kidneyInvolved ? 60 : 110, 12));
    const organs = isIgg4Rd ? 1 + Math.floor(rand() * 4) : Math.floor(rand() * 2);
    const relapsed = isIgg4Rd && baseline > 150 ? (rand() < 0.6 ? 1 : 0) : rand() < 0.1 ? 1 : 0;
    rows.push({
      subject_id: `S${String(i + 1).padStart(3, '0')}`,
      group,
      phenotype_group: isIgg4Rd ? PHENOTYPES[phenotypeIdx] : '',
      igg4_serum_baseline: Number(baseline.toFixed(1)),
      igg4_serum_month6: hasMonth6 ? Number(month6.toFixed(1)) : null,
      igg4_serum_month12: hasMonth12 ? Number((month6 - 5).toFixed(1)) : null,
      below_lloq_baseline: belowLloq,
      responder_index_baseline: Number(riBaseline.toFixed(2)),
      responder_index_month6: Number(riMonth6.toFixed(2)),
      plasmablast_count: Number(plasmablastCount.toFixed(1)),
      complement_c3: Number(complementC3.toFixed(1)),
      kidney_involved: kidneyInvolved as 0 | 1,
      kidney_involvement: kidneyInvolved ? 'involved' : 'not_involved',
      organs_involved: organs,
      relapsed: relapsed as 0 | 1,
      time_to_relapse_days: relapsed ? 30 + Math.floor(rand() * 300) : 365,
      age: 20 + Math.floor(rand() * 50),
      sex: rand() < 0.5 ? 'M' : 'F',
    });
  }

  const igg4rd = rows.filter((r) => r.group === 'igg4_rd');
  const mimicker = rows.filter((r) => r.group === 'mimicker');

  // C01 / C15: AUC via brute-force pairwise counting.
  const aucIgg4 = bruteForceAuc(igg4rd.map((r) => r.igg4_serum_baseline), mimicker.map((r) => r.igg4_serum_baseline));
  const notInvolvedC3 = igg4rd.filter((r) => r.kidney_involved === 0).map((r) => r.complement_c3);
  const involvedC3 = igg4rd.filter((r) => r.kidney_involved === 1).map((r) => r.complement_c3);
  const aucC3KidneyLower = bruteForceAuc(notInvolvedC3, involvedC3);

  // C02: per-phenotype-group mean of baseline IgG4, within the IgG4-RD arm.
  const phenotypeMeans = PHENOTYPES.map((p) => {
    const vals = igg4rd.filter((r) => r.phenotype_group === p).map((r) => r.igg4_serum_baseline);
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  });

  // C03: Spearman(baseline IgG4, RI baseline) within IgG4-RD arm — computed independently.
  const c03Spearman = spearman(igg4rd.map((r) => r.igg4_serum_baseline), igg4rd.map((r) => r.responder_index_baseline));

  // C04: partial correlation of (plasmablast, RI) controlling for serum IgG4 — three pairwise
  // Pearson r's computed independently, combined by the standard partial-correlation formula.
  const plasma = igg4rd.map((r) => r.plasmablast_count);
  const ri = igg4rd.map((r) => r.responder_index_baseline);
  const igg4 = igg4rd.map((r) => r.igg4_serum_baseline);
  const rPlasmaRi = pearson(plasma, ri);
  const rPlasmaIgg4 = pearson(plasma, igg4);
  const rRiIgg4 = pearson(ri, igg4);
  const c04Partial = partialCorrelation(rPlasmaRi, rPlasmaIgg4, rRiIgg4);

  // C07: mean paired decline, baseline to month 6, within IgG4-RD arm.
  const c07MeanDecline = igg4rd.reduce((a, r) => a + (r.igg4_serum_baseline - (r.igg4_serum_month6 ?? r.igg4_serum_baseline)), 0) / igg4rd.length;

  // C19: median and IQR of baseline IgG4 per disease group.
  const c19 = {
    igg4_rd: { median: median(igg4rd.map((r) => r.igg4_serum_baseline)), iqr: iqr(igg4rd.map((r) => r.igg4_serum_baseline)) },
    mimicker: { median: median(mimicker.map((r) => r.igg4_serum_baseline)), iqr: iqr(mimicker.map((r) => r.igg4_serum_baseline)) },
  };

  // C20: subjects with ALL THREE visits present (baseline is never null by construction).
  const c20AllThreeVisits = rows.filter((r) => r.igg4_serum_baseline != null && r.igg4_serum_month6 != null && r.igg4_serum_month12 != null).length;

  // C26: below-LLOQ baseline count, per group (exact by construction: 0 for igg4_rd, 3 for mimicker).
  const c26BelowLloq = { igg4_rd: igg4rd.filter((r) => r.below_lloq_baseline).length, mimicker: mimicker.filter((r) => r.below_lloq_baseline).length };

  return {
    csv: toCsv(rows as unknown as Array<Record<string, unknown>>),
    rows,
    expected: {
      C01_auc: aucIgg4,
      C03_spearman: c03Spearman,
      C04_partial_correlation: c04Partial,
      C07_mean_decline: c07MeanDecline,
      C15_auc: aucC3KidneyLower,
      C20_all_three_visits: c20AllThreeVisits,
    },
    tolerance: {
      C01_auc: 0.1,
      C03_spearman: 0.25,
      C04_partial_correlation: 0.3,
      C07_mean_decline: 15,
      C15_auc: 0.12,
      C20_all_three_visits: 0,
      C02_phenotype_mean: 20,
      C19_stat: 20,
      C26_count: 0,
    },
    cells: {
      C02: PHENOTYPES.map((p, i): ExpectedCell => ({
        label: `C02 ${p} mean`,
        matchKeys: { group: p },
        valueKey: 'mean',
        expected: phenotypeMeans[i],
      })),
      C19: (['igg4_rd', 'mimicker'] as const).flatMap((g): ExpectedCell[] => [
        { label: `C19 ${g} median`, matchKeys: { group: g }, valueKey: 'median', expected: c19[g].median },
        { label: `C19 ${g} iqr`, matchKeys: { group: g }, valueKey: 'iqr', expected: c19[g].iqr },
      ]),
      C26: (['igg4_rd', 'mimicker'] as const).map((g): ExpectedCell => ({
        label: `C26 ${g} below-LLOQ count`,
        matchKeys: { group: g },
        valueKey: 'below_lloq_count',
        expected: c26BelowLloq[g],
      })),
    },
  };
}
