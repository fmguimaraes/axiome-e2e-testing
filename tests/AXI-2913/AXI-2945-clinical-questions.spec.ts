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

  // BLOCKED on AXI-2937 (Two-categorical route): No rule classifies serum IgG4 against a cited cutoff (the Feature executor exists but no rule is authored); no operation returns a proportion with its CI
  test.fixme('AC5 FR116 FR117 — C05 — What proportion of patients have serum IgG4 above the laboratory upper limit (135 mg/dL), with a 95% CI?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'What proportion of patients have serum IgG4 above the laboratory upper limit (135 mg/dL), with a 95% CI?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2937 (Two-categorical route): No step derives a per-subject count of involved-organ flags; no cited-cutoff classification rule; Fisher reachable only via its carrier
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

  // BLOCKED on AXI-2937 (Two-categorical route): No rule classifies a within-subject change against a cited response threshold; no proportion-with-CI operation
  test.fixme('AC5 FR116 FR117 — C08 — What fraction of patients reached a Responder Index response (decline of ≥2 points) at month 6?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'What fraction of patients reached a Responder Index response (decline of ≥2 points) at month 6?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2935 (Survival route): No cited-cutoff classification rule; the survival_km shape stops at the curves and does not chain stats.log_rank
  test.fixme('AC5 FR116 FR117 — C09 — Is time to first relapse shorter in patients with elevated baseline serum IgG4?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is time to first relapse shorter in patients with elevated baseline serum IgG4?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2935 (Survival route): Cox exists only as a carrier rule; no template or planner shape reaches it
  test.fixme('AC5 FR116 FR117 — C10 — Is baseline serum IgG4 a predictor of relapse adjusted for age, sex and number of organs involved?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is baseline serum IgG4 a predictor of relapse adjusted for age, sex and number of organs involved?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2937 (Two-categorical route): No logistic regression operation
  test.fixme('AC5 FR116 FR117 — C11 — Do baseline eosinophil count and serum IgE predict relapse (odds ratio)?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Do baseline eosinophil count and serum IgE predict relapse (odds ratio)?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2936 (Diagnostic-accuracy route): Operation exists only as a carrier; no template or rule offers cutoff derivation
  test.fixme('AC5 FR116 FR117 — C12 — Which serum IgG4 cutoff best separates IgG4-RD from mimickers?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Which serum IgG4 cutoff best separates IgG4-RD from mimickers?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2936 (Diagnostic-accuracy route): Operation exists only as a carrier; the cited 135 mg/dL cutoff is in the corpus but not wired as a rule
  test.fixme('AC5 FR116 FR117 — C13 — What are the sensitivity and specificity of serum IgG4 >135 mg/dL against the ACR/EULAR 2019 classification?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'What are the sensitivity and specificity of serum IgG4 >135 mg/dL against the ACR/EULAR 2019 classification?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2936 (Diagnostic-accuracy route): No paired AUC comparison operation
  test.fixme('AC5 FR116 FR117 — C14 — Is the AUC of plasmablast count higher than the AUC of serum IgG4 for diagnosis?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is the AUC of plasmablast count higher than the AUC of serum IgG4 for diagnosis?', datasetId);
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

  // BLOCKED on AXI-2937 (Two-categorical route): Fisher exists only as a carrier; no template or shape compares two categorical variables
  test.fixme('AC5 FR116 FR117 — C16 — Is hypocomplementemia more frequent in patients with kidney involvement?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is hypocomplementemia more frequent in patients with kidney involvement?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2940 (Change-then-compare and join-then-compare routes): No linear model or ANCOVA operation
  test.fixme('AC5 FR116 FR117 — C17 — Does month-6 Responder Index differ between arms after adjusting for baseline RI?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Does month-6 Responder Index differ between arms after adjusting for baseline RI?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2930 (Latent class analysis): No clustering operation
  test.fixme('AC5 FR116 FR117 — C18 — Do patients fall into distinct phenotype clusters by organ-involvement pattern?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Do patients fall into distinct phenotype clusters by organ-involvement pattern?', datasetId);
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

  // BLOCKED on AXI-2937 (Two-categorical route): No row-level derivation from two columns; no classification rule
  test.fixme('AC5 FR116 FR117 — C21 — Is a serum IgG4/IgG ratio above 10% associated with an IgG4-RD diagnosis?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is a serum IgG4/IgG ratio above 10% associated with an IgG4-RD diagnosis?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2940 (Change-then-compare and join-then-compare routes): LMM is reached only as a carrier (the variance-components shape uses it for site/batch, not trajectories)
  test.fixme('AC5 FR116 FR117 — C22 — Does the serum IgG4 trajectory over visits differ between treatment arms?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Does the serum IgG4 trajectory over visits differ between treatment arms?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2940 (Change-then-compare and join-then-compare routes): Both operations exist; no template chains a delta table into a between-group test
  test.fixme('AC5 FR116 FR117 — C23 — Is the change in Responder Index from baseline larger under rituximab than under glucocorticoids?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is the change in Responder Index from baseline larger under rituximab than under glucocorticoids?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2937 (Two-categorical route): Fisher gives an odds ratio only; no risk difference or risk ratio with CI
  test.fixme('AC5 FR116 FR117 — C24 — Is the 52-week flare rate lower on the active arm (risk difference or ratio with 95% CI)?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is the 52-week flare rate lower on the active arm (risk difference or ratio with 95% CI)?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2935 (Survival route): Cox exists only as a carrier
  test.fixme('AC5 FR116 FR117 — C25 — Is time to first treated flare longer on the active arm (hazard ratio)?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is time to first treated flare longer on the active arm (hazard ratio)?', datasetId);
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

  // BLOCKED on AXI-2932 (Corpus QC and Feature rules, signals): Corpus rule IMM-SAFE-03 (prozone guard) is not loaded; its signal is not registered
  test.fixme('AC5 FR116 FR117 — C27 — Are serum IgG4 values interpretable, i.e. was the prozone effect excluded by dilution?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Are serum IgG4 values interpretable, i.e. was the prozone effect excluded by dilution?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2933 (Corpus replication rules): No Interpretation rule declares branches; no production code writes the statistical result as stat_result_* attributes
  test.fixme('AC5 FR116 FR117 — C28 — Is the difference in serum IgG4 between groups significant AND large enough to matter, stated as a governed sentence?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is the difference in serum IgG4 between groups significant AND large enough to matter, stated as a governed sentence?', datasetId);
    expect(result.status).toBe('completed');
  });

});
