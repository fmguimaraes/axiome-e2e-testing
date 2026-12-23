import { test, expect } from '@playwright/test';
import { adminApi } from './harness/api';
import { ensureTenant2913, type Tenant } from './harness/tenant';
import { uploadCsvAndLink, runGuidedQuestion, withinTolerance, compareResultRows } from './harness/guided-flow';
import { generateFlowFixture } from './fixtures/flow';

/**
 * AXI-2945 (epic AXI-2913 — FR115, FR116, FR117, FR118, FR119, AC1, AC2, AC5; @SI-042). Flow acceptance
 * scenarios — one per question in `Rule-Gaps/questions.json`, matching
 * `axiome-docs/manual-e2e/AXI-2945-Rule-Catalogue-Acceptance-Suite.md` (Flow questions section).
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

test.describe('AXI-2945 — flow acceptance scenarios', () => {
  let api: ReturnType<typeof adminApi> extends Promise<infer T> ? T : never;
  let tenant: Tenant;
  let datasetId: string;
  const fixture = generateFlowFixture(294502);

  test.beforeAll(async () => {
    api = await adminApi();
    tenant = await ensureTenant2913(api);
    datasetId = await uploadCsvAndLink(api, tenant, 'flow-AXI-2945.csv', fixture.csv);
  });

  test.afterAll(async () => {
    await api.ctx.dispose();
  });

  test('AC5 FR116 FR117 — F01 — Are circulating plasmablast frequencies higher in active IgG4-RD than in healthy controls?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Are circulating plasmablast frequencies higher in active IgG4-RD than in healthy controls?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const expected = fixture.expected.F01_auc as number;
    const tolerance = fixture.tolerance.F01_auc;
    const actual = Object.values(result.numericAnswers)[0] as number;
    expect(withinTolerance(actual, expected, tolerance)).toBe(true);
  });

  test('AC5 FR116 FR117 — F02 — Do CD4+ cytotoxic T lymphocyte frequencies differ across controls, inactive and active disease?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Do CD4+ cytotoxic T lymphocyte frequencies differ across controls, inactive and active disease?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const cells = fixture.cells.F02;
    const tolerance = fixture.tolerance.group_mean;
    const mismatches = compareResultRows(result.resultRows, cells, tolerance);
    expect(mismatches).toEqual([]);
  });

  test('AC5 FR116 FR117 — F03 — Do plasmablast frequencies fall after rituximab within the same patients?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Do plasmablast frequencies fall after rituximab within the same patients?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const expected = fixture.expected.F03_mean_decline as number;
    const tolerance = fixture.tolerance.F03_mean_decline;
    const actual = Object.values(result.numericAnswers)[0] as number;
    expect(withinTolerance(actual, expected, tolerance)).toBe(true);
  });

  test('AC5 FR116 FR117 — F04 — Do Tfh2 frequencies correlate with serum IgG4?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Do Tfh2 frequencies correlate with serum IgG4?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const expected = fixture.expected.F04_correlation as number;
    const tolerance = fixture.tolerance.F04_correlation;
    const actual = Object.values(result.numericAnswers)[0] as number;
    expect(withinTolerance(actual, expected, tolerance)).toBe(true);
  });

  test('AC5 FR116 FR117 — F05 — Which of 12 populations correlate with 4 clinical variables, BH across the grid?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Which of 12 populations correlate with 4 clinical variables, BH across the grid?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const cells = fixture.cells.F05;
    const tolerance = fixture.tolerance.matrix_cell;
    const mismatches = compareResultRows(result.resultRows, cells, tolerance);
    expect(mismatches).toEqual([]);
  });

  test('AC5 FR116 FR117 — F06 — Is each population admissible (enough parent events, same panel, same gating)?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is each population admissible (enough parent events, same panel, same gating)?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const expected = fixture.expected.F06_admissible_count as number;
    const tolerance = fixture.tolerance.F06_admissible_count;
    const actual = Object.values(result.numericAnswers)[0] as number;
    expect(withinTolerance(actual, expected, tolerance)).toBe(true);
  });

  // BLOCKED on AC3/FR122 (corpus load): the cited plasmablast cutoff is corpus rule IMM-SAFE-15/16, refused ('circulating_igg4_plasmablast_count' / 'circulating_total_plasmablast_count' unregistered); the corpus is not loaded: on a clean instance all 114 entries are refused signal_not_approved (FR52, AXI-2945 FR122 check 0/114) until the AXI-2932 signal proposals are approved by a human (AC3).
  test.fixme('AC5 FR116 FR117 — F07 — Which patients exceed a cited plasmablast-count cutoff?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Which patients exceed a cited plasmablast-count cutoff?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED (route limit): B7 'Screen many outcomes' caps its outcomes slot at OPENING_TEMPLATE_MULTI_COLUMN_MAX = 24 (libs/contracts guided-analysis/opening-templates.ts); the question screens 30 populations.
  test.fixme('AC5 FR116 FR117 — F08 — Which of 30 populations differ between groups, controlling FDR across populations?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Which of 30 populations differ between groups, controlling FDR across populations?', datasetId);
    expect(result.status).toBe('completed');
  });

  test('AC5 FR116 FR117 — F10 — Do population frequencies differ by site or batch before pooling?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Do population frequencies differ by site or batch before pooling?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const cells = fixture.cells.F10;
    const tolerance = fixture.tolerance.site_mean;
    const mismatches = compareResultRows(result.resultRows, cells, tolerance);
    expect(mismatches).toEqual([]);
  });

});
