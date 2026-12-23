import { test, expect } from '@playwright/test';
import { adminApi } from './harness/api';
import { ensureTenant2913, type Tenant } from './harness/tenant';
import { uploadCsvAndLink, runGuidedQuestion, withinTolerance, compareResultRows } from './harness/guided-flow';
import { generateClinicalFixture } from './fixtures/clinical';

/**
 * AXI-2945 (epic AXI-2913 — FR115, FR116, FR117, FR118, FR119, AC1, AC2, AC5; @SI-042). Clinical acceptance
 * scenarios — one per question in `Rule-Gaps/questions.json`, matching
 * `axiome-docs/manual-e2e/AXI-2945-Rule-Catalogue-Acceptance-Suite.md` (Clinical questions section).
 *
 * AUTHORING WAVE (AXI-2945): every scenario below is authored now. A `status: Y`
 * question (its route already exists) is a real, non-`fixme` test; a `status: N`/`P`
 * question is `test.fixme`, naming the blocking AXI-29xx area story — it goes green
 * only once that area merges (dev-epic-context AXI-2913 story map). This wave does NOT
 * run the suite live; `npx playwright test` against a running stack is the next story
 * (or the lead's Testing step) to execute, per the story report.
 *
 * Bounce round 1 (B2/B3): a SCALAR question asserts the exact quantity its own chain
 * computes (never a reused unrelated field); a VECTOR question (a result table or a
 * per-group/per-cell channel) is compared row-by-row against the fixture's expected
 * cells via `compareResultRows`, never `toBeDefined()` on a local constant.
 */

const TAGS = { tag: ['@SI-042', '@SI-045', '@SI-068'] };

test.describe('AXI-2945 — clinical acceptance scenarios', () => {
  let api: ReturnType<typeof adminApi> extends Promise<infer T> ? T : never;
  let tenant: Tenant;
  let datasetId: string;
  const fixture = generateClinicalFixture(294501);

  test.beforeAll(async () => {
    api = await adminApi();
    tenant = await ensureTenant2913(api);
    datasetId = await uploadCsvAndLink(api, tenant, 'clinical-AXI-2945.csv', fixture.csv);
  });

  test.afterAll(async () => {
    await api.ctx.dispose();
  });

  test('AC5 FR116 FR117 — C01 — Is serum IgG4 higher in IgG4-RD than in disease mimickers?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is serum IgG4 higher in IgG4-RD than in disease mimickers?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const expected = fixture.expected.C01_auc as number;
    const tolerance = fixture.tolerance.C01_auc;
    const actual = Object.values(result.numericAnswers)[0] as number;
    expect(withinTolerance(actual, expected, tolerance)).toBe(true);
  });

  test('AC5 FR116 FR117 — C02 — Does serum IgG4 differ across the four clinical phenotype groups (pancreato-hepato-biliary, retroperitoneal/aortic, head and neck-limited, Mikulicz/systemic)?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Does serum IgG4 differ across the four clinical phenotype groups (pancreato-hepato-biliary, retroperitoneal/aortic, head and neck-limited, Mikulicz/systemic)?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const cells = fixture.cells.C02;
    const tolerance = fixture.tolerance.C02_phenotype_mean;
    const mismatches = compareResultRows(result.resultRows, cells, tolerance);
    expect(mismatches).toEqual([]);
  });

  test('AC5 FR116 FR117 — C03 — Does baseline serum IgG4 correlate with the IgG4-RD Responder Index?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Does baseline serum IgG4 correlate with the IgG4-RD Responder Index?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const expected = fixture.expected.C03_spearman as number;
    const tolerance = fixture.tolerance.C03_spearman;
    const actual = Object.values(result.numericAnswers)[0] as number;
    expect(withinTolerance(actual, expected, tolerance)).toBe(true);
  });

  test('AC5 FR116 FR117 — C04 — Does plasmablast count correlate with the Responder Index once serum IgG4 is accounted for?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Does plasmablast count correlate with the Responder Index once serum IgG4 is accounted for?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const expected = fixture.expected.C04_partial_correlation as number;
    const tolerance = fixture.tolerance.C04_partial_correlation;
    const actual = Object.values(result.numericAnswers)[0] as number;
    expect(withinTolerance(actual, expected, tolerance)).toBe(true);
  });

  // BLOCKED on AC3/FR122 (corpus load): the cited 135 mg/dL classification is corpus Feature rule IMM-SAFE-06 (igg4-cutoffs-01), refused because 'serum_igg4_concentration' is unregistered; the corpus is not loaded: on a clean instance all 114 entries are refused signal_not_approved (FR52, AXI-2945 FR122 check 0/114) until the AXI-2932 signal proposals are approved by a human (AC3). Also B10 takes no plan step (PLAN_STEP_ROUTES.B10 = NONE), so the proportion route cannot classify first.
  test.fixme('AC5 FR116 FR117 — C05 — What proportion of patients have serum IgG4 above the laboratory upper limit (135 mg/dL), with a 95% CI?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'What proportion of patients have serum IgG4 above the laboratory upper limit (135 mg/dL), with a 95% CI?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AC3/FR122 (corpus load): the elevated-IgG4 classification (IMM-SAFE-06) is not a loaded rule; the corpus is not loaded: on a clean instance all 114 entries are refused signal_not_approved (FR52, AXI-2945 FR122 check 0/114) until the AXI-2932 signal proposals are approved by a human (AC3). The count_true derive step exists (AXI-2943) but B10 takes no plan step (PLAN_STEP_ROUTES.B10 = NONE).
  test.fixme('AC5 FR116 FR117 — C06 — Is elevated serum IgG4 associated with involvement of two or more organs?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is elevated serum IgG4 associated with involvement of two or more organs?', datasetId);
    expect(result.status).toBe('completed');
  });

  test('AC5 FR116 FR117 — C07 — Did serum IgG4 fall from baseline to month 6 after rituximab?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Did serum IgG4 fall from baseline to month 6 after rituximab?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const expected = fixture.expected.C07_mean_decline as number;
    const tolerance = fixture.tolerance.C07_mean_decline;
    const actual = Object.values(result.numericAnswers)[0] as number;
    expect(withinTolerance(actual, expected, tolerance)).toBe(true);
  });

  // BLOCKED on AC3/FR122 (corpus load): B14's classify-after-change step exists (AXI-2940 FR98) but needs a published responder rule; corpus IMM-SAFE-41 is refused ('igg4_rd_ri_decline_from_baseline' unregistered); the corpus is not loaded: on a clean instance all 114 entries are refused signal_not_approved (FR52, AXI-2945 FR122 check 0/114) until the AXI-2932 signal proposals are approved by a human (AC3).
  test.fixme('AC5 FR116 FR117 — C08 — What fraction of patients reached a Responder Index response (decline of ≥2 points) at month 6?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'What fraction of patients reached a Responder Index response (decline of ≥2 points) at month 6?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AC3/FR122 (corpus load): B6 takes a classify step for its grouping, but the elevated-baseline-IgG4 rule (IMM-SAFE-06) is not loaded; the corpus is not loaded: on a clean instance all 114 entries are refused signal_not_approved (FR52, AXI-2945 FR122 check 0/114) until the AXI-2932 signal proposals are approved by a human (AC3).
  test.fixme('AC5 FR116 FR117 — C09 — Is time to first relapse shorter in patients with elevated baseline serum IgG4?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is time to first relapse shorter in patients with elevated baseline serum IgG4?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED (no route fits): B10's logistic model needs a categorical exposure (its grouping column) and takes continuous predictors only as covariates; the question has two continuous predictors and no exposure group, and no other route fits a binary outcome on continuous predictors. Needs a route decision (owner), not a fixture.
  test.fixme('AC5 FR116 FR117 — C11 — Do baseline eosinophil count and serum IgE predict relapse (odds ratio)?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Do baseline eosinophil count and serum IgE predict relapse (odds ratio)?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on FR84 by owner ruling (AXI-2936): sensitivity/specificity at a chosen cutoff come from stats.cutoff_tally, run only after a human captures a CutoffChoice — never compiled into a plan — and the cited 135 mg/dL literature cutoff (corpus IMM-SAFE-06, EC28) is not loaded; the corpus is not loaded: on a clean instance all 114 entries are refused signal_not_approved (FR52, AXI-2945 FR122 check 0/114) until the AXI-2932 signal proposals are approved by a human (AC3).
  test.fixme('AC5 FR116 FR117 — C13 — What are the sensitivity and specificity of serum IgG4 >135 mg/dL against the ACR/EULAR 2019 classification?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'What are the sensitivity and specificity of serum IgG4 >135 mg/dL against the ACR/EULAR 2019 classification?', datasetId);
    expect(result.status).toBe('completed');
  });

  test('AC5 FR116 FR117 — C15 — Are complement C3 levels lower in patients with kidney involvement?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Are complement C3 levels lower in patients with kidney involvement?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const expected = fixture.expected.C15_auc as number;
    const tolerance = fixture.tolerance.C15_auc;
    const actual = Object.values(result.numericAnswers)[0] as number;
    expect(withinTolerance(actual, expected, tolerance)).toBe(true);
  });

  // BLOCKED (no rule, no step): B10 needs hypocomplementemia as a categorical column, B10 takes no plan step (PLAN_STEP_ROUTES.B10 = NONE), and no seeded or corpus rule classifies complement C3.
  test.fixme('AC5 FR116 FR117 — C16 — Is hypocomplementemia more frequent in patients with kidney involvement?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is hypocomplementemia more frequent in patients with kidney involvement?', datasetId);
    expect(result.status).toBe('completed');
  });

  test('AC5 FR116 FR117 — C19 — What is the median and IQR of serum IgG4 in each disease group?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'What is the median and IQR of serum IgG4 in each disease group?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const cells = fixture.cells.C19;
    const tolerance = fixture.tolerance.C19_stat;
    const mismatches = compareResultRows(result.resultRows, cells, tolerance);
    expect(mismatches).toEqual([]);
  });

  test('AC5 FR116 FR117 — C20 — How many subjects have baseline, month-6 and month-12 visits?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'How many subjects have baseline, month-6 and month-12 visits?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const expected = fixture.expected.C20_all_three_visits as number;
    const tolerance = fixture.tolerance.C20_all_three_visits;
    const actual = Object.values(result.numericAnswers)[0] as number;
    expect(withinTolerance(actual, expected, tolerance)).toBe(true);
  });

  // BLOCKED on AC3/FR122 (corpus load): the ratio derive step exists (AXI-2943) but the 10% IgG4/IgG cutoff is corpus rule IMM-SAFE-04/05, refused ('serum_igg4_igg_ratio' unregistered); the corpus is not loaded: on a clean instance all 114 entries are refused signal_not_approved (FR52, AXI-2945 FR122 check 0/114) until the AXI-2932 signal proposals are approved by a human (AC3).
  test.fixme('AC5 FR116 FR117 — C21 — Is a serum IgG4/IgG ratio above 10% associated with an IgG4-RD diagnosis?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is a serum IgG4/IgG ratio above 10% associated with an IgG4-RD diagnosis?', datasetId);
    expect(result.status).toBe('completed');
  });

  test('AC5 FR116 FR117 — C26 — How many serum IgG4 values fall below the assay LLOQ in each group?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'How many serum IgG4 values fall below the assay LLOQ in each group?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const cells = fixture.cells.C26;
    const tolerance = fixture.tolerance.C26_count;
    const mismatches = compareResultRows(result.resultRows, cells, tolerance);
    expect(mismatches).toEqual([]);
  });

  // BLOCKED on AC3/FR122 (corpus load): the prozone guard is corpus QC rule IMM-SAFE-03 / IMM-SAFE-42, refused ('serum_igg4_assay_dilution_checked' unregistered); the corpus is not loaded: on a clean instance all 114 entries are refused signal_not_approved (FR52, AXI-2945 FR122 check 0/114) until the AXI-2932 signal proposals are approved by a human (AC3).
  test.fixme('AC5 FR116 FR117 — C27 — Are serum IgG4 values interpretable, i.e. was the prozone effect excluded by dilution?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Are serum IgG4 values interpretable, i.e. was the prozone effect excluded by dilution?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED (no template binds an interpretation): result-page-verdict.ts reads OpeningTemplateDescriptor.interpretationRule and no opening template declares one, so every verdict is 'unbound'; the corpus interpretation rules (AXI-2933) are also not loaded (the corpus is not loaded: on a clean instance all 114 entries are refused signal_not_approved (FR52, AXI-2945 FR122 check 0/114) until the AXI-2932 signal proposals are approved by a human (AC3)).
  test.fixme('AC5 FR116 FR117 — C28 — Is the difference in serum IgG4 between groups significant AND large enough to matter, stated as a governed sentence?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is the difference in serum IgG4 between groups significant AND large enough to matter, stated as a governed sentence?', datasetId);
    expect(result.status).toBe('completed');
  });

});
