import { test, expect, type Page, type Request } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import type { AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { requireThrowawayStack } from './harness/fixture-governance';
import { drainGoverned, OPENING_TEMPLATES_PATH } from '../AXI-2308/harness/opening-templates';
import { seedScope } from '../AXI-2308/harness/new-analysis';
import { assertRecordedTransport, ingestAndAnchor } from './harness/template-question';
import { generateFlowPanelFixture, generateTrialFixture, generateVisitsFixture } from './fixtures/route-fixtures';

/**
 * AXI-3194 (epic AXI-2913 — FR129, FR125, FR126, NFR16, AC16; @SI-042 @SI-066 @SI-030). Manual-e2e
 * A25-1..A25-5 (`axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A25): the usage
 * events AXI-2946 added, captured OFF THE WIRE (`POST …/api/v1/events`) from the running front-end
 * of the isolated stack (instrumented build: `VITE_ANALYTICS_ENABLED=true`).
 *
 * How a launch is driven. Every launch surface calls ONE function, `launchGuidedRun(req, tracking)`
 * (`src/lib/newAnalysis/launch.ts`), and the wizard's Run passes `launchTrackingOfDescriptor(
 * descriptor)`. The scenarios call exactly that pair INSIDE the running app (Vite serves the same
 * module instances the app uses, so the app's own analytics sink batches and posts the events),
 * with a real wizard-run body against the real server. The wizard's clicks are not replayed: the
 * one line that hands the descriptor's tracking to the launcher is covered by the front unit tests
 * (`launchTracking.test.ts`), the emission, the acceptance gate and the wire format are covered here.
 *
 * A25-4 opens the REAL result page of a real run; the run carries no published replication rule on
 * a clean stack (EC30), so the page's served `replication` offer is extended in the browser with
 * one rule already read and one not run. The page component, its tracking hook and the sink are
 * the shipped ones. Running a not-yet-run rule (a server-side Interpretation run) is not covered
 * here: it needs a published replication rule (EC30 / D15, A12-9).
 */

const TAGS = { tag: ['@SI-042', '@SI-066', '@SI-030'] };
const EVENTS = ['analysis_route_started', 'analysis_method_declared', 'replication_verdict_viewed'] as const;
const WIZARD_RUNS = '/api/v1/guided-analysis/wizard-runs';
const OPERATIONS = ['stats.kaplan_meier', 'stats.log_rank', 'stats.cox_proportional_hazards', 'stats.mann_whitney_u', 'stats.screen_shortlist', 'derive.row_expression', 'stats.ancova_baseline_adjusted'];
const NO_EVENT_WAIT_MS = 7_000; // the sink batches for 5 s (FLUSH_INTERVAL_MS); flush() is also called

const trial = generateTrialFixture(294520);
const visits = generateVisitsFixture(294521);
const flow = generateFlowPanelFixture(294522);
const QUESTIONS = {
  b6: 'AXI3194 does relapse-free survival differ between arms',
  t1: 'AXI3194 is the absolute pop one count higher in disease',
  b7: 'AXI3194 which panel populations differ between groups',
  b14: 'AXI3194 does the responder index change differ between arms',
};

type Ds = { datasetId: string; dataset: AnchoredDataset };
type Slot = { slot: string; value: unknown };
interface Envelope { event: string; props: Record<string, unknown>; [k: string]: unknown }

let api: Api;
let t: Tenant;
const ds: Record<string, Ds> = {};
let descriptors: any[] = [];
let adminEmail = '';
const batches: string[] = [];
let launchedRunId = '';

function wizardRequest(d: Ds, templateId: string, question: string, intent: string, slots: Slot[], planSteps?: unknown[]) {
  const answeredAt = new Date().toISOString();
  return {
    projectId: t.projectId, dataset: d.dataset, question, intent, intentSource: 'chosen', templateId,
    slots: slots.map((s) => ({ ...s, provenance: 'decided', answeredAt })),
    ...(planSteps ? { planSteps } : {}),
  };
}

/** Collect every batch the app posts to its ingest endpoint. */
function captureBatches(page: Page): void {
  page.on('request', (r: Request) => {
    if (r.method() === 'POST' && /\/api\/v1\/events$/.test(r.url())) batches.push(r.postData() ?? '');
  });
}

const ourEvents = (from = 0): Envelope[] =>
  batches.slice(from).flatMap((b) => (JSON.parse(b).events ?? []) as Envelope[]).filter((e) => (EVENTS as readonly string[]).includes(e.event));

/** Launch through the app's own launcher with the wizard's tracking, then flush the sink. */
async function launchInApp(page: Page, req: unknown, templateId: string): Promise<{ ok: boolean; runId?: string; code?: string }> {
  const descriptor = descriptors.find((d) => d.templateId === templateId);
  expect(descriptor, `${templateId} descriptor served`).toBeTruthy();
  await serveCarriers(OPERATIONS); // D15: a launch runs the analysis
  // A string expression, so the test transpiler never rewrites the page-side dynamic imports.
  return page.evaluate(`(async () => {
    const launch = await import('/src/lib/newAnalysis/launch.ts');
    const tracking = await import('/src/lib/newAnalysis/launchTracking.ts');
    const sink = await import('/src/lib/analytics.ts');
    const answer = await launch.launchGuidedRun(${JSON.stringify(req)}, tracking.launchTrackingOfDescriptor(${JSON.stringify(descriptor)}));
    sink.analytics.flush();
    return answer;
  })()`);
}

async function eventsAfter(from: number, expectAny: boolean): Promise<Envelope[]> {
  if (expectAny) await expect.poll(() => ourEvents(from).length, { timeout: 15_000 }).toBeGreaterThan(0);
  else await new Promise((r) => setTimeout(r, NO_EVENT_WAIT_MS));
  return ourEvents(from);
}

async function openApp(page: Page): Promise<void> {
  await seedScope(page, t);
  captureBatches(page);
  await page.goto('/');
  await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => undefined);
}

test.describe.serial('AXI-3194 A25 — usage events for the epic routes (FR125, FR126)', () => {
  test.beforeAll(async () => {
    test.setTimeout(600_000);
    api = await adminApi();
    await requireThrowawayStack('AXI-3194'); // before the first write
    t = await ensureTenant(api);
    await assertRecordedTransport(api, t);
    ds.trial = await ingestAndAnchor(api, t, 'AXI-3194-a25-trial.csv', trial.csv);
    ds.visits = await ingestAndAnchor(api, t, 'AXI-3194-a25-visits.csv', visits.csv);
    ds.flow = await ingestAndAnchor(api, t, 'AXI-3194-a25-flow.csv', flow.csv);
    descriptors = (await api.get(OPENING_TEMPLATES_PATH, t.headers)).body ?? [];
    adminEmail = process.env.E2E_ADMIN_EMAIL ?? '';
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  // `time_to_relapse_days` profiles as a `timepoint` (low-cardinality, 365 repeated), so the
  // continuous-time guard refuses it; `time_to_flare_days` profiles numeric. B6's `covariates` is
  // answered with one column: the wizard refuses it unanswered AND empty (see the run report —
  // the catalog's B6 `covariates` kind lacks `optional: true`), so an accepted B6 needs one.
  const b6Slots: Slot[] = [
    { slot: 'timeColumn', value: 'time_to_flare_days' },
    { slot: 'eventColumn', value: 'flare_event' },
    { slot: 'groupingColumn', value: 'arm' },
    { slot: 'covariates', value: ['age'] },
  ];

  test('AXI-3194 A25-1 FR125 FR126 — an accepted B6 run emits analysis_route_started (template, B6); a refused one emits nothing', TAGS, async ({ page }) => {
    test.setTimeout(240_000);
    await openApp(page);
    let from = batches.length;
    const refused = await launchInApp(page, wizardRequest(ds.trial, 'B6', QUESTIONS.b6, 'follow_patients_over_time', b6Slots.slice(0, 1)), 'B6');
    expect(refused.ok, JSON.stringify(refused)).toBe(false);
    expect(await eventsAfter(from, false), 'a refused launch sends no route event').toEqual([]);

    from = batches.length;
    const accepted = await launchInApp(page, wizardRequest(ds.trial, 'B6', QUESTIONS.b6, 'follow_patients_over_time', b6Slots), 'B6');
    expect(accepted.ok, JSON.stringify(accepted)).toBe(true);
    const events = await eventsAfter(from, true);
    expect(events.map((e) => [e.event, e.props])).toEqual([['analysis_route_started', { template_id: 'B6', route_kind: 'template' }]]);
  });

  const deriveStep = { kind: 'derive', operator: 'product', outputColumn: 'pop_01_per_ul', columnA: 'pop_01_fraction', columnB: 'lymphocytes_per_ul' };
  const t1Slots = (outcome: string): Slot[] => [
    { slot: 'groupingColumn', value: 'group' }, { slot: 'groups', value: ['igg4_rd', 'control'] }, { slot: 'outcome', value: outcome },
  ];

  test('AXI-3194 A25-2 FR126 — plan steps are a route: T1 + derive is plan_steps, B7 + derive is template_with_plan_steps, plain T1 sends nothing', TAGS, async ({ page }) => {
    test.setTimeout(240_000);
    await openApp(page);
    let from = batches.length;
    const plain = await launchInApp(page, wizardRequest(ds.flow, 'T1', QUESTIONS.t1, 'compare_groups', t1Slots('pop_01')), 'T1');
    expect(plain.ok, JSON.stringify(plain)).toBe(true);
    launchedRunId = plain.runId ?? '';
    expect(await eventsAfter(from, false), 'a plain T1 run is not one of the epic routes').toEqual([]);

    from = batches.length;
    const t1Step = await launchInApp(page, wizardRequest(ds.flow, 'T1', QUESTIONS.t1, 'compare_groups', t1Slots('pop_01_per_ul'), [deriveStep]), 'T1');
    expect(t1Step.ok, JSON.stringify(t1Step)).toBe(true);
    expect((await eventsAfter(from, true)).map((e) => [e.event, e.props])).toEqual([
      ['analysis_route_started', { template_id: 'T1', route_kind: 'plan_steps' }],
    ]);

    from = batches.length;
    const b7Slots: Slot[] = [{ slot: 'groupingColumn', value: 'group' }, { slot: 'groups', value: ['igg4_rd', 'control'] }, { slot: 'outcomes', value: ['pop_01_per_ul', 'pop_02'] }];
    const b7 = await launchInApp(page, wizardRequest(ds.flow, 'B7', QUESTIONS.b7, 'compare_groups', b7Slots, [deriveStep]), 'B7');
    expect(b7.ok, JSON.stringify(b7)).toBe(true);
    expect((await eventsAfter(from, true)).map((e) => [e.event, e.props])).toEqual([
      ['analysis_route_started', { template_id: 'B7', route_kind: 'template_with_plan_steps' }],
    ]);
  });

  const b14Slots = (method: string, extra: Slot[]): Slot[] => [
    { slot: 'outcome', value: 'ri' }, { slot: 'visitColumn', value: 'visit' }, { slot: 'visits', value: ['M0', 'M6'] }, ...extra, { slot: 'method', value: method },
  ];

  test('AXI-3194 A25-3 FR125 FR126 — B14 baseline_adjusted emits analysis_method_declared (not_shown); the default compare_change does not', TAGS, async ({ page }) => {
    test.setTimeout(240_000);
    await openApp(page);
    let from = batches.length;
    const ancova = await launchInApp(page, wizardRequest(ds.visits, 'B14', QUESTIONS.b14, 'follow_patients_over_time',
      b14Slots('baseline_adjusted', [{ slot: 'groupingColumn', value: 'arm' }, { slot: 'referenceGroup', value: ['placebo'] }])), 'B14');
    expect(ancova.ok, JSON.stringify(ancova)).toBe(true);
    await expect.poll(() => ourEvents(from).length, { timeout: 15_000 }).toBe(2);
    expect(ourEvents(from).map((e) => [e.event, e.props])).toEqual([
      ['analysis_route_started', { template_id: 'B14', route_kind: 'template' }],
      ['analysis_method_declared', { template_id: 'B14', method: 'baseline_adjusted', check_state: 'not_shown' }],
    ]);

    from = batches.length;
    const change = await launchInApp(page, wizardRequest(ds.visits, 'B14', QUESTIONS.b14, 'follow_patients_over_time',
      b14Slots('compare_change', [{ slot: 'changeMeasure', value: 'difference' }, { slot: 'groupingColumn', value: 'treatment' }, { slot: 'referenceGroup', value: ['glucocorticoid'] }])), 'B14');
    expect(change.ok, JSON.stringify(change)).toBe(true);
    const events = await eventsAfter(from, true);
    expect(events.map((e) => e.event), 'the default method sends the route event only').toEqual(['analysis_route_started']);
  });

  test('AXI-3194 A25-4 FR125 FR126 — each shown replication reading emits replication_verdict_viewed once per mount; a rule not run sends none', TAGS, async ({ page }) => {
    test.setTimeout(300_000);
    await serveCarriers(OPERATIONS); // D15: A25-2 launched only when its carriers may be served
    expect(launchedRunId, 'A25-2 launched the plain T1 run').not.toBe('');
    await drainGoverned(api, t, launchedRunId);
    await page.route(`**/api/v1/projects/${t.projectId}/runs/${launchedRunId}/result-page`, async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      const offer = body.replication?.[0];
      if (offer) offer.rules = [readRule(offer.nodeId, 'AXI3194-REP-01', 'consistent'), notRunRule('AXI3194-REP-02')];
      await route.fulfill({ response: res, json: body });
    });
    await openApp(page);
    let from = batches.length;
    await page.goto(`/projects/${t.projectId}/runs/${launchedRunId}`);
    await expect(page.locator('[data-testid="rp-replication-rule"][data-rule-code="AXI3194-REP-01"]')).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => ourEvents(from).length, { timeout: 15_000 }).toBe(1);
    expect(ourEvents(from).map((e) => [e.event, e.props])).toEqual([['replication_verdict_viewed', { rule_code: 'AXI3194-REP-01', branch: 'consistent' }]]);

    from = batches.length;
    await page.reload();
    await expect(page.locator('[data-testid="rp-replication-rule"][data-rule-code="AXI3194-REP-01"]')).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => ourEvents(from).length, { timeout: 15_000 }).toBe(1);
    expect(ourEvents(from)[0].props).toEqual({ rule_code: 'AXI3194-REP-01', branch: 'consistent' });
  });

  test('AXI-3194 A25-5 FR126 NFR16 — no PII on the wire: no question text, column name, group level or email in the captured batches', TAGS, async () => {
    await serveCarriers(OPERATIONS); // D15: nothing was captured when the launches were skipped
    expect(ourEvents().length, 'A25-1..4 captured events').toBeGreaterThan(0);
    const wire = batches.join('\n');
    const forbidden = [
      ...Object.values(QUESTIONS), adminEmail,
      'time_to_flare_days', 'pop_01_per_ul', 'pop_01_fraction', 'lymphocytes_per_ul', 'igg4_serum',
    ].filter(Boolean);
    for (const needle of forbidden) expect(wire.includes(needle), `"${needle}" is on the wire`).toBe(false);
    const ours = JSON.stringify(ourEvents());
    for (const level of ['igg4_rd', 'placebo', 'glucocorticoid', 'rituximab', 'M0', 'M6']) {
      expect(ours.includes(level), `group level "${level}" in an event`).toBe(false);
    }
  });
});

function readRule(nodeId: string, code: string, outcome: string) {
  return {
    ruleId: '00000000-0000-4000-8000-000000003194', code, title: 'AXI-3194 shown reading', citation: null,
    measurementSignal: 'signal', alwaysNotAssessable: false,
    branches: [{ id: `${code}-${outcome}`, sentenceTemplate: 'The result is consistent with the finding.' }],
    reading: {
      state: 'accepted', nodeId, ruleCode: code, ruleVersion: 1, sentence: 'The result is consistent with the finding.',
      matchedBranchId: `${code}-${outcome}`, decisionDraftId: '00000000-0000-4000-8000-000000031940',
    },
  };
}

function notRunRule(code: string) {
  return {
    ruleId: '00000000-0000-4000-8000-000000003195', code, title: 'AXI-3194 not run', citation: null,
    measurementSignal: 'signal', alwaysNotAssessable: false,
    branches: [{ id: `${code}-consistent`, sentenceTemplate: 'Consistent.' }], reading: null,
  };
}
