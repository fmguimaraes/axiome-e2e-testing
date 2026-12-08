import { test, expect, type Page } from '@playwright/test';
import { adminApi, adminToken, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { approveCarriersFor } from '../AXI-1762/seeded-rule-approval';
import { silenceTours } from '../AXI-1904/harness/tours';
import { compileTemplate, ingestCsvFixture } from '../AXI-2308/harness/opening-templates';
import { answered, askQuestion, choose, gotoSettled, seedScope, stubWizardRoutes } from '../AXI-2308/harness/new-analysis';
import { launchAndDrain, wizardBody } from '../AXI-2308/harness/result-page';

/**
 * AXI-2942 (epic AXI-2913 — Rule Catalogue Completion, A21, FR105, FR108, FR125/FR126, D8).
 * T1/T2 gain a `method` choice (slotKinds-only — never `clarificationSlots`, matching the
 * pre-existing `alternative`/`familyScope`/T5-`method` precedent, `VERSION_GATED_CHOICE_SLOTS`
 * in `opening-templates.service.spec.ts`, because T1@0.3/T2@0.3's content hash is already
 * owner-approved and pinned): mann_whitney_u <-> unpaired_ttest on T1, kruskal_wallis <->
 * one_way_anova on T2. The non-default option omits the other's operation node
 * (`omitsOperations`), which is functionally required — not cosmetic — because
 * `compileChartPresets` refuses a plan outright when a declared preset's cited operation has
 * zero matching nodes, unless that operation is omitted.
 *
 * Scenarios: `axiome-docs/manual-e2e/AXI-2942-Method-Choices-And-Declared-Boundary.md` §4.1,
 * §4.2, §5.1, §5.2. Out of scope here (no dedicated wizard surface, covered by back-end unit
 * tests instead): `compare_paired`'s method choice and `stratify.explicit_groups`
 * (`stratify_boundary`). Also out of scope: T3's `correlation_trimmed` sensitivity and FR107's
 * `check.distribution_shape` display (both explicitly deferred — see the story's design note,
 * `axiome-docs/04 - architecture/rule-system/design-notes/AXI-2942-method-choices-and-declared-boundary.md`).
 *
 * Known, logged limitation this spec does NOT regress-test for (there is nothing to assert):
 * the alternate method's run has no dedicated chart preset today — T1/T2 keep their single,
 * already-approved preset, which the compiler skips (never refuses) when the alternate method
 * omits its cited operation.
 *
 * Run: `BASE_URL=<Vite serving the branch> API_BASE_URL=<its gateway> E2E_TEST_EMAIL=<platform
 * admin> npx playwright test tests/AXI-2913/AXI-2942-* --project=chromium` (the `setup` project
 * writes `.auth/`). Never against the shared demo gateway (:3000): it approves seeded carriers
 * (append-only).
 */

const FIXTURE = 'opening-templates-paul-header.csv';
const GROUPING = 'sexe';
const OUTCOME = 'igg4_g_l';
const MWU = 'stats.mann_whitney_u';
const TTEST = 'stats.unpaired_ttest';
const CLUSTER = 'cluster_selon_acr_eular_2019';
const KW = 'stats.kruskal_wallis';
const ANOVA = 'stats.one_way_anova';
const DUNN = 'stats.dunn_posthoc';
const QUESTION = `Does ${OUTCOME} differ between ${GROUPING}?`;
const UI_READ = answered(QUESTION, 'compare_groups', [['outcome', OUTCOME, 'IgG4'], ['groupingColumn', GROUPING, GROUPING]]);

let api: Api;
let t: Tenant;
let dataset: AnchoredDataset;

const nodeOf = (plan: any, operationId: string) => plan.nodes.find((n: any) => n.operation?.operationId === operationId);
const operationsOf = (plan: any) => plan.nodes.filter((n: any) => n.operation).map((n: any) => n.operation.operationId);

const t1Parameters = (method?: string) => ({
  datasetId: dataset.datasetId,
  groupingColumn: GROUPING,
  groups: ['F', 'M'],
  outcome: OUTCOME,
  ...(method ? { method } : {}),
});

const t2Parameters = (method?: string) => ({
  datasetId: dataset.datasetId,
  groupingColumn: CLUSTER,
  outcome: OUTCOME,
  ...(method ? { method } : {}),
});

interface TrackedEvent {
  event: string;
  props?: Record<string, unknown>;
}

/** Every analytics event the page POSTs from now on (FR125/FR126 — read off the wire, never mocked). */
function captureEvents(page: Page): TrackedEvent[] {
  const events: TrackedEvent[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'POST' || !/\/api\/v1\/events(?:\?|$)/.test(r.url())) return;
    const body = r.postDataJSON() as { events?: TrackedEvent[] } | null;
    events.push(...(body?.events ?? []));
  });
  return events;
}

async function openWizardAtDecide(page: Page): Promise<void> {
  await seedScope(page, t);
  await stubWizardRoutes(page, { suggestion: { kind: 'answer', body: { ...UI_READ, callId: 'call-axi-2942' } } });
  await gotoSettled(page, `/new-analysis?datasetId=${dataset.datasetId}`);
  await askQuestion(page, QUESTION);
  await choose(page, 'na-choice-compare_groups');
  await choose(page, 'na-choice-T1');
  await choose(page, 'na-read-confirm');
}

test.describe.serial('AXI-2942 T1/T2 method choice — parametric vs non-parametric @SI-045 @SI-017', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    api = await adminApi();
    t = await ensureTenant(api);
    const datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
    await approveCarriersFor([MWU, TTEST, KW, ANOVA, DUNN]);
    await silenceTours(await adminToken());
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('FR105 — AXI-2942.1 T1 absent/default method compiles mann_whitney_u, with its one chart preset citing it @SI-045', async () => {
    // Act
    const absent = await compileTemplate(api, t, dataset, 'T1', t1Parameters());
    const defaulted = await compileTemplate(api, t, dataset, 'T1', t1Parameters('mann_whitney_u'));

    // Assert
    for (const res of [absent, defaulted]) expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    expect(absent.body.plan.planId).toBe(defaulted.body.plan.planId);
    expect(operationsOf(absent.body.plan)).toContain(MWU);
    expect(operationsOf(absent.body.plan)).not.toContain(TTEST);
    const mwuId = nodeOf(absent.body.plan, MWU).id;
    for (const preset of absent.body.chartPresets) {
      for (const panel of preset.panels) expect(panel.citedPlanNodeIds).toContain(mwuId);
    }
  });

  test('FR105 — AXI-2942.2 T1 declares unpaired_ttest: the plan swaps operation, omits mann_whitney_u, still compiles @SI-045', async () => {
    // Act
    const compiled = await compileTemplate(api, t, dataset, 'T1', t1Parameters('unpaired_ttest'));

    // Assert
    expect(compiled.body.ok, JSON.stringify(compiled.body)).toBe(true);
    const ops = operationsOf(compiled.body.plan);
    expect(ops).toContain(TTEST);
    expect(ops).not.toContain(MWU);
  });

  test('FR105 — AXI-2942.3 an undeclared T1 method value is GUARD_UNMET before compile, never a 500 @SI-045', async () => {
    // Act
    const unknown = await compileTemplate(api, t, dataset, 'T1', t1Parameters('regression_discontinuity'));

    // Assert
    expect(unknown.status, JSON.stringify(unknown.body)).toBeLessThan(300);
    expect(unknown.body).toMatchObject({ ok: false, code: 'GUARD_UNMET' });
  });

  test('FR105 — AXI-2942.4 T2 declares one_way_anova: the plan swaps the omnibus operation; Dunn stays the post-hoc regardless @SI-045', async () => {
    // Act
    const absent = await compileTemplate(api, t, dataset, 'T2', t2Parameters());
    const parametric = await compileTemplate(api, t, dataset, 'T2', t2Parameters('one_way_anova'));

    // Assert
    for (const res of [absent, parametric]) expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
    expect(operationsOf(absent.body.plan)).toEqual(expect.arrayContaining([KW, DUNN]));
    const parametricOps = operationsOf(parametric.body.plan);
    expect(parametricOps).toContain(ANOVA);
    expect(parametricOps).not.toContain(KW);
    // known limitation (logged in the design note): Dunn stays the post-hoc either way —
    // no parametric (Tukey-style) post-hoc operation is registered yet.
    expect(parametricOps).toContain(DUNN);
  });

  test('FR105 FR125 FR126 AXI-2942.5 — the wizard asks a Method question on T1, independent of the clarification-slot hash @SI-066', async ({ page }) => {
    // Arrange
    const events = captureEvents(page);
    await openWizardAtDecide(page);

    // Act — the wizard-asked choice is slotKinds-only (never a clarificationSlots entry)
    const decide = page.getByTestId('na-step-decide-method');
    await expect(decide).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('na-choice-0')).toBeVisible();

    // Assert §5.1 — re-selecting the already-default option fires nothing (FR126)
    await choose(page, 'na-choice-0');
    await page.waitForTimeout(1_000);
    expect(events.some((e) => e.event === 'analysis_method_declared')).toBe(false);
  });

  test('FR105 FR125 FR126 AXI-2942.6 — declaring the alternate method fires analysis_method_declared exactly once, with no question/column/data value @SI-066', async ({ page }) => {
    // Arrange
    const events = captureEvents(page);
    await openWizardAtDecide(page);

    // Act — choose the non-default (parametric) method option
    const decide = page.getByTestId('na-step-decide-method');
    await expect(decide).toBeVisible({ timeout: 30_000 });
    await choose(page, 'na-choice-1');

    // Assert — exactly one event, carrying only template id + method
    await expect
      .poll(() => events.filter((e) => e.event === 'analysis_method_declared').length, { timeout: 20_000 })
      .toBe(1);
    const fired = events.find((e) => e.event === 'analysis_method_declared')!;
    expect(fired.props).toMatchObject({ method: 'unpaired_ttest', template_id: 'T1' });
    expect(JSON.stringify(fired)).not.toContain(QUESTION);
    expect(JSON.stringify(fired)).not.toContain(GROUPING);
    expect(JSON.stringify(fired)).not.toContain(OUTCOME);

    // Act — launch via the API directly (the server accepts the declared slot)
    const body = wizardBody(t, dataset, 'T1', QUESTION, 'compare_groups', [
      { slot: 'groupingColumn', value: GROUPING },
      { slot: 'groups', value: ['F', 'M'] },
      { slot: 'outcome', value: OUTCOME },
      { slot: 'method', value: 'unpaired_ttest' },
    ]);
    const runId = await launchAndDrain(api, t, body);
    expect(runId).toBeTruthy();
  });
});
