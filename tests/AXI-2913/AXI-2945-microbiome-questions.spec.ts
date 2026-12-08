import { test, expect } from '@playwright/test';
import { adminApi } from './harness/api';
import { ensureTenant2913, type Tenant } from './harness/tenant';
import { uploadCsvAndLink, runGuidedQuestion, withinTolerance, compareResultRows } from './harness/guided-flow';
import { generateMicrobiomeFixture } from './fixtures/microbiome';

/**
 * AXI-2945 (epic AXI-2913 — FR115, FR116, FR117, FR118, FR119, AC1, AC2, AC5; @SI-042). Microbiome acceptance
 * scenarios — one per question in `Rule-Gaps/questions.json`, matching
 * `axiome-docs/manual-e2e/AXI-2945-Rule-Catalogue-Acceptance-Suite.md` (Microbiome questions section).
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

test.describe('AXI-2945 — microbiome acceptance scenarios', () => {
  let api: ReturnType<typeof adminApi> extends Promise<infer T> ? T : never;
  let tenant: Tenant;
  let datasetId: string;
  const fixture = generateMicrobiomeFixture(294503);

  test.beforeAll(async () => {
    api = await adminApi();
    tenant = await ensureTenant2913(api);
    datasetId = await uploadCsvAndLink(api, tenant, 'microbiome-AXI-2945.csv', fixture.csv);
  });

  test.afterAll(async () => {
    await api.ctx.dispose();
  });

  // BLOCKED on AXI-2939 (Microbiome community route): alpha_diversity exists only as a carrier; no template or shape offers it
  test.fixme('AC5 FR116 FR117 — M01 — Is alpha diversity (Shannon) lower in IgG4-RD than in controls?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is alpha diversity (Shannon) lower in IgG4-RD than in controls?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2939 (Microbiome community route): Both exist only as carriers; nothing chains PERMDISP as a guard on PERMANOVA
  test.fixme('AC5 FR116 FR117 — M02 — Does community composition differ by disease group, and is that a location effect rather than a dispersion effect?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Does community composition differ by disease group, and is that a location effect rather than a dispersion effect?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2939 (Microbiome community route): Exists only as a carrier
  test.fixme('AC5 FR116 FR117 — M03 — Which taxa are differentially abundant between IgG4-RD and controls?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Which taxa are differentially abundant between IgG4-RD and controls?', datasetId);
    expect(result.status).toBe('completed');
  });

  test('AC5 FR116 FR117 — M04 — Is the fraction of IgG4-coated bacteria higher in IgG4-RD?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is the fraction of IgG4-coated bacteria higher in IgG4-RD?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const cells = fixture.cells.M04;
    const tolerance = fixture.tolerance.group_mean;
    const mismatches = compareResultRows(result.resultRows, cells, tolerance);
    expect(mismatches).toEqual([]);
  });

  test('AC5 FR116 FR117 — M05 — Does IgG4 coating of each reference strain differ across groups?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Does IgG4 coating of each reference strain differ across groups?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const cells = fixture.cells.M05;
    const tolerance = fixture.tolerance.group_mean;
    const mismatches = compareResultRows(result.resultRows, cells, tolerance);
    expect(mismatches).toEqual([]);
  });

  test('AC5 FR116 FR117 — M06 — Does coating of each reference strain correlate with serum IgG4?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Does coating of each reference strain correlate with serum IgG4?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const cells = fixture.cells.M06;
    const tolerance = fixture.tolerance.correlation;
    const mismatches = compareResultRows(result.resultRows, cells, tolerance);
    expect(mismatches).toEqual([]);
  });

  // BLOCKED on AXI-2923 (Row derivation): No row-level derivation; corpus method iga-coating-index-palm-2014 is not wired
  test.fixme('AC5 FR116 FR117 — M07 — What is the IgG4 coating index per taxon (abundance in IgG4+ over IgG4− fraction)?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'What is the IgG4 coating index per taxon (abundance in IgG4+ over IgG4− fraction)?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2939 (Microbiome community route): No prevalence filter; stats.differential_abundance takes no prevalence parameter
  test.fixme('AC5 FR116 FR117 — M08 — Which taxa differ after removing taxa present in fewer than 10% of samples?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Which taxa differ after removing taxa present in fewer than 10% of samples?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2939 (Microbiome community route): alpha_diversity returns one row per group, not per sample, so no per-sample diversity column can feed T4
  test.fixme('AC5 FR116 FR117 — M09 — Is alpha diversity associated with glucocorticoid dose after adjusting for age?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is alpha diversity associated with glucocorticoid dose after adjusting for age?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2939 (Microbiome community route): No QC rule declares a read-depth floor
  test.fixme('AC5 FR116 FR117 — M10 — Do all samples meet a minimum sequencing depth?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Do all samples meet a minimum sequencing depth?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2939 (Microbiome community route): stats.permanova takes no strata (subject) role
  test.fixme('AC5 FR116 FR117 — M11 — Does composition change from baseline to post-treatment within subjects?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Does composition change from baseline to post-treatment within subjects?', datasetId);
    expect(result.status).toBe('completed');
  });

  test('AC5 FR116 FR117 — M12 — Which taxa correlate with serum IgG4, BH across taxa?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Which taxa correlate with serum IgG4, BH across taxa?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const cells = fixture.cells.M12;
    const tolerance = fixture.tolerance.correlation;
    const mismatches = compareResultRows(result.resultRows, cells, tolerance);
    expect(mismatches).toEqual([]);
  });

});
