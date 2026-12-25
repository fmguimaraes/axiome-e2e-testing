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
  rowsCarry,
  rowsMention,
  rowsOf,
  runTemplateQuestion,
  type TemplateRun,
} from './harness/template-question';
import { generateFlowFixture } from './fixtures/flow';
import { bothU, kruskalH, rowsMentioningAll } from './fixtures/oracles';
import { spearman } from './fixtures/seeded-random';

/**
 * AXI-2945 / AXI-3194 (epic AXI-2913 — FR115–FR118, FR128, AC5; @SI-042). Flow acceptance
 * scenarios, one per question in `Rule-Gaps/questions.json`
 * (`axiome-docs/manual-e2e/AXI-2945-Rule-Catalogue-Acceptance-Suite.md`, Flow questions).
 *
 * FR128: every scenario drives the shipped API through `harness/template-question.ts`. Oracles
 * are brute force over the SAME rows the route reads (`fixtures/oracles.ts`). A question whose
 * chain is not a guided route is `test.fixme` with a `BLOCKED on` line (FR131).
 *
 * Run on the throwaway stack: `stacks/axi2913-acceptance/run.sh` (FR130).
 */

const TAGS = { tag: ['@SI-042', '@SI-045', '@SI-068'] };
const OPERATIONS = ['stats.mann_whitney_u', 'stats.kruskal_wallis', 'stats.dunn_posthoc', 'stats.correlation_matrix'];
const GROUPS = ['control', 'inactive', 'active'] as const;
const SITES = ['site_a', 'site_b', 'site_c'] as const;
const POPULATIONS = Array.from({ length: 12 }, (_, p) => `pop_${p}`);
const CLINICAL = Array.from({ length: 4 }, (_, c) => `clin_${c}`);

const fixture = generateFlowFixture(294502);
const rows = fixture.rows;

let api: Api;
let t: Tenant;
let ds: { datasetId: string; dataset: AnchoredDataset };

function ran(run: TemplateRun, operations: string[]): void {
  expect(allNodesRan(run), JSON.stringify(run.nodeStatuses)).toBe(true);
  for (const op of operations) expect(run.operationsRun, `${op} ran`).toContain(op);
}

const col = (key: string, where: (r: (typeof rows)[number]) => boolean = () => true) => rows.filter(where).map((r) => r[key] as number);

test.describe.serial('AXI-2945 — flow acceptance scenarios', () => {
  test.beforeAll(async () => {
    test.setTimeout(600_000);
    api = await adminApi();
    await requireThrowawayStack('AXI-2945'); // before the first write
    t = await ensureTenant(api);
    await assertRecordedTransport(api, t);
    ds = await ingestAndAnchor(api, t, 'AXI-3194-flow.csv', fixture.csv);
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  const ask = (question: string, templateId: string, parameters: Record<string, unknown>) =>
    runTemplateQuestion(api, t, { operations: OPERATIONS, question, templateId, parameters, ...ds });

  test('AC5 FR116 FR117 — F01 — Are circulating plasmablast frequencies higher in active IgG4-RD than in healthy controls?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Are circulating plasmablast frequencies higher in active IgG4-RD than in healthy controls?', 'T1', {
      groupingColumn: 'group', groups: ['active', 'control'], outcome: 'plasmablast_pct_baseline',
    });
    ran(run, ['stats.mann_whitney_u']);
    const u = bothU(col('plasmablast_pct_baseline', (r) => r.group === 'active'), col('plasmablast_pct_baseline', (r) => r.group === 'control'));
    expect(rowsCarry(rowsOf(run, 'stats.mann_whitney_u'), u, 0.5), `U counted pair by pair: ${u}`).toBe(true);
  });

  test('AC5 FR116 FR117 — F02 — Do CD4+ cytotoxic T lymphocyte frequencies differ across controls, inactive and active disease?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Do CD4+ cytotoxic T lymphocyte frequencies differ across controls, inactive and active disease?', 'T2', {
      groupingColumn: 'group', groups: [...GROUPS], outcome: 'cd4_ctl_pct', posthoc: 'always',
    });
    ran(run, ['stats.kruskal_wallis', 'stats.dunn_posthoc']);
    const h = kruskalH(GROUPS.map((g) => col('cd4_ctl_pct', (r) => r.group === g)));
    expect(rowsCarry(rowsOf(run, 'stats.kruskal_wallis'), [h], 1e-3), `H over the three groups: ${h}`).toBe(true);
    for (const g of GROUPS) expect(rowsMention(rowsOf(run, 'stats.dunn_posthoc'), g), `${g} in a Dunn pair`).toBe(true);
  });

  // BLOCKED on a route (FR128, AXI-3194): a within-subject paired comparison with no groups (planner compare_paired → stats.wilcoxon_signed_rank) is not a guided template route — B14 compares the CHANGE BETWEEN ≥2 groups on a long visit table, T1/T2 compare independent groups. Needs a route decision (owner): a paired template, or a planner leg in the template-question harness.
  test.fixme('AC5 FR116 FR117 — F03 — Do plasmablast frequencies fall after rituximab within the same patients?', TAGS, async () => {});

  test('AC5 FR116 FR117 — F04 — Do Tfh2 frequencies correlate with serum IgG4?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Do Tfh2 frequencies correlate with serum IgG4?', 'T3', { x: 'tfh2_pct', y: ['igg4_serum'] });
    ran(run, ['stats.correlation_matrix']);
    const rho = spearman(col('tfh2_pct'), col('igg4_serum'));
    expect(rowsCarry(rowsOf(run, 'stats.correlation_matrix'), [rho], 1e-3), `Spearman: ${rho}`).toBe(true);
  });

  test('AC5 FR116 FR117 — F05 — Which of 12 populations correlate with 4 clinical variables, BH across the grid?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Which of 12 populations correlate with 4 clinical variables, BH across the grid?', 'T5', { references: POPULATIONS, y: CLINICAL });
    ran(run, ['stats.correlation_matrix']);
    const matrix = rowsOf(run, 'stats.correlation_matrix');
    const wrong: string[] = [];
    for (const p of POPULATIONS) {
      for (const c of CLINICAL) {
        const rho = spearman(col(p), col(c));
        if (!rowsCarry(rowsMentioningAll(matrix, [p, c]), [rho], 1e-3)) wrong.push(`${p}×${c} (${rho.toFixed(4)})`);
      }
    }
    expect(wrong, 'every one of the 48 cells carries its own Spearman rho').toEqual([]);
  });

  // BLOCKED on a route (FR128, AXI-3194) and on AC3/FR122: per-population admissibility is a qc.rule_gate over the corpus QC rules (IMM-QC / IMM-CMP), not a guided template route, and those rules are refused signal_not_approved like all 114 corpus entries until a human approves the AXI-2932 signal proposals.
  test.fixme('AC5 FR116 FR117 — F06 — Is each population admissible (enough parent events, same panel, same gating)?', TAGS, async () => {});

  // BLOCKED on AC3/FR122 (corpus load): the cited plasmablast cutoff is corpus rule IMM-SAFE-15/16, refused ('circulating_igg4_plasmablast_count' / 'circulating_total_plasmablast_count' unregistered) like all 114 corpus entries (signal_not_approved until a human approves the AXI-2932 proposals).
  test.fixme('AC5 FR116 FR117 — F07 — Which patients exceed a cited plasmablast-count cutoff?', TAGS, async () => {});

  // BLOCKED (route limit): B7 'Screen many outcomes' caps its outcomes slot at OPENING_TEMPLATE_MULTI_COLUMN_MAX = 24 (libs/contracts guided-analysis/opening-templates.ts); the question screens 30 populations.
  test.fixme('AC5 FR116 FR117 — F08 — Which of 30 populations differ between groups, controlling FDR across populations?', TAGS, async () => {});

  test('AC5 FR116 FR117 — F10 — Do population frequencies differ by site or batch before pooling?', TAGS, async () => {
    test.setTimeout(300_000);
    // T2 across the three sites (the planner's variance-components chain is not a guided route).
    const run = await ask('Do population frequencies differ by site or batch before pooling?', 'T2', {
      groupingColumn: 'site', groups: [...SITES], outcome: 'cd4_ctl_pct', posthoc: 'always',
    });
    ran(run, ['stats.kruskal_wallis']);
    const h = kruskalH(SITES.map((s) => col('cd4_ctl_pct', (r) => r.site === s)));
    expect(rowsCarry(rowsOf(run, 'stats.kruskal_wallis'), [h], 1e-3), `H over the three sites: ${h}`).toBe(true);
  });
});
