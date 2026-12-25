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
import { generateClinicalFixture } from './fixtures/clinical';
import { bothU, kruskalH, partialSpearman } from './fixtures/oracles';
import { spearman } from './fixtures/seeded-random';

/**
 * AXI-2945 / AXI-3194 (epic AXI-2913 — FR115–FR118, FR128, AC5; @SI-042). Clinical acceptance
 * scenarios, one per question in `Rule-Gaps/questions.json`
 * (`axiome-docs/manual-e2e/AXI-2945-Rule-Catalogue-Acceptance-Suite.md`, Clinical questions).
 *
 * FR128 (AXI-3194): every scenario drives the SHIPPED API through `harness/template-question.ts`
 * (recorded question reading → template match → compile → governed run → result page). The
 * authoring-wave harness (`guided-flow.ts`, routes the gateway never served) is deleted.
 *
 * Every oracle is computed by brute force over the SAME rows the route reads (the whole uploaded
 * table — `fixtures/oracles.ts`), never by the kernel under test. A result column's name is not
 * assumed: `rowsCarry` looks for the expected number in any numeric cell of that operation's rows.
 *
 * A question whose chain is not a guided route (a planner-only describe intent, a QC rule gate)
 * is `test.fixme` with a `BLOCKED on` line naming why (FR131): FR128 admits only the template path.
 *
 * Run on the throwaway stack: `stacks/axi2913-acceptance/run.sh` (FR130).
 */

const TAGS = { tag: ['@SI-042', '@SI-045', '@SI-068'] };
const OPERATIONS = ['stats.mann_whitney_u', 'stats.kruskal_wallis', 'stats.dunn_posthoc', 'stats.correlation_matrix', 'stats.partial_correlation'];

const fixture = generateClinicalFixture(294501);
const rows = fixture.rows;
const PHENOTYPES = ['pancreato_hepato_biliary', 'retroperitoneal_aortic', 'head_neck_limited', 'mikulicz_systemic'] as const;

let api: Api;
let t: Tenant;
let ds: { datasetId: string; dataset: AnchoredDataset };

function ran(run: TemplateRun, operations: string[]): void {
  expect(allNodesRan(run), JSON.stringify(run.nodeStatuses)).toBe(true);
  for (const op of operations) expect(run.operationsRun, `${op} ran`).toContain(op);
}

const col = (key: keyof (typeof rows)[number], where: (r: (typeof rows)[number]) => boolean = () => true) =>
  rows.filter(where).map((r) => r[key] as number);

test.describe.serial('AXI-2945 — clinical acceptance scenarios', () => {
  test.beforeAll(async () => {
    test.setTimeout(600_000); // hooks are governed by setTimeout, never describe.configure
    api = await adminApi();
    await requireThrowawayStack('AXI-2945'); // before the first write
    t = await ensureTenant(api);
    await assertRecordedTransport(api, t);
    ds = await ingestAndAnchor(api, t, 'AXI-3194-clinical.csv', fixture.csv);
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  const ask = (question: string, templateId: string, parameters: Record<string, unknown>) =>
    runTemplateQuestion(api, t, { operations: OPERATIONS, question, templateId, parameters, ...ds });

  test('AC5 FR116 FR117 — C01 — Is serum IgG4 higher in IgG4-RD than in disease mimickers?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Is serum IgG4 higher in IgG4-RD than in disease mimickers?', 'T1', {
      groupingColumn: 'group', groups: ['igg4_rd', 'mimicker'], outcome: 'igg4_serum_baseline',
    });
    ran(run, ['stats.mann_whitney_u']);
    const u = bothU(col('igg4_serum_baseline', (r) => r.group === 'igg4_rd'), col('igg4_serum_baseline', (r) => r.group === 'mimicker'));
    expect(rowsCarry(rowsOf(run, 'stats.mann_whitney_u'), u, 0.5), `U counted pair by pair: ${u}`).toBe(true);
  });

  test('AC5 FR116 FR117 — C02 — Does serum IgG4 differ across the four clinical phenotype groups (pancreato-hepato-biliary, retroperitoneal/aortic, head and neck-limited, Mikulicz/systemic)?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Does serum IgG4 differ across the four clinical phenotype groups (pancreato-hepato-biliary, retroperitoneal/aortic, head and neck-limited, Mikulicz/systemic)?', 'T2', {
      groupingColumn: 'phenotype_group', groups: [...PHENOTYPES], outcome: 'igg4_serum_baseline', posthoc: 'always',
    });
    ran(run, ['stats.kruskal_wallis', 'stats.dunn_posthoc']);
    const h = kruskalH(PHENOTYPES.map((p) => col('igg4_serum_baseline', (r) => r.phenotype_group === p)));
    expect(rowsCarry(rowsOf(run, 'stats.kruskal_wallis'), [h], 1e-3), `H over the four phenotypes: ${h}`).toBe(true);
    const pairs = rowsOf(run, 'stats.dunn_posthoc');
    for (const p of PHENOTYPES) expect(rowsMention(pairs, p), `${p} in a Dunn pair`).toBe(true);
  });

  test('AC5 FR116 FR117 — C03 — Does baseline serum IgG4 correlate with the IgG4-RD Responder Index?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Does baseline serum IgG4 correlate with the IgG4-RD Responder Index?', 'T3', {
      x: 'igg4_serum_baseline', y: ['responder_index_baseline'],
    });
    ran(run, ['stats.correlation_matrix']);
    const rho = spearman(col('igg4_serum_baseline'), col('responder_index_baseline'));
    expect(rowsCarry(rowsOf(run, 'stats.correlation_matrix'), [rho], 1e-3), `Spearman over all rows: ${rho}`).toBe(true);
  });

  test('AC5 FR116 FR117 — C04 — Does plasmablast count correlate with the Responder Index once serum IgG4 is accounted for?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Does plasmablast count correlate with the Responder Index once serum IgG4 is accounted for?', 'T4', {
      x: 'plasmablast_count', y: ['responder_index_baseline'], adjustFor: 'igg4_serum_baseline',
    });
    ran(run, ['stats.partial_correlation']);
    const partial = partialSpearman(col('plasmablast_count'), col('responder_index_baseline'), col('igg4_serum_baseline'));
    expect(rowsCarry(rowsOf(run, 'stats.partial_correlation'), [partial], 1e-3), `partial Spearman: ${partial}`).toBe(true);
  });

  // BLOCKED on AC3/FR122 (corpus load): the cited 135 mg/dL classification is corpus Feature rule IMM-SAFE-06 (igg4-cutoffs-01), refused because 'serum_igg4_concentration' is unregistered; on a clean instance all 114 corpus entries are refused signal_not_approved (FR52) until the AXI-2932 signal proposals are approved by a human (AC3). Also B10 takes no plan step (PLAN_STEP_ROUTES.B10 = NONE).
  test.fixme('AC5 FR116 FR117 — C05 — What proportion of patients have serum IgG4 above the laboratory upper limit (135 mg/dL), with a 95% CI?', TAGS, async () => {});

  // BLOCKED on AC3/FR122 (corpus load): the elevated-IgG4 classification (IMM-SAFE-06) is not a loaded rule (all 114 corpus entries refused signal_not_approved until a human approves the AXI-2932 signal proposals). The count_true derive step exists (AXI-2943) but B10 takes no plan step (PLAN_STEP_ROUTES.B10 = NONE).
  test.fixme('AC5 FR116 FR117 — C06 — Is elevated serum IgG4 associated with involvement of two or more organs?', TAGS, async () => {});

  // BLOCKED on a route (FR128, AXI-3194): a within-subject paired comparison with no groups (planner compare_paired → stats.wilcoxon_signed_rank) is not a guided template route — B14 compares the CHANGE BETWEEN ≥2 groups (B14.grouping), T1/T2 compare independent groups. Needs a route decision (owner): a paired template, or a planner leg in the template-question harness.
  test.fixme('AC5 FR116 FR117 — C07 — Did serum IgG4 fall from baseline to month 6 after rituximab?', TAGS, async () => {});

  // BLOCKED on AC3/FR122 (corpus load): B14's classify-after-change step exists (AXI-2940 FR98) but needs a published responder rule; corpus IMM-SAFE-41 is refused ('igg4_rd_ri_decline_from_baseline' unregistered) like all 114 corpus entries (signal_not_approved until a human approves the AXI-2932 proposals).
  test.fixme('AC5 FR116 FR117 — C08 — What fraction of patients reached a Responder Index response (decline of ≥2 points) at month 6?', TAGS, async () => {});

  // BLOCKED on AC3/FR122 (corpus load): B6 takes a classify step for its grouping, but the elevated-baseline-IgG4 rule (IMM-SAFE-06) is not loaded (all 114 corpus entries refused signal_not_approved until a human approves the AXI-2932 proposals).
  test.fixme('AC5 FR116 FR117 — C09 — Is time to first relapse shorter in patients with elevated baseline serum IgG4?', TAGS, async () => {});

  // BLOCKED (no route fits): B10's logistic model needs a categorical exposure (its grouping column) and takes continuous predictors only as covariates; the question has two continuous predictors and no exposure group, and no other route fits a binary outcome on continuous predictors. Needs a route decision (owner), not a fixture.
  test.fixme('AC5 FR116 FR117 — C11 — Do baseline eosinophil count and serum IgE predict relapse (odds ratio)?', TAGS, async () => {});

  // BLOCKED on FR84 by owner ruling (AXI-2936): sensitivity/specificity at a chosen cutoff come from stats.cutoff_tally, run only after a human captures a CutoffChoice — never compiled into a plan — and the cited 135 mg/dL cutoff (corpus IMM-SAFE-06, EC28) is not loaded (all 114 corpus entries refused signal_not_approved until a human approves the AXI-2932 proposals).
  test.fixme('AC5 FR116 FR117 — C13 — What are the sensitivity and specificity of serum IgG4 >135 mg/dL against the ACR/EULAR 2019 classification?', TAGS, async () => {});

  test('AC5 FR116 FR117 — C15 — Are complement C3 levels lower in patients with kidney involvement?', TAGS, async () => {
    test.setTimeout(300_000);
    const run = await ask('Are complement C3 levels lower in patients with kidney involvement?', 'T1', {
      groupingColumn: 'kidney_involvement', groups: ['involved', 'not_involved'], outcome: 'complement_c3',
    });
    ran(run, ['stats.mann_whitney_u']);
    const u = bothU(col('complement_c3', (r) => r.kidney_involvement === 'involved'), col('complement_c3', (r) => r.kidney_involvement === 'not_involved'));
    expect(rowsCarry(rowsOf(run, 'stats.mann_whitney_u'), u, 0.5), `U counted pair by pair: ${u}`).toBe(true);
  });

  // BLOCKED (no rule, no step): B10 needs hypocomplementemia as a categorical column, B10 takes no plan step (PLAN_STEP_ROUTES.B10 = NONE), and no seeded or corpus rule classifies complement C3.
  test.fixme('AC5 FR116 FR117 — C16 — Is hypocomplementemia more frequent in patients with kidney involvement?', TAGS, async () => {});

  // BLOCKED on a route (FR128, AXI-3194): per-group median and IQR is the planner-only describe intent (describe.grouped_aggregate); no guided template or plan step returns a descriptive table — T1's result carries U, p, effect size and AUC only (checked on the isolated run, 2026-12-24). Needs a route decision (owner).
  test.fixme('AC5 FR116 FR117 — C19 — What is the median and IQR of serum IgG4 in each disease group?', TAGS, async () => {});

  // BLOCKED on a route (FR128, AXI-3194): subject visit coverage is the planner-only describe intent describe_subject_coverage; no guided template or plan step answers a describe question, and the template-question harness admits only the template path. Needs a route decision (owner).
  test.fixme('AC5 FR116 FR117 — C20 — How many subjects have baseline, month-6 and month-12 visits?', TAGS, async () => {});

  // BLOCKED on AC3/FR122 (corpus load): the ratio derive step exists (AXI-2943) but the 10% IgG4/IgG cutoff is corpus rule IMM-SAFE-04/05, refused ('serum_igg4_igg_ratio' unregistered) like all 114 corpus entries (signal_not_approved until a human approves the AXI-2932 proposals).
  test.fixme('AC5 FR116 FR117 — C21 — Is a serum IgG4/IgG ratio above 10% associated with an IgG4-RD diagnosis?', TAGS, async () => {});

  // BLOCKED on a route (FR128, AXI-3194): a below-LLOQ count per group is the planner-only describe intent describe_below_limit_count; no guided template or plan step answers it, and the template-question harness admits only the template path. Needs a route decision (owner).
  test.fixme('AC5 FR116 FR117 — C26 — How many serum IgG4 values fall below the assay LLOQ in each group?', TAGS, async () => {});

  // BLOCKED on AC3/FR122 (corpus load): the prozone guard is corpus QC rule IMM-SAFE-03 / IMM-SAFE-42, refused ('serum_igg4_assay_dilution_checked' unregistered) like all 114 corpus entries (signal_not_approved until a human approves the AXI-2932 proposals).
  test.fixme('AC5 FR116 FR117 — C27 — Are serum IgG4 values interpretable, i.e. was the prozone effect excluded by dilution?', TAGS, async () => {});

  // BLOCKED (no template binds an interpretation): result-page-verdict.ts reads OpeningTemplateDescriptor.interpretationRule and no opening template declares one, so every verdict is 'unbound'; the corpus interpretation rules (AXI-2933) are also not loaded.
  test.fixme('AC5 FR116 FR117 — C28 — Is the difference in serum IgG4 between groups significant AND large enough to matter, stated as a governed sentence?', TAGS, async () => {});
});
