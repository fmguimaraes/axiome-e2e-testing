import { test, expect } from '@playwright/test';
import { adminApi } from './harness/api';
import { ensureTenant2913, type Tenant } from './harness/tenant';
import { uploadCsvAndLink, runGuidedQuestion, withinTolerance, compareResultRows } from './harness/guided-flow';
import { generateRnaseqFixture } from './fixtures/rnaseq';

/**
 * AXI-2945 (epic AXI-2913 — FR115, FR116, FR117, FR118, FR119, AC1, AC2, AC5; @SI-042). Rnaseq acceptance
 * scenarios — one per question in `Rule-Gaps/questions.json`, matching
 * `axiome-docs/manual-e2e/AXI-2945-Rule-Catalogue-Acceptance-Suite.md` (Rnaseq questions section).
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

test.describe('AXI-2945 — rnaseq acceptance scenarios', () => {
  let api: ReturnType<typeof adminApi> extends Promise<infer T> ? T : never;
  let tenant: Tenant;
  let datasetId: string;
  const fixture = generateRnaseqFixture(294504);

  test.beforeAll(async () => {
    api = await adminApi();
    tenant = await ensureTenant2913(api);
    datasetId = await uploadCsvAndLink(api, tenant, 'rnaseq-AXI-2945.csv', fixture.csv);
  });

  test.afterAll(async () => {
    await api.ctx.dispose();
  });

  test('AC5 FR116 FR117 — R01 — How many genes pass padj < 0.05 and |log2FC| ≥ 1?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'How many genes pass padj < 0.05 and |log2FC| ≥ 1?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const expected = fixture.expected.R01_hit_count as number;
    const tolerance = fixture.tolerance.R01_hit_count;
    const actual = Object.values(result.numericAnswers)[0] as number;
    expect(withinTolerance(actual, expected, tolerance)).toBe(true);
  });

  test('AC5 FR116 FR117 — R02 — What are the top 20 up-regulated significant genes?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'What are the top 20 up-regulated significant genes?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const cells = fixture.cells.R02;
    const tolerance = fixture.tolerance.R02_log2fc;
    const mismatches = compareResultRows(result.resultRows, cells, tolerance);
    expect(mismatches).toEqual([]);
  });

  // BLOCKED on AXI-2929 (Gene-set over-representation): No enrichment operation
  test.fixme('AC5 FR116 FR117 — R03 — Is an interferon gene set over-represented among significant genes?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is an interferon gene set over-represented among significant genes?', datasetId);
    expect(result.status).toBe('completed');
  });

  test('AC5 FR116 FR117 — R04 — Is the DE table well-formed (padj in [0,1], no duplicate genes)?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Is the DE table well-formed (padj in [0,1], no duplicate genes)?', datasetId);
    expect(result.status).toBe('completed');
    expect(result.operationsRun.length).toBeGreaterThan(0);
    const expected = fixture.expected.R04_qc_total_genes as number;
    const tolerance = fixture.tolerance.R04_qc_total_genes;
    const actual = Object.values(result.numericAnswers)[0] as number;
    expect(withinTolerance(actual, expected, tolerance)).toBe(true);
  });

  // BLOCKED on AXI-2940 (Change-then-compare and join-then-compare routes): join.attach exists only as a carrier; no template chains join → cross-count → test
  test.fixme('AC5 FR116 FR117 — R05 — Do two contrasts agree in direction for shared genes?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Do two contrasts agree in direction for shared genes?', datasetId);
    expect(result.status).toBe('completed');
  });

  // BLOCKED on AXI-2923 (Row derivation): A Feature declaration binds one measure; a two-column classification cannot be declared
  test.fixme('AC5 FR116 FR117 — R06 — Which genes are up, down or not significant by padj and log2FC together?', TAGS, async () => {
    const result = await runGuidedQuestion(api, tenant, 'Which genes are up, down or not significant by padj and log2FC together?', datasetId);
    expect(result.status).toBe('completed');
  });

});
