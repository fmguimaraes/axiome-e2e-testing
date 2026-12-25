import { test } from '@playwright/test';

/**
 * AXI-2945 / AXI-3194 (epic AXI-2913 — FR115–FR118, FR128, AC5; @SI-042). RNA-seq acceptance
 * scenarios, one per question in `Rule-Gaps/questions.json`
 * (`axiome-docs/manual-e2e/AXI-2945-Rule-Catalogue-Acceptance-Suite.md`, RNA-seq questions).
 * R03 and R05 run on B13 / B16 in `AXI-2945-route-questions.spec.ts`.
 *
 * FR128 (AXI-3194): a scenario may only drive the shipped API through
 * `harness/template-question.ts`. The remaining four answer from a filtered DE table (a count, a
 * top-N, a QC rule, a derived classification): no guided template route returns that, so each is
 * `test.fixme` with its `BLOCKED on` line (FR131). The authoring-wave harness that pretended to
 * drive them (`guided-flow.ts`, routes the gateway never served) is deleted.
 */

const TAGS = { tag: ['@SI-042', '@SI-045', '@SI-068'] };

test.describe('AXI-2945 — RNA-seq acceptance scenarios', () => {
  // BLOCKED on a route (FR128, AXI-3194): the hit count is Summary rule RIAZ-SUM-DE-01 / SUM-COUNT-01 (describe.count over a filtered DE table), a planner/rule chain; no guided template or plan step returns a filtered count. Needs a route decision (owner).
  test.fixme('AC5 FR116 FR117 — R01 — How many genes pass padj < 0.05 and |log2FC| ≥ 1?', TAGS, async () => {});

  // BLOCKED on a route (FR128, AXI-3194): the top-N list is Summary rule SUM-TOPN-FILTERED-01 (describe.top_n), a planner/rule chain; no guided template or plan step returns a ranked list. Needs a route decision (owner).
  test.fixme('AC5 FR116 FR117 — R02 — What are the top 20 up-regulated significant genes?', TAGS, async () => {});

  // BLOCKED on a route (FR128, AXI-3194): DE-table well-formedness is QC rule RIAZ-QC-DE-01 (a qc.rule_gate), not a guided template route. Needs a route decision (owner).
  test.fixme('AC5 FR116 FR117 — R04 — Is the DE table well-formed (padj in [0,1], no duplicate genes)?', TAGS, async () => {});

  // BLOCKED (no route returns a derived classification): the two_column_classification derive step exists (AXI-2943) but a derived column fills only measure slots (PLAN_STEP_ROUTES: grouping roles take classify/latent_class only), and no route answers with the derived table alone.
  test.fixme('AC5 FR116 FR117 — R06 — Which genes are up, down or not significant by padj and log2FC together?', TAGS, async () => {});
});
