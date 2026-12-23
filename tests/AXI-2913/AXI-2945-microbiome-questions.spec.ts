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

  // BLOCKED on AC3/FR122 (corpus load): the read-depth floor is a microbiota-coating-methods-01 QC rule, refused like every corpus entry; the corpus is not loaded: on a clean instance all 114 entries are refused signal_not_approved (FR52, AXI-2945 FR122 check 0/114) until the AXI-2932 signal proposals are approved by a human (AC3).
  test.fixme('AC5 FR116 FR117 — M10 — Do all samples meet a minimum sequencing depth?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Do all samples meet a minimum sequencing depth?', datasetId);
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
