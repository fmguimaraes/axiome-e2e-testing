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
  rowsOf,
  runTemplateQuestion,
  type TemplateRun,
} from './harness/template-question';
import { generateMicrobiomeFixture } from './fixtures/microbiome';
import { bothU, rowsMentioningAll } from './fixtures/oracles';
import { spearman } from './fixtures/seeded-random';

/**
 * AXI-2945 / AXI-3194 (epic AXI-2913 — FR115–FR118, FR128, AC5; @SI-042). Microbiome (coating)
 * acceptance scenarios, one per question in `Rule-Gaps/questions.json`
 * (`axiome-docs/manual-e2e/AXI-2945-Rule-Catalogue-Acceptance-Suite.md`, Microbiome questions).
 * M01–M03, M07–M09 and M11 run on B9 / derive steps in `AXI-2945-route-questions.spec.ts`.
 *
 * FR128: every scenario drives the shipped API through `harness/template-question.ts`. Oracles
 * are brute force over the SAME rows the route reads (`fixtures/oracles.ts`).
 *
 * Run on the throwaway stack: `stacks/axi2913-acceptance/run.sh` (FR130).
 */

const TAGS = { tag: ['@SI-042', '@SI-045', '@SI-068'] };
const OPERATIONS = ['stats.mann_whitney_u', 'stats.screen_shortlist', 'stats.correlation_matrix'];
const COATING = ['taxon_a_coating_pct', 'taxon_b_coating_pct', 'taxon_c_coating_pct'];

const fixture = generateMicrobiomeFixture(294503);
const rows = fixture.rows;

let api: Api;
let t: Tenant;
let ds: { datasetId: string; dataset: AnchoredDataset };

function ran(run: TemplateRun, operations: string[]): void {
  expect(allNodesRan(run), JSON.stringify(run.nodeStatuses)).toBe(true);
  for (const op of operations) expect(run.operationsRun, `${op} ran`).toContain(op);
}

const col = (key: string, where: (r: (typeof rows)[number]) => boolean = () => true) =>
  rows.filter(where).map((r) => (r as unknown as Record<string, number>)[key]);

/** Each coating column's Spearman rho against serum IgG4, read from the row naming that column. */
function wrongCorrelations(matrix: ReadonlyArray<Record<string, unknown>>): string[] {
  return COATING.filter((c) => !rowsCarry(rowsMentioningAll(matrix, [c]), [spearman(col(c), col('igg4_serum'))], 1e-3));
}

test.describe.serial('AXI-2945 — microbiome acceptance scenarios', () => {
  test.beforeAll(async () => {
    test.setTimeout(600_000);
    api = await adminApi();
    await requireThrowawayStack('AXI-2945'); // before the first write
    t = await ensureTenant(api);
    await assertRecordedTransport(api, t);
    ds = await ingestAndAnchor(api, t, 'AXI-3194-microbiome-coating.csv', fixture.csv);
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  const ask = (question: string, templateId: string, parameters: Record<string, unknown>) =>
    runTemplateQuestion(api, t, { operations: OPERATIONS, question, templateId, parameters, ...ds });

  test('AC5 FR116 FR117 — M04 — Is the fraction of IgG4-coated bacteria higher in IgG4-RD?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Is the fraction of IgG4-coated bacteria higher in IgG4-RD?', 'T1', {
      groupingColumn: 'group', groups: ['disease', 'control'], outcome: 'taxon_a_coating_pct',
    });
    ran(run, ['stats.mann_whitney_u']);
    const u = bothU(col('taxon_a_coating_pct', (r) => r.group === 'disease'), col('taxon_a_coating_pct', (r) => r.group === 'control'));
    expect(rowsCarry(rowsOf(run, 'stats.mann_whitney_u'), u, 0.5), `U counted pair by pair: ${u}`).toBe(true);
  });

  test('AC5 FR116 FR117 — M05 — Does IgG4 coating of each reference strain differ across groups?', TAGS, async () => {
    test.setTimeout(300_000);
    // B7: the same two-group comparison per strain, the strains as ONE BH family (FR90).
    const run = await ask('Does IgG4 coating of each reference strain differ across groups?', 'B7', {
      groupingColumn: 'group', groups: ['disease', 'control'], outcomes: COATING,
    });
    ran(run, ['stats.screen_shortlist']);
    const screen = rowsOf(run, 'stats.screen_shortlist');
    const wrong = COATING.filter((c) => {
      const u = bothU(col(c, (r) => r.group === 'disease'), col(c, (r) => r.group === 'control'));
      return !rowsCarry(rowsMentioningAll(screen, [c]), u, 0.5);
    });
    expect(wrong, 'every strain row carries its own U').toEqual([]);
  });

  test('AC5 FR116 FR117 — M06 — Does coating of each reference strain correlate with serum IgG4?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Does coating of each reference strain correlate with serum IgG4?', 'T3', { x: 'igg4_serum', y: COATING });
    ran(run, ['stats.correlation_matrix']);
    expect(wrongCorrelations(rowsOf(run, 'stats.correlation_matrix'))).toEqual([]);
  });

  // BLOCKED on AC3/FR122 (corpus load): the read-depth floor is a microbiota-coating-methods-01 QC rule, refused like every corpus entry; on a clean instance all 114 corpus entries are refused signal_not_approved (FR52) until the AXI-2932 signal proposals are approved by a human (AC3).
  test.fixme('AC5 FR116 FR117 — M10 — Do all samples meet a minimum sequencing depth?', TAGS, async () => {});

  test('AC5 FR116 FR117 — M12 — Which taxa correlate with serum IgG4, BH across taxa?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Which taxa correlate with serum IgG4, BH across taxa?', 'T3', { x: 'igg4_serum', y: COATING });
    ran(run, ['stats.correlation_matrix']);
    expect(wrongCorrelations(rowsOf(run, 'stats.correlation_matrix'))).toEqual([]);
  });
});
