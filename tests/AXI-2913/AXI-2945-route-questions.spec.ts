import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import type { AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { requireThrowawayStack } from './harness/fixture-governance';
import {
  allNodesRan,
  assertRecordedTransport,
  ingestAndAnchor,
  missingDerived,
  rowsCarry,
  rowsMention,
  rowsOf,
  runTemplateQuestion,
  type TemplateRun,
} from './harness/template-question';
import { generateClinicalFixture } from './fixtures/clinical';
import {
  bruteForceU,
  generateCountsFixture,
  generateFlowPanelFixture,
  generateGeneSetFixtures,
  generateTrialFixture,
  generateVisitsFixture,
  RARE_TAXON,
  shannonOf,
  TAXA,
} from './fixtures/route-fixtures';
import { median } from './fixtures/seeded-random';

/**
 * AXI-2945 (epic AXI-2913 — FR115, FR116, FR117, FR118, AC5; @SI-042). The acceptance questions
 * whose blocking area has LANDED since the authoring wave: each was a `test.fixme` naming its
 * route story and is now a real scenario on that route (B6 Survival, B8 Diagnostic accuracy, B9
 * Microbiome community, B10 Two categorical, B13 Gene-set enrichment, B14/B15/B16 change,
 * trajectory and join, and AXI-2943's derive / latent-class plan steps).
 *
 * Every scenario drives the guided flow over the API (`harness/template-question.ts`: recorded
 * question reading → template match → compile → governed run → result page), asserts the
 * operations that ran, and checks the answer against an oracle the fixture computed by brute
 * force (`fixtures/route-fixtures.ts`). A result column's NAME is not assumed: `rowsCarry` looks
 * for the expected number in any numeric cell; a derived column is read by the name the scenario
 * itself declared.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2945-Rule-Catalogue-Acceptance-Suite.md`.
 * Run (AXI-3194): the whole suite runs on the isolated throwaway stack via
 * `stacks/axi2913-acceptance/run.sh`. Carriers are served through the D15 gate (`serveCarriers`),
 * never a hand-set `E2E_ALLOW_SEED_APPROVAL`; while D15 is pending each scenario is fixme with its
 * BLOCKED-on-D15 reason. The backend must be on the recorded LLM transport (`assertRecordedTransport`).
 */

const TAGS = { tag: ['@SI-042', '@SI-045', '@SI-068'] };
const OPERATIONS = [
  'stats.kaplan_meier', 'stats.log_rank', 'stats.cox_proportional_hazards',
  'stats.cutoff_roc_youden', 'stats.roc_compare_paired',
  'stats.permanova', 'stats.permdisp', 'stats.alpha_diversity', 'stats.differential_abundance', 'join.attach',
  'stats.partial_correlation', 'stats.correlation_matrix',
  'stats.fisher_exact', 'describe.proportion_with_ci', 'stats.proportion_contrast',
  'stats.gene_set_overrepresentation', 'describe.count', 'stats.chi_square',
  'delta.difference', 'stats.mann_whitney_u', 'stats.ancova_baseline_adjusted', 'stats.linear_mixed_model',
  'derive.row_expression', 'stratify.latent_class',
];

const clinical = generateClinicalFixture(294501);
const trial = generateTrialFixture(294510);
const visits = generateVisitsFixture(294511);
const flow = generateFlowPanelFixture(294512);
const counts = generateCountsFixture(294513);
const genes = generateGeneSetFixtures(294514);

type Ds = { datasetId: string; dataset: AnchoredDataset };
let api: Api;
let t: Tenant;
const ds: Record<string, Ds> = {};

function ran(run: TemplateRun, operations: string[]): void {
  expect(allNodesRan(run), JSON.stringify(run.nodeStatuses)).toBe(true);
  for (const op of operations) expect(run.operationsRun, `${op} ran`).toContain(op);
}

/** Brute-force AUC of `pos` over `neg`, and the best Youden J over every observed threshold. */
function aucOf(pos: number[], neg: number[]): number {
  return bruteForceU(pos, neg) / (pos.length * neg.length);
}
function bestYouden(pos: number[], neg: number[]): number {
  let best = -1;
  for (const c of [...pos, ...neg]) {
    const sens = pos.filter((v) => v >= c).length / pos.length;
    const spec = neg.filter((v) => v < c).length / neg.length;
    best = Math.max(best, sens + spec - 1);
  }
  return best;
}

test.describe.serial('AXI-2945 — acceptance questions on the landed routes', () => {
  test.beforeAll(async () => {
    test.setTimeout(600_000); // hooks are governed by setTimeout, never describe.configure
    api = await adminApi();
    await requireThrowawayStack('AXI-2945'); // before the first write
    t = await ensureTenant(api);
    await assertRecordedTransport(api, t);
    ds.clinical = await ingestAndAnchor(api, t, 'AXI-2945-clinical.csv', clinical.csv);
    ds.trial = await ingestAndAnchor(api, t, 'AXI-2945-trial.csv', trial.csv);
    ds.visits = await ingestAndAnchor(api, t, 'AXI-2945-visits.csv', visits.csv);
    ds.flow = await ingestAndAnchor(api, t, 'AXI-2945-flow-panel.csv', flow.csv);
    ds.counts = await ingestAndAnchor(api, t, 'AXI-2945-microbiome-counts.csv', counts.csv);
    ds.de = await ingestAndAnchor(api, t, 'AXI-2945-de-table.csv', genes.deCsv);
    ds.sets = await ingestAndAnchor(api, t, 'AXI-2945-gene-sets.csv', genes.setsCsv);
    ds.contrastA = await ingestAndAnchor(api, t, 'AXI-2945-contrast-a.csv', genes.contrastACsv);
    ds.contrastB = await ingestAndAnchor(api, t, 'AXI-2945-contrast-b.csv', genes.contrastBCsv);
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  const ask = (question: string, d: Ds, templateId: string, parameters: Record<string, unknown>, planSteps?: unknown[]) =>
    runTemplateQuestion(api, t, { operations: OPERATIONS, question, templateId, parameters, planSteps, ...d });

  // ── Clinical ──

  test('AC5 FR116 FR117 — C10 — Is baseline serum IgG4 a predictor of relapse adjusted for age, sex and number of organs involved?', TAGS, async () => {
    test.setTimeout(300_000);
    // B6 (AXI-2935): curves by sex, and the Cox model because covariates are declared (FR82).
    const run = await ask('Is baseline serum IgG4 a predictor of relapse adjusted for age, sex and number of organs involved?', ds.trial, 'B6', {
      timeColumn: 'time_to_relapse_days', eventColumn: 'relapsed', groupingColumn: 'sex',
      covariates: ['igg4_serum_baseline', 'age', 'organs_involved'],
    });
    ran(run, ['stats.kaplan_meier', 'stats.log_rank', 'stats.cox_proportional_hazards']);
    expect(rowsMention(rowsOf(run, 'stats.cox_proportional_hazards'), 'igg4_serum_baseline')).toBe(true);
  });

  test('AC5 FR116 FR117 — C12 — Which serum IgG4 cutoff best separates IgG4-RD from mimickers?', TAGS, async () => {
    test.setTimeout(300_000);
    const pos = clinical.rows.filter((r) => r.group === 'igg4_rd').map((r) => r.igg4_serum_baseline);
    const neg = clinical.rows.filter((r) => r.group === 'mimicker').map((r) => r.igg4_serum_baseline);
    const run = await ask('Which serum IgG4 cutoff best separates IgG4-RD from mimickers?', ds.clinical, 'B8', {
      marker: 'igg4_serum_baseline', groupingColumn: 'group', positiveGroup: ['igg4_rd'], referenceGroup: ['mimicker'],
      cutoffMethod: 'roc_youden', markerDirection: 'higher_is_positive',
    });
    ran(run, ['stats.cutoff_roc_youden']);
    // The best Youden J over the observed thresholds, counted directly.
    expect(rowsCarry(rowsOf(run, 'stats.cutoff_roc_youden'), [bestYouden(pos, neg)], 0.02)).toBe(true);
  });

  test('AC5 FR116 FR117 — C14 — Is the AUC of plasmablast count higher than the AUC of serum IgG4 for diagnosis?', TAGS, async () => {
    test.setTimeout(300_000);
    const rd = clinical.rows.filter((r) => r.group === 'igg4_rd');
    const mim = clinical.rows.filter((r) => r.group === 'mimicker');
    const run = await ask('Is the AUC of plasmablast count higher than the AUC of serum IgG4 for diagnosis?', ds.clinical, 'B8', {
      marker: 'igg4_serum_baseline', secondMarker: 'plasmablast_count', groupingColumn: 'group',
      positiveGroup: ['igg4_rd'], referenceGroup: ['mimicker'], cutoffMethod: 'roc_youden',
      markerDirection: 'higher_is_positive', secondMarkerDirection: 'higher_is_positive',
    });
    ran(run, ['stats.cutoff_roc_youden', 'stats.roc_compare_paired']);
    const rows = rowsOf(run, 'stats.roc_compare_paired');
    expect(rowsCarry(rows, [aucOf(rd.map((r) => r.igg4_serum_baseline), mim.map((r) => r.igg4_serum_baseline))], 0.01)).toBe(true);
    expect(rowsCarry(rows, [aucOf(rd.map((r) => r.plasmablast_count), mim.map((r) => r.plasmablast_count))], 0.01)).toBe(true);
  });

  test('AC5 FR116 FR117 — C17 — Does month-6 Responder Index differ between arms after adjusting for baseline RI?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Does month-6 Responder Index differ between arms after adjusting for baseline RI?', ds.visits, 'B14', {
      outcome: 'ri', visitColumn: 'visit', visits: ['M0', 'M6'], groupingColumn: 'arm', referenceGroup: ['placebo'], method: 'baseline_adjusted',
    });
    ran(run, ['stats.ancova_baseline_adjusted']);
    // The arm coefficient of RI(M6) ~ 1 + active + RI(M0), solved by the normal equations.
    const effect = visits.expected.C17_arm_effect;
    expect(rowsCarry(rowsOf(run, 'stats.ancova_baseline_adjusted'), [effect, -effect], 0.05)).toBe(true);
  });

  test('AC5 FR116 FR117 — C18 — Do patients fall into distinct phenotype clusters by organ-involvement pattern?', TAGS, async () => {
    test.setTimeout(300_000);
    // AXI-2943 latent-class plan step on four organ-involvement flags, then T1 compares the classes.
    const run = await ask('Do patients fall into distinct phenotype clusters by organ-involvement pattern?', ds.trial, 'T1',
      { outcome: 'igg4_serum_baseline', groupingColumn: 'classAssignment', groups: ['class_1', 'class_2'] },
      [{ kind: 'latent_class', subjectColumn: 'subject_id', indicatorColumns: ['pancreas', 'biliary', 'salivary', 'lacrimal'], candidateClasses: [2], selectionCriterion: 'BIC' }],
    );
    ran(run, ['stratify.latent_class', 'stats.mann_whitney_u']);
    const classes = rowsOf(run, 'stratify.latent_class');
    expect(rowsMention(classes, 'class_1') && rowsMention(classes, 'class_2')).toBe(true);
  });

  test('AC5 FR116 FR117 — C22 — Does the serum IgG4 trajectory over visits differ between treatment arms?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Does the serum IgG4 trajectory over visits differ between treatment arms?', ds.visits, 'B15', {
      outcome: 'igg4_serum', timeColumn: 'visit_month', groupingColumn: 'arm', groups: ['active', 'placebo'], groupTimeInteraction: 'include',
    });
    ran(run, ['stats.linear_mixed_model']);
    // No independent oracle for the mixed-model fit (declared in the manual-e2e doc); the run and its rows are asserted.
    expect(rowsOf(run, 'stats.linear_mixed_model').length).toBeGreaterThan(0);
  });

  test('AC5 FR116 FR117 — C23 — Is the change in Responder Index from baseline larger under rituximab than under glucocorticoids?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Is the change in Responder Index from baseline larger under rituximab than under glucocorticoids?', ds.visits, 'B14', {
      outcome: 'ri', visitColumn: 'visit', visits: ['M0', 'M6'], changeMeasure: 'difference',
      groupingColumn: 'treatment', referenceGroup: ['glucocorticoid'], method: 'compare_change',
    });
    ran(run, ['delta.difference', 'stats.mann_whitney_u']);
    // U counted pair by pair over the per-subject changes (either orientation).
    expect(rowsCarry(rowsOf(run, 'stats.mann_whitney_u'), [visits.expected.C23_u, visits.expected.C23_u_complement], 0.5)).toBe(true);
  });

  test('AC5 FR116 FR117 — C24 — Is the 52-week flare rate lower on the active arm (risk difference or ratio with 95% CI)?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Is the 52-week flare rate lower on the active arm (risk difference or ratio with 95% CI)?', ds.trial, 'B10', {
      groupingColumn: 'arm', referenceGroup: ['placebo'], categoricalOutcome: 'flare_52w', outcomeLevels: ['no', 'yes'], outcomePositiveLevel: ['yes'],
    });
    ran(run, ['stats.fisher_exact', 'describe.proportion_with_ci', 'stats.proportion_contrast']);
    const e = trial.expected;
    // Fixed by construction: 6/30 active, 12/30 placebo → RD -0.2, RR 0.5.
    expect(rowsCarry(rowsOf(run, 'describe.proportion_with_ci'), [e.C24_proportion_active], 1e-6)).toBe(true);
    expect(rowsCarry(rowsOf(run, 'describe.proportion_with_ci'), [e.C24_proportion_placebo], 1e-6)).toBe(true);
    const contrast = rowsOf(run, 'stats.proportion_contrast');
    expect(rowsCarry(contrast, [e.C24_risk_difference, -e.C24_risk_difference], 1e-6)).toBe(true);
    expect(rowsCarry(contrast, [e.C24_risk_ratio, 1 / e.C24_risk_ratio], 1e-6)).toBe(true);
  });

  test('AC5 FR116 FR117 — C25 — Is time to first treated flare longer on the active arm (hazard ratio)?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Is time to first treated flare longer on the active arm (hazard ratio)?', ds.trial, 'B6', {
      timeColumn: 'time_to_flare_days', eventColumn: 'flare_event', groupingColumn: 'arm', covariates: ['age'],
    });
    ran(run, ['stats.kaplan_meier', 'stats.log_rank', 'stats.cox_proportional_hazards']);
    expect(rowsOf(run, 'stats.cox_proportional_hazards').length).toBeGreaterThan(0);
  });

  // ── Flow ──

  test('AC5 FR116 FR117 — F09 — What are the absolute counts per µL, from frequency × lymphocyte count?', TAGS, async () => {
    test.setTimeout(300_000);
    // AXI-2943 derive step (`product`) makes the absolute count; T3 then correlates it with serum IgG4.
    const run = await ask('What are the absolute counts per µL, from frequency × lymphocyte count?', ds.flow, 'T3',
      { x: 'pop_01_per_ul', y: ['igg4_serum'] },
      [{ kind: 'derive', operator: 'product', outputColumn: 'pop_01_per_ul', columnA: 'pop_01_fraction', columnB: 'lymphocytes_per_ul' }],
    );
    ran(run, ['derive.row_expression', 'stats.correlation_matrix']);
    expect(missingDerived(rowsOf(run, 'derive.row_expression'), 'sample_id', 'pop_01_per_ul', flow.expected.F09_absolute, 1e-6)).toEqual([]);
  });

  // ── Microbiome ──

  const B9 = { groupingColumn: 'group', groups: ['igg4_rd', 'control'], taxa: TAXA, minPrevalence: '0', anosim: 'omit', sampleKey: 'sample_id', clinicalMeasures: ['igg4_serum'] };
  const shannonBy = (group: string) => counts.rows.filter((r) => r.group === group).map(shannonOf);

  test('AC5 FR116 FR117 — M01 — Is alpha diversity (Shannon) lower in IgG4-RD than in controls?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Is alpha diversity (Shannon) lower in IgG4-RD than in controls?', ds.counts, 'B9', B9);
    ran(run, ['stats.alpha_diversity']);
    const rows = rowsOf(run, 'stats.alpha_diversity');
    for (const g of ['igg4_rd', 'control']) {
      const v = shannonBy(g);
      const mean = v.reduce((a, b) => a + b, 0) / v.length;
      expect(rowsCarry(rows, [mean, median(v)], 0.01), `${g} Shannon`).toBe(true);
    }
  });

  test('AC5 FR116 FR117 — M02 — Does community composition differ by disease group, and is that a location effect rather than a dispersion effect?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Does community composition differ by disease group, and is that a location effect rather than a dispersion effect?', ds.counts, 'B9', B9);
    // PERMANOVA with its declared PERMDISP guard (FR93).
    ran(run, ['stats.permanova', 'stats.permdisp']);
    expect(rowsOf(run, 'stats.permanova').length).toBeGreaterThan(0);
    expect(rowsOf(run, 'stats.permdisp').length).toBeGreaterThan(0);
  });

  test('AC5 FR116 FR117 — M03 — Which taxa are differentially abundant between IgG4-RD and controls?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Which taxa are differentially abundant between IgG4-RD and controls?', ds.counts, 'B9', B9);
    ran(run, ['stats.differential_abundance']);
    const rows = rowsOf(run, 'stats.differential_abundance');
    for (const taxon of ['taxon_01', 'taxon_02']) expect(rowsMention(rows, taxon), taxon).toBe(true);
  });

  test('AC5 FR116 FR117 — M07 — What is the IgG4 coating index per taxon (abundance in IgG4+ over IgG4− fraction)?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('What is the IgG4 coating index per taxon (abundance in IgG4+ over IgG4− fraction)?', ds.counts, 'T3',
      { x: 'taxon_01_coating_index', y: ['igg4_serum'] },
      [{ kind: 'derive', operator: 'ratio', outputColumn: 'taxon_01_coating_index', columnA: 'taxon_01_igg4_pos', columnB: 'taxon_01_igg4_neg' }],
    );
    ran(run, ['derive.row_expression', 'stats.correlation_matrix']);
    expect(missingDerived(rowsOf(run, 'derive.row_expression'), 'sample_id', 'taxon_01_coating_index', counts.expected.M07_coating, 1e-6)).toEqual([]);
  });

  test('AC5 FR116 FR117 — M08 — Which taxa differ after removing taxa present in fewer than 10% of samples?', TAGS, async () => {
    test.setTimeout(300_000);
    expect(counts.expected.M08_rare_prevalence).toBeLessThan(0.1);
    const run = await ask('Which taxa differ after removing taxa present in fewer than 10% of samples?', ds.counts, 'B9', { ...B9, minPrevalence: '0.1' });
    ran(run, ['stats.differential_abundance']);
    const rows = rowsOf(run, 'stats.differential_abundance');
    expect(rowsMention(rows, 'taxon_01')).toBe(true);
    expect(rowsMention(rows, RARE_TAXON), `${RARE_TAXON} is below the 10% floor`).toBe(false);
  });

  test('AC5 FR116 FR117 — M09 — Is alpha diversity associated with glucocorticoid dose after adjusting for age?', TAGS, async () => {
    test.setTimeout(300_000);
    // B9's per-sample alpha step joined on the sample key, handed to T4 with the declared covariate (FR95).
    const run = await ask('Is alpha diversity associated with glucocorticoid dose after adjusting for age?', ds.counts, 'B9', {
      ...B9, clinicalMeasures: ['gc_dose'], handoffCovariate: 'age',
    });
    ran(run, ['stats.alpha_diversity', 'join.attach', 'stats.partial_correlation']);
    expect(rowsCarry(rowsOf(run, 'stats.partial_correlation'), [counts.expected.M09_partial_correlation], 0.05)).toBe(true);
  });

  test('AC5 FR116 FR117 — M11 — Does composition change from baseline to post-treatment within subjects?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Does composition change from baseline to post-treatment within subjects?', ds.counts, 'B9', {
      ...B9, groupingColumn: 'timepoint', groups: ['baseline', 'post'], pairedBy: 'subject_id',
    });
    // PERMANOVA permuted within subject (strata, FR96).
    ran(run, ['stats.permanova']);
    expect(rowsOf(run, 'stats.permanova').length).toBeGreaterThan(0);
  });

  // ── RNA-seq ──

  test('AC5 FR116 FR117 — R03 — Is an interferon gene set over-represented among significant genes?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Is an interferon gene set over-represented among significant genes?', ds.de, 'B13', {
      geneIdColumn: 'gene', significantColumn: 'significant', geneSetDataset: ds.sets.datasetId,
      geneSetNameColumn: 'pathway', geneSetGeneIdColumn: 'gene_id', geneIdType: 'gene_symbol', minSetSize: '5', maxSetSize: 'none',
    });
    ran(run, ['stats.gene_set_overrepresentation']);
    const rows = rowsOf(run, 'stats.gene_set_overrepresentation');
    const p = genes.expected.R03_interferon_p; // hypergeometric upper tail, 8 of 10 in a 20-of-200 draw
    expect(rowsMention(rows, 'INTERFERON_RESPONSE')).toBe(true);
    expect(rowsCarry(rows, [p], p * 1e-3)).toBe(true);
  });

  test('AC5 FR116 FR117 — R05 — Do two contrasts agree in direction for shared genes?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Do two contrasts agree in direction for shared genes?', ds.contrastA, 'B16', {
      groupingColumn: 'direction_a', joinKey: 'gene', secondDataset: ds.contrastB.datasetId,
      secondJoinKey: 'gene', secondColumn: 'direction_b', unmatchedRows: 'drop',
    });
    ran(run, ['join.attach', 'describe.count', 'stats.chi_square']);
    const cells = genes.expected.R05_cells;
    const countRows = rowsOf(run, 'describe.count');
    for (const n of [cells.up_up, cells.down_down, cells.up_down, cells.down_up]) expect(rowsCarry(countRows, [n], 0)).toBe(true);
  });
});
