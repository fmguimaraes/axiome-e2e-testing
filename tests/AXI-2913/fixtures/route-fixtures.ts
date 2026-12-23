import { mulberry32, normal, partialCorrelation, pearson, toCsv } from './seeded-random';

/**
 * AXI-2945 (epic AXI-2913 — FR117, SI-042). Committed, seeded generators for the questions the
 * route stories (B6–B16, plan steps) made answerable. Each expected value is computed HERE, by
 * brute force over the generated rows or fixed by construction, never by the stats kernel under
 * test: pair counting for Mann–Whitney U, exact counts for proportions and risk differences,
 * a closed-form 3×3 least-squares solve for the ANCOVA arm coefficient, log-factorial sums for
 * the hypergeometric tail, plain products and ratios for the derived columns.
 */

export type Row = Record<string, string | number>;

/** Mann–Whitney U of `a` over `b` by counting pairs (ties count one half). */
export function bruteForceU(a: number[], b: number[]): number {
  let u = 0;
  for (const x of a) for (const y of b) u += x > y ? 1 : x === y ? 0.5 : 0;
  return u;
}

/** Ordinary least squares for y ~ 1 + x1 + x2 by the 3×3 normal equations (Cramer's rule). */
export function ols3(y: number[], x1: number[], x2: number[]): [number, number, number] {
  const cols = [y.map(() => 1), x1, x2];
  const a = cols.map((ci) => cols.map((cj) => ci.reduce((s, v, k) => s + v * cj[k], 0)));
  const b = cols.map((ci) => ci.reduce((s, v, k) => s + v * y[k], 0));
  const det = (m: number[][]) =>
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det(a);
  const solve = (i: number) => det(a.map((row, r) => row.map((v, c) => (c === i ? b[r] : v)))) / d;
  return [solve(0), solve(1), solve(2)];
}

function logFactorial(n: number): number {
  let s = 0;
  for (let i = 2; i <= n; i++) s += Math.log(i);
  return s;
}

/** P(X >= k) for X ~ Hypergeometric(N population, K successes, n draws), by summing the pmf. */
export function hypergeometricUpperTail(N: number, K: number, n: number, k: number): number {
  const lc = (a: number, b: number) => logFactorial(a) - logFactorial(b) - logFactorial(a - b);
  let p = 0;
  for (let i = k; i <= Math.min(K, n); i++) p += Math.exp(lc(K, i) + lc(N - K, n - i) - lc(N, n));
  return p;
}

// ── Trial subjects: arm, treatment, 52-week flare, time to flare, organ flags (C10, C18, C24, C25) ──

export function generateTrialFixture(seed: number) {
  const rand = mulberry32(seed);
  const rows: Row[] = [];
  for (let i = 0; i < 60; i++) {
    const active = i < 30;
    // Flares fixed BY CONSTRUCTION: 6 of 30 on the active arm, 12 of 30 on placebo.
    const flare = active ? i % 5 === 0 : i % 5 === 0 || i % 5 === 1;
    const igg4 = Math.max(10, normal(rand, active ? 180 : 170, 50));
    rows.push({
      subject_id: `T${String(i + 1).padStart(3, '0')}`,
      arm: active ? 'active' : 'placebo',
      sex: i % 3 === 0 ? 'F' : 'M',
      age: 30 + ((i * 7) % 40),
      igg4_serum_baseline: Number(igg4.toFixed(1)),
      organs_involved: 1 + (i % 4),
      relapsed: igg4 > 200 || i % 9 === 0 ? 1 : 0,
      time_to_relapse_days: igg4 > 200 || i % 9 === 0 ? 40 + ((i * 53) % 300) : 365,
      flare_52w: flare ? 'yes' : 'no',
      flare_event: flare ? 1 : 0,
      time_to_flare_days: flare ? (active ? 200 : 60) + ((i * 37) % 120) : 364,
      // Organ-involvement indicators with two planted patterns (C18): subjects 0-29 pancreas +
      // biliary, 30-59 salivary + lacrimal, one cross-over per ten so the classes are not trivial.
      pancreas: (i < 30) !== (i % 10 === 9) ? 'yes' : 'no',
      biliary: (i < 30) !== (i % 10 === 8) ? 'yes' : 'no',
      salivary: (i >= 30) !== (i % 10 === 7) ? 'yes' : 'no',
      lacrimal: (i >= 30) !== (i % 10 === 6) ? 'yes' : 'no',
    });
  }
  const pActive = 6 / 30;
  const pPlacebo = 12 / 30;
  return {
    csv: toCsv(rows),
    rows,
    expected: {
      C24_proportion_active: pActive,
      C24_proportion_placebo: pPlacebo,
      C24_risk_difference: pActive - pPlacebo,
      C24_risk_ratio: pActive / pPlacebo,
    },
  };
}

// ── Trial visits, long format: RI and serum IgG4 at months 0/6/12 (C17, C22, C23) ──

export function generateVisitsFixture(seed: number) {
  const rand = mulberry32(seed);
  const rows: Row[] = [];
  const subjects: Array<{ arm: string; treatment: string; ri0: number; ri6: number }> = [];
  for (let i = 0; i < 40; i++) {
    const active = i % 2 === 0;
    const rituximab = i < 20;
    const ri0 = normal(rand, 8, 1.5);
    const ri6 = ri0 - (rituximab ? 4 : 1.5) - (active ? 1 : 0) + normal(rand, 0, 0.8);
    const igg0 = Math.max(20, normal(rand, 250, 40));
    const values: Array<[string, number, number, number]> = [
      ['M0', 0, ri0, igg0],
      ['M6', 6, ri6, igg0 - (active ? 90 : 20) + normal(rand, 0, 10)],
      ['M12', 12, ri6 - 0.5, igg0 - (active ? 120 : 30) + normal(rand, 0, 10)],
    ];
    for (const [visit, month, ri, igg4] of values) {
      rows.push({
        subject_id: `V${String(i + 1).padStart(3, '0')}`,
        arm: active ? 'active' : 'placebo',
        treatment: rituximab ? 'rituximab' : 'glucocorticoid',
        visit,
        visit_month: month,
        ri: Number(ri.toFixed(3)),
        igg4_serum: Number(igg4.toFixed(1)),
      });
    }
    subjects.push({ arm: active ? 'active' : 'placebo', treatment: rituximab ? 'rituximab' : 'glucocorticoid', ri0: Number(ri0.toFixed(3)), ri6: Number(ri6.toFixed(3)) });
  }
  const change = (s: (typeof subjects)[number]) => s.ri6 - s.ri0;
  const ritux = subjects.filter((s) => s.treatment === 'rituximab').map(change);
  const gluco = subjects.filter((s) => s.treatment === 'glucocorticoid').map(change);
  const u = bruteForceU(ritux, gluco);
  // ANCOVA: RI(M6) ~ 1 + active + RI(M0); the coefficient of `active` is the adjusted arm effect.
  const [, armEffect] = ols3(
    subjects.map((s) => s.ri6),
    subjects.map((s) => (s.arm === 'active' ? 1 : 0)),
    subjects.map((s) => s.ri0),
  );
  return {
    csv: toCsv(rows),
    rows,
    expected: {
      C23_u: u,
      C23_u_complement: ritux.length * gluco.length - u,
      C17_arm_effect: armEffect,
    },
  };
}

// ── Flow panel, wide: 30 populations, the first five shifted between groups (F08); lymphocyte count (F09) ──

export const FLOW_POPULATIONS = Array.from({ length: 30 }, (_, k) => `pop_${String(k + 1).padStart(2, '0')}`);
export const FLOW_SHIFTED = FLOW_POPULATIONS.slice(0, 5);

export function generateFlowPanelFixture(seed: number) {
  const rand = mulberry32(seed);
  const rows: Row[] = [];
  for (let i = 0; i < 40; i++) {
    const disease = i < 20;
    const row: Row = { sample_id: `P${String(i + 1).padStart(3, '0')}`, group: disease ? 'igg4_rd' : 'control' };
    FLOW_POPULATIONS.forEach((pop, k) => {
      const shift = disease && k < 5 ? 12 : 0;
      row[pop] = Number(Math.max(0.1, normal(rand, 10 + shift, 2)).toFixed(3));
    });
    row.pop_01_fraction = Number(((row.pop_01 as number) / 100).toFixed(5));
    row.lymphocytes_per_ul = Math.round(Math.max(300, normal(rand, 1800, 300)));
    row.igg4_serum = Number(Math.max(5, normal(rand, disease ? 220 : 60, 30)).toFixed(1));
    rows.push(row);
  }
  // F09: absolute count per µL = frequency (as a fraction) × lymphocytes per µL, per sample.
  const absolute = rows.map((r) => ({
    sample_id: r.sample_id as string,
    value: (r.pop_01_fraction as number) * (r.lymphocytes_per_ul as number),
  }));
  return { csv: toCsv(rows), rows, expected: { F09_absolute: absolute } };
}

// ── Microbiome counts: 8 taxa, disease vs control, two timepoints per subject (M01-M03, M07, M08, M11) ──

export const TAXA = Array.from({ length: 8 }, (_, k) => `taxon_${String(k + 1).padStart(2, '0')}`);
/** Present (non-zero) in exactly 3 of 48 samples (6.25 %), so a 10 % prevalence floor drops it (M08). */
export const RARE_TAXON = 'taxon_08';

/** Shannon diversity (natural log) of one sample over every declared taxon, by direct summation. */
export function shannonOf(row: Row): number {
  const counts = TAXA.map((taxon) => row[taxon] as number);
  const total = counts.reduce((a, b) => a + b, 0);
  return -counts.filter((c) => c > 0).reduce((h, c) => h + (c / total) * Math.log(c / total), 0);
}

export function generateCountsFixture(seed: number) {
  const rand = mulberry32(seed);
  const rows: Row[] = [];
  for (let i = 0; i < 48; i++) {
    const subject = Math.floor(i / 2);
    const disease = subject < 12;
    const post = i % 2 === 1;
    const row: Row = {
      sample_id: `MB${String(i + 1).padStart(3, '0')}`,
      subject_id: `MS${String(subject + 1).padStart(3, '0')}`,
      group: disease ? 'igg4_rd' : 'control',
      timepoint: post ? 'post' : 'baseline',
      age: 35 + (subject % 30),
    };
    TAXA.forEach((taxon, k) => {
      if (taxon === RARE_TAXON) {
        row[taxon] = i % 16 === 0 ? 40 : 0;
        return;
      }
      // Disease lowers evenness (one taxon dominates) and shifts taxa 1-2; post shifts taxon 3.
      const base = disease && k === 0 ? 900 : 200;
      const shift = (disease && k < 2 ? 150 : 0) + (post && k === 2 ? 250 : 0);
      row[taxon] = Math.round(Math.max(0, normal(rand, base + shift, 40)));
    });
    // IgG4+ and IgG4- fraction abundances of taxon_01 for the coating index (M07).
    row.taxon_01_igg4_pos = Number(Math.max(1, normal(rand, disease ? 60 : 20, 5)).toFixed(2));
    row.taxon_01_igg4_neg = Number(Math.max(1, normal(rand, 40, 5)).toFixed(2));
    row.igg4_serum = Number(Math.max(5, normal(rand, disease ? 220 : 60, 30)).toFixed(1));
    row.gc_dose = Number((disease ? 5 + (subject % 6) * 2 + normal(rand, 0, 1) : Math.max(0, normal(rand, 1, 0.5))).toFixed(2));
    rows.push(row);
  }
  // M09: per-sample Shannon diversity (natural log; a correlation does not depend on the base) over
  // every declared taxon, then its partial correlation with the glucocorticoid dose given age.
  const shannon = rows.map(shannonOf);
  const dose = rows.map((r) => r.gc_dose as number);
  const age = rows.map((r) => r.age as number);
  const m09Partial = partialCorrelation(pearson(shannon, dose), pearson(shannon, age), pearson(dose, age));
  const coating = rows.map((r) => ({
    sample_id: r.sample_id as string,
    value: (r.taxon_01_igg4_pos as number) / (r.taxon_01_igg4_neg as number),
  }));
  const present = rows.filter((r) => (r[RARE_TAXON] as number) > 0).length;
  return {
    csv: toCsv(rows),
    rows,
    expected: { M07_coating: coating, M08_rare_prevalence: present / rows.length, M09_partial_correlation: m09Partial },
  };
}

// ── RNA-seq: DE table + gene-set table (R03); two contrasts' directions for shared genes (R05) ──

export function generateGeneSetFixtures(seed: number) {
  const rand = mulberry32(seed);
  const genes = Array.from({ length: 200 }, (_, k) => `G${String(k + 1).padStart(3, '0')}`);
  // 20 significant genes by construction: G001-G008 (inside the interferon set) and G101-G112.
  const significant = new Set([...genes.slice(0, 8), ...genes.slice(100, 112)]);
  const de: Row[] = genes.map((g) => ({
    gene: g,
    log2fc: Number((significant.has(g) ? 2 + rand() : rand() - 0.5).toFixed(3)),
    significant: significant.has(g) ? 'yes' : 'no',
  }));
  // Interferon set: G001-G010 (8 significant of 10). Two decoy sets with 1 of 10 each.
  const sets: Row[] = [
    ...genes.slice(0, 10).map((g) => ({ pathway: 'INTERFERON_RESPONSE', gene_id: g })),
    ...genes.slice(50, 59).concat(genes[100]).map((g) => ({ pathway: 'DECOY_A', gene_id: g })),
    ...genes.slice(150, 159).concat(genes[101]).map((g) => ({ pathway: 'DECOY_B', gene_id: g })),
  ];
  // Contrast directions (R05): 60 shared genes, 45 agree, 15 disagree, by construction.
  const contrastA: Row[] = [];
  const contrastB: Row[] = [];
  for (let k = 0; k < 60; k++) {
    const up = k % 2 === 0;
    const agree = k < 45;
    contrastA.push({ gene: genes[k], direction_a: up ? 'up' : 'down' });
    contrastB.push({ gene: genes[k], direction_b: agree === up ? 'up' : 'down' });
  }
  return {
    deCsv: toCsv(de),
    setsCsv: toCsv(sets),
    contrastACsv: toCsv(contrastA),
    contrastBCsv: toCsv(contrastB),
    expected: {
      R03_interferon_p: hypergeometricUpperTail(200, 20, 10, 8),
      // Cross-count cells (direction A, direction B): agree k<45 split 23 up / 22 down; the 15
      // disagreeing genes (k 45-59) split 7 up-then-down and 8 down-then-up.
      R05_cells: { up_up: 23, down_down: 22, up_down: 7, down_up: 8 },
    },
  };
}
