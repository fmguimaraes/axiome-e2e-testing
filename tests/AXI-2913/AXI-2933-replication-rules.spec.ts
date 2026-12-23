import { expect, test, request as apiRequest, type APIRequestContext, type Page } from '@playwright/test';
import { BASE_URL, apiUrl } from '../../config/env';

/**
 * AXI-2933 (epic AXI-2913 — A12, FR66, FR63, FR64, FR65, FR35, NFR4; SI-017 rules, SI-072
 * result page). Scenarios: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md`
 * §A12, rows A12-8..A12-12.
 *
 * The guided run's result page (`GET /projects/:projectId/runs/:runId/result-page`) carries
 * `replication[]`: per result, the measurement signals and comparison kind the SERVER resolved
 * from the completed run, and every published replication rule they match. The page lists
 * them (`rp-replication`), runs one as an INTERPRET run bound to the result's own snapshot,
 * and shows the branch taken and its stored sentence.
 *
 * DATA PRECONDITIONS (owner-only acts — this spec never approves signals or publishes rules):
 *   - a published replication rule (e.g. IMM-SAFE-43) whose `finding.measurementSignal` is an
 *     approved signal equal to (or human-aliased from) the run's measurement column;
 *   - a published one-branch rule (e.g. IMM-SAFE-83) on a signal the run also measures;
 *   - AXI2933_RUN_ID: a completed two-group guided run (Mann-Whitney / t-test) on that column;
 *   - AXI2933_NO_ALPHA_RUN_ID: the same, in a project with no project-default alpha.
 * Every test skips when its env is not set.
 *
 *   BASE_URL=... API_BASE_URL=... AXI2933_WORKSPACE_ID=... AXI2933_PROJECT_ID=... \
 *   AXI2933_RUN_ID=... npx playwright test tests/AXI-2913/AXI-2933-*
 *
 * STATUS: AUTHORED, NOT RUN (standing instruction: no live E2E against the shared demo, and
 * no published replication rule exists yet). Credentials only from env (NFR6).
 */

const WS = process.env.AXI2933_WORKSPACE_ID;
const PROJECT = process.env.AXI2933_PROJECT_ID;
const RUN_ID = process.env.AXI2933_RUN_ID;
const NO_ALPHA_PROJECT = process.env.AXI2933_NO_ALPHA_PROJECT_ID ?? PROJECT;
const NO_ALPHA_RUN_ID = process.env.AXI2933_NO_ALPHA_RUN_ID;
const ASSESSABLE_CODE = process.env.AXI2933_ASSESSABLE_RULE_CODE ?? 'IMM-SAFE-43';
const ONE_BRANCH_CODE = process.env.AXI2933_ONE_BRANCH_RULE_CODE ?? 'IMM-SAFE-83';
const EMAIL = process.env.E2E_TEST_EMAIL;
const PASSWORD = process.env.E2E_TEST_PASSWORD;
const READER_EMAIL = process.env.E2E_READER_EMAIL;
const READER_PASSWORD = process.env.E2E_READER_PASSWORD;

const OUTCOME_LABELS = ['Consistent', 'Contradicts', 'Not assessable'];

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 180_000 });

interface Session {
  api: APIRequestContext;
  accessToken: string;
  refreshToken: string;
}

async function login(email: string, password: string): Promise<Session> {
  const anon = await apiRequest.newContext();
  const res = await anon.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login: ${res.status()}`).toBeTruthy();
  const { accessToken, refreshToken } = await res.json();
  await anon.dispose();
  const api = await apiRequest.newContext({
    extraHTTPHeaders: { Authorization: `Bearer ${accessToken}`, 'X-Workspace-Id': WS as string },
  });
  return { api, accessToken, refreshToken };
}

async function signInBrowser(page: Page, session: Session, project: string): Promise<void> {
  await page.addInitScript(
    ([access, refresh, ws, proj]) => {
      localStorage.setItem('access_token', access);
      localStorage.setItem('refresh_token', refresh);
      localStorage.setItem('axiome-active-workspace', ws);
      sessionStorage.setItem('axiome-investigator-last-workspace', ws);
      sessionStorage.setItem('axiome-investigator-last-project', proj);
    },
    [session.accessToken, session.refreshToken, WS as string, project] as const,
  );
}

async function resultPage(session: Session, project: string, runId: string): Promise<any> {
  const res = await session.api.get(apiUrl(`/api/v1/projects/${project}/runs/${runId}/result-page`));
  expect(res.ok(), `result-page: ${res.status()}`).toBeTruthy();
  return res.json();
}

async function openPage(page: Page, session: Session, project: string, runId: string) {
  await signInBrowser(page, session, project);
  await page.goto(`${BASE_URL}/investigator/projects/${project}/runs/${runId}`);
  await expect(page.getByTestId('rp-page')).toBeVisible({ timeout: 30_000 });
  const card = page.getByTestId('rp-replication');
  await expect(card).toBeVisible({ timeout: 30_000 });
  return card;
}

const ruleRow = (page: Page, code: string) =>
  page.locator(`[data-testid="rp-replication-rule"][data-rule-code="${code}"]`);

let user: Session;

test.beforeAll(async () => {
  test.skip(!EMAIL || !PASSWORD || !WS || !PROJECT || !RUN_ID, 'AXI-2933 env (credentials, workspace, project, run) not set');
  user = await login(EMAIL as string, PASSWORD as string);
});

test.afterAll(async () => {
  await user?.api.dispose();
});

test.describe('AXI-2933 Replication rules on the guided result @SI-017 @SI-072', () => {
  test('AXI-2933 A12-8 (FR66) — offers matching published replication rules resolved server-side from the run', async ({ page }) => {
    const body = await resultPage(user, PROJECT as string, RUN_ID as string);
    expect(Array.isArray(body.replication), 'the page serves replication offers').toBeTruthy();
    const offer = body.replication[0];
    expect(offer, 'the completed run carries an offer').toBeTruthy();
    expect(offer.comparisonKind).toBe('two_group_difference');
    expect(offer.measurementColumns.length).toBeGreaterThan(0);
    const codes = offer.rules.map((r: any) => r.code);
    expect(codes).toContain(ASSESSABLE_CODE);
    for (const rule of offer.rules) {
      expect(offer.measurementSignals, `${rule.code} matches a run-bound signal`).toContain(rule.measurementSignal);
    }

    const card = await openPage(page, user, PROJECT as string, RUN_ID as string);
    await expect(card.getByTestId('rp-replication-offer').first()).toBeVisible();
    await expect(ruleRow(page, ASSESSABLE_CODE)).toBeVisible();
  });

  test('AXI-2933 A12-9 (FR66, FR63, FR65) — running an offered rule shows the branch taken and its sentence', async ({ page }) => {
    await openPage(page, user, PROJECT as string, RUN_ID as string);
    const row = ruleRow(page, ASSESSABLE_CODE);
    const run = row.getByTestId('rp-replication-run');
    if (await run.isVisible()) await run.click();
    const reading = row.getByTestId('rp-replication-reading');
    await expect(reading).toBeVisible({ timeout: 90_000 });
    await expect(row.getByTestId('rp-replication-branch')).toHaveText(new RegExp(OUTCOME_LABELS.join('|')));
    await expect(row.getByTestId('rp-replication-sentence')).not.toBeEmpty();
    await expect(row.getByTestId('rp-replication-run')).toHaveCount(0);

    const body = await resultPage(user, PROJECT as string, RUN_ID as string);
    const served = body.replication[0].rules.find((r: any) => r.code === ASSESSABLE_CODE);
    expect(served.reading, 'the reading is stored server-side, not only on screen').toBeTruthy();
  });

  test('AXI-2933 A12-10 (FR64) — a one-branch rule is offered as always not assessable and records it with its reason', async ({ page }) => {
    const body = await resultPage(user, PROJECT as string, RUN_ID as string);
    const rule = body.replication[0].rules.find((r: any) => r.code === ONE_BRANCH_CODE);
    test.skip(!rule, `${ONE_BRANCH_CODE} is not offered for this run (its signal is not measured here)`);
    expect(rule.alwaysNotAssessable).toBe(true);

    await openPage(page, user, PROJECT as string, RUN_ID as string);
    const row = ruleRow(page, ONE_BRANCH_CODE);
    await expect(row.getByTestId('rp-replication-always-na')).toBeVisible();
    const run = row.getByTestId('rp-replication-run');
    if (await run.isVisible()) await run.click();
    await expect(row.getByTestId('rp-replication-reading')).toHaveAttribute('data-outcome', 'not_assessable', { timeout: 90_000 });
    await expect(row.getByTestId('rp-replication-sentence')).not.toBeEmpty();
  });

  test('AXI-2933 A12-11 (FR64, NFR4) — with no declared alpha the run refuses naming stat_result_alpha', async ({ page }) => {
    test.skip(!NO_ALPHA_RUN_ID, 'AXI2933_NO_ALPHA_RUN_ID not set');
    await openPage(page, user, NO_ALPHA_PROJECT as string, NO_ALPHA_RUN_ID as string);
    const row = ruleRow(page, ASSESSABLE_CODE);
    await row.getByTestId('rp-replication-run').click();
    await expect(row.getByTestId('rp-replication-error')).toContainText('stat_result_alpha', { timeout: 90_000 });
    await expect(row.getByTestId('rp-replication-reading')).toHaveCount(0);
  });

  test('AXI-2933 A12-12 (FR35) — a reader without the run permission reads offers but gets no Run button', async ({ page }) => {
    test.skip(!READER_EMAIL || !READER_PASSWORD, 'E2E_READER_EMAIL/E2E_READER_PASSWORD not set');
    const reader = await login(READER_EMAIL as string, READER_PASSWORD as string);
    try {
      const body = await resultPage(reader, PROJECT as string, RUN_ID as string);
      expect(body.canStartAnalysis).toBe(false);
      await openPage(page, reader, PROJECT as string, RUN_ID as string);
      await expect(ruleRow(page, ASSESSABLE_CODE)).toBeVisible();
      await expect(page.getByTestId('rp-replication-run')).toHaveCount(0);
    } finally {
      await reader.api.dispose();
    }
  });
});
