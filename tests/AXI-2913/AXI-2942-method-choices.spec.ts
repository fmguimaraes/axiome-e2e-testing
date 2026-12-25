import { test, expect } from '@playwright/test';
import { adminApi, adminToken, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { requireThrowawayStack } from './harness/fixture-governance';
import { silenceTours } from '../AXI-1904/harness/tours';
import { compileTemplate, drainGoverned, ingestCsvFixture } from '../AXI-2308/harness/opening-templates';
import { launchAndDrain, wizardBody } from '../AXI-2308/harness/result-page';

/**
 * AXI-2942 (epic AXI-2913 — Rule Catalogue Completion, A21, FR105, FR108, D8).
 * T1/T2 gain a `method` choice (slotKinds-only — never `clarificationSlots`, matching the
 * pre-existing `alternative`/`familyScope`/T5-`method` precedent, `VERSION_GATED_CHOICE_SLOTS`
 * in `opening-templates.service.spec.ts`, because T1@0.3/T2@0.3's content hash is already
 * owner-approved and pinned): mann_whitney_u <-> unpaired_ttest on T1, kruskal_wallis <->
 * one_way_anova on T2. The non-default option omits the other's operation node
 * (`omitsOperations`), which is functionally required — not cosmetic — because
 * `compileChartPresets` refuses a plan outright when a declared preset's cited operation has
 * zero matching nodes, unless that operation is omitted.
 *
 * `method` is structurally NOT a wizard surface for T1/T2 (or T5): it is version-gated/
 * slotKinds-only, never `clarificationSlots`, because re-keying would move the
 * production-pinned T1@0.3/T2@0.3 content hash. It is declared via the API/SAP/
 * saved-workflow-replay path ONLY — the same boundary `compare_paired`'s method choice
 * already sits behind. AXI-2942.5/.6 below therefore exercise the FULL wizard-runs
 * SUBMISSION flow (launch + drain, never a wizard decide-step interaction) to prove the
 * declared method is actually respected by the executed operation, not just by the
 * compiled-but-unsubmitted plan .1-.4 already cover.
 *
 * Review round 2 (bounce): round 1 asserted a `na-step-decide-method` wizard surface and a
 * wizard-fired `analysis_method_declared` analytics event — both false on the delivered
 * product (FR125/FR126's front half is out of scope for AXI-2942; see the epic traceability
 * table, FR125/FR126 → AXI-2946/A25 only). Rewritten to the submission-level assertions above.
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
 * Run: `API_BASE_URL=<gateway serving the branch> npx playwright test tests/AXI-2913/AXI-2942-*`
 * (API-level only since the round-2 rewrite — no browser/project needed). Never against the
 * shared demo gateway (:3000): it approves seeded carriers (append-only).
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

test.describe.serial('AXI-2942 T1/T2 method choice — parametric vs non-parametric @SI-045 @SI-017', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    api = await adminApi();
    await requireThrowawayStack('AXI-2942'); // before the first write
    t = await ensureTenant(api);
    const datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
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

  test('FR105 AXI-2942.5 — a T1 run submitted with NO declared method runs mann_whitney_u end to end (the API/SAP declaration path, default respected) @SI-066', async () => {
    // Arrange — the full wizard-runs submission flow, mirroring .1's compile-level absent case,
    // but through launch + drain so the ACTUAL executed operation (never just the compiled plan)
    // is observed. `method` is never a wizard slot (it is not in T1's clarificationSlots), so
    // there is no decide-step UI for it to fail here — the declaration is API/SAP/saved-workflow-
    // replay-only (D8, same gate as `compare_paired`'s method choice).
    const body = wizardBody(t, dataset, 'T1', QUESTION, 'compare_groups', [
      { slot: 'groupingColumn', value: GROUPING },
      { slot: 'groups', value: ['F', 'M'] },
      { slot: 'outcome', value: OUTCOME },
    ]);

    // Act
    await serveCarriers([MWU, TTEST, KW, ANOVA, DUNN]); // D15
    const runId = await launchAndDrain(api, t, body);
    const status = await drainGoverned(api, t, runId);

    // Assert — the executed operation is the default, read off the governed run's own status,
    // never the compiled-but-unsubmitted plan.
    expect(status.operationId).toBe(MWU);
  });

  test('FR105 AXI-2942.6 — a T1 run submitted with method=unpaired_ttest declared runs unpaired_ttest end to end, never mann_whitney_u @SI-066', async () => {
    // Arrange — same full submission flow as .5, but with the non-default method declared on
    // the submitted slots (the only surface that can ever carry it for T1/T2 today).
    const body = wizardBody(t, dataset, 'T1', QUESTION, 'compare_groups', [
      { slot: 'groupingColumn', value: GROUPING },
      { slot: 'groups', value: ['F', 'M'] },
      { slot: 'outcome', value: OUTCOME },
      { slot: 'method', value: 'unpaired_ttest' },
    ]);

    // Act
    await serveCarriers([MWU, TTEST, KW, ANOVA, DUNN]); // D15
    const runId = await launchAndDrain(api, t, body);
    const status = await drainGoverned(api, t, runId);

    // Assert — the declared method was respected: unpaired_ttest ran, mann_whitney_u did not.
    expect(status.operationId).toBe(TTEST);
    expect(status.operationId).not.toBe(MWU);
  });
});
