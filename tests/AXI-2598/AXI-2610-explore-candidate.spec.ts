import { expect, test, type Page } from '@playwright/test';
import { apiUrl, BASE_URL } from '../../config/env';
import {
  createE3World,
  disposeE3World,
  launchAndFinish,
  provisionPlan,
  signInBrowser,
  uploadAndResolve,
  WS,
  type E3Plan,
  type E3World,
} from './e3/e3-world';

/**
 * AXI-2610 (epic AXI-2600 — FR54–FR57, FR60, AC30–AC32, EC18; ADR-002 / D28) — explore a
 * post-run candidate outside the plan, or add it to the next plan version.
 *
 * Scenarios: `axiome-docs/manual-e2e/AXI-2598-Investigator-Handover.md` § AXI-2610 (SC-2610-01..05).
 * Self-provisioned (`e3/e3-world.ts`): new project per run inside `HANDOVER_WORKSPACE_ID`, the
 * right granted to a throwaway role (D40: never by migration). Funnel events (FR60) are read off
 * the page's own POSTs to the analytics endpoint — the stack must serve the front with
 * `VITE_ANALYTICS_ENABLED=true`.
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 300_000 });

const RUN_PATH = /\/runs\/([^/?#]+)(?:[/?#]|$)/;

interface PlanSnapshot {
  versions: string[];
  links: string[];
  governedRunId: string | null;
  report: string;
}

interface TrackedEvent {
  event: string;
  actor_role?: string;
  props?: Record<string, unknown>;
}

let world: E3World;
let plan: E3Plan;
let before: PlanSnapshot;
let firstCandidate: { question: string; templateId: string; rank: number };
let explored: { runId: string; analysisId: string };

test.beforeAll(async () => {
  test.skip(!WS, 'HANDOVER_WORKSPACE_ID not configured');
  world = await createE3World();
});

test.afterAll(async () => {
  await disposeE3World(world);
});

const sapBase = () => `/api/v1/projects/${plan.projectId}/saps/${plan.sapId}`;

async function getJson(path: string): Promise<any> {
  const res = await world.explorer.api.get(apiUrl(path));
  expect(res.status(), `${path}: ${await res.text()}`).toBe(200);
  return res.json();
}

async function resultPage(runId: string): Promise<any> {
  return getJson(`/api/v1/projects/${plan.projectId}/runs/${runId}/result-page`);
}

/** The plan as a reader of the signed evidence sees it: versions, links, its run and its report. */
async function snapshotPlan(): Promise<PlanSnapshot> {
  const versions = (await getJson(`${sapBase()}/versions`)).map((v: any) => `${v.version}:${v.sapVersionId}`);
  const links = (await getJson(`${sapBase()}/question-analyses`)).links.map(
    (l: any) => `${l.sapVersionId}:${l.questionId}:${l.viewAnalysisId}`,
  );
  const verdicts = await getJson(`${sapBase()}/versions/${plan.sapVersionId}/verdicts`);
  const governedRunId: string | null = verdicts.questions[0].governedRunId;
  expect(governedRunId, 'the plan question has its own finished run').toBeTruthy();
  const page = await resultPage(governedRunId!);
  const ruleRunId = page.results[0].ruleRunId as string;
  const report = await world.explorer.api.get(
    apiUrl(`/api/v1/projects/${plan.projectId}/rule-runs/${ruleRunId}/client-report?format=md`),
  );
  expect(report.status(), await report.text()).toBe(200);
  return { versions, links, governedRunId, report: await report.text() };
}

/** Every analytics event the page POSTs from now on (FR60 — read off the wire, never mocked). */
function captureEvents(page: Page): TrackedEvent[] {
  const events: TrackedEvent[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'POST' || !/\/api\/v1\/events(?:\?|$)/.test(r.url())) return;
    const body = r.postDataJSON() as { events?: TrackedEvent[] } | null;
    events.push(...(body?.events ?? []));
  });
  return events;
}

async function expectTracked(events: TrackedEvent[], name: string): Promise<TrackedEvent> {
  await expect
    .poll(() => events.some((e) => e.event === name), { timeout: 20_000, message: `${name} was sent` })
    .toBe(true);
  const event = events.find((e) => e.event === name)!;
  expect(event.actor_role, `${name} carries actor_role`).toBeTruthy();
  expect(JSON.stringify(event), `${name} never carries the question text`).not.toContain(firstCandidate.question);
  return event;
}

async function openStudy(page: Page): Promise<void> {
  await signInBrowser(page, world.explorer, world.orgId, plan.projectId);
  await page.goto(`${BASE_URL}/projects/${plan.projectId}/study`);
  await expect(page.getByTestId('study-status-block')).toHaveAttribute('data-study-state', '7', { timeout: 60_000 });
  await expect(page.getByTestId('study-post-run-candidate').first()).toBeVisible({ timeout: 30_000 });
}

async function draftQuestionsMatching(text: string): Promise<any[]> {
  const draft = await getJson(`${sapBase()}/draft`);
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  return (draft.plan?.questions ?? []).filter((q: any) => norm(q.text ?? '') === norm(text));
}

test.describe('AXI-2610 explore a post-run candidate @SI-065 @SI-045 @SI-010', () => {
  test('AXI-2610.0 provision a plan, run it to finished and record the plan as signed evidence reads it @SI-065', async () => {
    const provisioned = await provisionPlan(world, '2610');
    const datasetId = await uploadAndResolve(world, provisioned);
    plan = { ...provisioned, datasetId };
    await launchAndFinish(world, plan);
    before = await snapshotPlan();
    const read = await getJson(`${sapBase()}/versions/${plan.sapVersionId}/suggestions`);
    expect(read.status).toBe('ok');
    const s = read.suggestions[0];
    firstCandidate = { question: s.question, templateId: s.templateId, rank: s.rank };
  });

  test('AXI-2610.1 SC-2610-01 AC30 FR54 FR55 FR60 — Explore this runs ONE ordinary analysis and opens it marked exploratory, not in the plan @SI-065 @SI-045', async ({ page }) => {
    const events = captureEvents(page);
    await openStudy(page);
    await page.getByTestId('study-post-run-candidate-explore').first().click();

    await expect(page).toHaveURL(RUN_PATH, { timeout: 120_000 });
    const runId = RUN_PATH.exec(page.url())![1];
    await expect(page.getByTestId('rp-analysis-kind')).toHaveText(/EXPLORATORY/i, { timeout: 60_000 });
    await expect(page.getByTestId('rp-not-in-plan')).toHaveText('NOT IN THE PLAN');

    const read = await resultPage(runId);
    expect(read.analysisKind, 'the server classes it exploratory').toBe('exploratory');
    expect(read.analysisId).toBeTruthy();
    expect(runId).not.toBe(before.governedRunId);
    explored = { runId, analysisId: read.analysisId };

    const shown = await expectTracked(events, 'post_run_candidates_shown');
    expect(shown.props).toMatchObject({ project_id: plan.projectId, sap_version_id: plan.sapVersionId });
    const acted = await expectTracked(events, 'post_run_candidate_explored');
    expect(acted.props).toEqual({ project_id: plan.projectId, template_id: firstCandidate.templateId, rank: firstCandidate.rank });
  });

  test('AXI-2610.2 SC-2610-02 EC18 ADR-002 — the plan, its links, its run and its report are unchanged and never cite the explored run @SI-065 @SI-010', async () => {
    const after = await snapshotPlan();
    expect(after.versions).toEqual(before.versions);
    expect(after.links).toEqual(before.links);
    expect(after.links.join(' ')).not.toContain(explored.analysisId);
    expect(after.governedRunId).toBe(before.governedRunId);
    expect((await resultPage(after.governedRunId!)).analysisKind).toBe('pre-specified');
    expect(after.report).not.toContain(explored.runId);
    expect(after.report).not.toContain(explored.analysisId);
    expect(after.report.length, 'the report still renders').toBeGreaterThan(0);
  });

  test('AXI-2610.3 SC-2610-03 FR57 — the explored result is listed under the candidates, newest first, labelled, and not twice @SI-065', async ({ page }) => {
    await openStudy(page);
    const listed = page.getByTestId('study-explored-result');
    await expect(listed.first()).toHaveAttribute('data-view-analysis-id', explored.analysisId, { timeout: 30_000 });
    await expect(listed.first().getByTestId('study-explored-result-label')).toHaveText('Exploratory · not in the plan');
    const byId = `[data-view-analysis-id="${explored.analysisId}"]`;
    await expect(page.locator(`[data-testid="study-explored-result"]${byId}`)).toHaveCount(1);
    await expect(page.getByTestId('study-other-analyses').locator(byId), 'never in both lists').toHaveCount(0);
  });

  test('AXI-2610.4 SC-2610-04 AC31 FR56 FR60 — Add to next plan version drafts v(n+1) with the question as exploratory; again adds no duplicate @SI-065 @SI-010', async ({ page }) => {
    const events = captureEvents(page);
    await openStudy(page);
    await page.getByTestId('study-post-run-candidate-add-to-plan').first().click();
    await expect(page).toHaveURL(/[?&]highlight=/, { timeout: 30_000 });
    const firstHighlight = new URL(page.url()).searchParams.get('highlight');

    const added = await draftQuestionsMatching(firstCandidate.question);
    expect(added, 'the question is in the next draft once').toHaveLength(1);
    expect(added[0].role).toBe('exploratory');
    expect(added[0].questionId ?? added[0].id).toBe(firstHighlight);
    const draft = await getJson(`${sapBase()}/draft`);
    expect(draft.basedOnVersion, 'the draft is v(n+1) over the finalised plan').toBe(1);
    expect((await snapshotPlan()).versions, 'the finalised plan is not touched').toEqual(before.versions);
    const acted = await expectTracked(events, 'post_run_candidate_added_to_plan');
    expect(acted.props).toEqual({ project_id: plan.projectId, template_id: firstCandidate.templateId, rank: firstCandidate.rank });

    await openStudy(page);
    await page.getByTestId('study-post-run-candidate-add-to-plan').first().click();
    await expect(page).toHaveURL(new RegExp(`[?&]highlight=${firstHighlight}`), { timeout: 30_000 });
    expect(await draftQuestionsMatching(firstCandidate.question), 'AC31: no duplicate').toHaveLength(1);
  });

  test('AXI-2610.5 SC-2610-05 FR58 — without the right neither act is offered @SI-010', async ({ page }) => {
    // `plain` holds the stock Investigator role WITHOUT sap:suggested_questions: no section, no acts.
    await signInBrowser(page, world.plain, world.orgId, plan.projectId);
    await page.goto(`${BASE_URL}/projects/${plan.projectId}/study`);
    await expect(page.getByTestId('study-status-block')).toHaveAttribute('data-study-state', '7', { timeout: 60_000 });
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('study-post-run-candidate-explore')).toHaveCount(0);
    await expect(page.getByTestId('study-post-run-candidate-add-to-plan')).toHaveCount(0);
  });
});
