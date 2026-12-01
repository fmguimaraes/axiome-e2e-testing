import { expect, test, request as apiRequest, type Page, type APIRequestContext } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'node:url';
import { apiUrl } from '../../config/env';
import { gotoSettled } from '../AXI-2308/harness/new-analysis';

/**
 * AXI-2608 (epic AXI-2599 — Validation debt — FR49) — captures the Investigator Study page
 * states in dark and light theme, to compare against `axiome-front/docs/design/study-overview/`.
 *
 * Deliberately NOT a fresh org/workspace (`PrivateProjectsWorld` needs a true platform admin —
 * `test@axiomebio.com` — to create one; its password is withheld from this agent per the story
 * brief). Instead: a throwaway PROJECT inside the existing shared e2e workspace "Mag4 -
 * Investigator" (`1eebb49b-a1f6-4e69-b880-20d0e7d1f739`, org `e2f053a6-7d65-4dd1-81e1-f40b5d3709a3`)
 * — never a client study, the same workspace AXI-2647/AXI-2601 already use for this purpose.
 * `admin@cro-one.com` already holds the workspace `admin` role there; `investigator@axiomebio.com`
 * already holds the seeded Investigator role. The project itself is deleted in `afterAll`.
 *
 * State 4 ("k of n questions can run") is NOT captured — confirmed in `InvestigatorHome.tsx`'s
 * `dataCheckSource` (hard-coded `findings: null` since AXI-2651) that it is unreachable today;
 * see `study-page-and-rail.md` §1. State 9 (failed run) is NOT captured — no deterministic
 * failure trigger exists without backend fault injection (same reasoning AXI-2602's own comment
 * gives for its §6.4). State 6 (running) is captured best-effort, immediately after
 * `launchAll()`; if the single T1 question finishes before the screenshot, that frame reads the
 * same as state 7 and is noted as such in the report rather than faked.
 *
 * THEME: a client-seeded `localStorage['axiome.themePreference']` is NOT enough — on every
 * full navigation `AuthContext` calls `themeStore.syncFromServer(apiUser.themePreference)`,
 * which overwrites the seed with the investigator's SERVER-persisted preference. The fix is to
 * drive the preference through the server itself — `PATCH /auth/preferences` as the
 * investigator — before each navigation, and restore the investigator's original preference in
 * `afterAll` since this is a shared, reused identity. The two screenshots are compared
 * byte-for-byte before being written, so a repeat of this bug fails loudly instead of silently
 * producing an identical pair.
 *
 * PROJECT/WORKSPACE: a DIFFERENT seam, not the theme one, but the SAME class — a second,
 * higher-priority seed the first one didn't know about. `topMenuStore`'s
 * `axiome-top-org`/`-active-workspace`/`-active-project` are plain `localStorage`, never
 * server-synced, so seeding them is necessary — but `countRule.ts#firstKnownId` consults
 * `lastStudy.ts`'s `sessionStorage` hint (`axiome-investigator-last-workspace`/`-project`,
 * written by `useInvestigatorScope.ts` via `rememberStudy()` on every landing) BEFORE the
 * stored `localStorage` id. On this shared, many-workspace identity, the very first landing
 * (before this test's `localStorage` seed is ever read back) can resolve to the alphabetically
 * first workspace the investigator belongs to and `rememberStudy` it — after which that
 * session hint outranks the correct `localStorage` seed on every later navigation in the same
 * browsing context, which is why a `localStorage`-only re-seed-and-retry reproduced the wrong
 * landing deterministically rather than intermittently. The fix seeds (and, on retry,
 * re-asserts) the `sessionStorage` hint alongside `localStorage`, so nothing with a higher
 * read-priority is left pointing at the wrong workspace/project. `captureBoth` still asserts
 * the Study page shows this test's own project name before taking any screenshot, so a future
 * regression of either seed fails loudly instead of silently capturing the wrong project.
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 300_000 });

const WORKSPACE_ID = '1eebb49b-a1f6-4e69-b880-20d0e7d1f739';
const ORG_ID = 'e2f053a6-7d65-4dd1-81e1-f40b5d3709a3';
// Same env-with-demo-fallback seam as `tests/AXI-2630/AXI-2647-adr002-acceptance.spec.ts`.
const ADMIN_EMAIL = process.env.E2E_TEST_EMAIL ?? 'admin@cro-one.com';
const ADMIN_PASSWORD = process.env.E2E_TEST_PASSWORD ?? 'admin';
const INVESTIGATOR_EMAIL = process.env.E2E_INVESTIGATOR_EMAIL ?? 'investigator@axiomebio.com';
const INVESTIGATOR_PASSWORD = process.env.E2E_INVESTIGATOR_PASSWORD ?? 'test';
const POPULATION = 'Adults with a measured arm and score, 18-75 years';
const READY_WAIT_MS = 120_000;
// Never a hardcoded absolute path into another worktree (that misrouted the first capture
// pass into the PRIMARY axiome-docs checkout). Default stays inside THIS repo's own
// (gitignored) test-results dir; the caller passes AXI_2608_SCREENSHOT_DIR pointed at the
// docs worktree's `manual-e2e/screenshots/AXI-2608-study-states` when the screenshots are
// meant to land in `axiome-docs`.
const OUT_DIR = process.env.AXI_2608_SCREENSHOT_DIR
  ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../test-results/axi-2608-study-screenshots');

interface Person { email: string; password: string; userId: string; accessToken: string; api: APIRequestContext }

let admin: Person;
let investigator: Person;
let projectId: string;
let projectName: string;
let sapId: string | null = null;
let sapVersionId: string | null = null;
let questionId: string | null = null;
let originalThemePreference: string | null = null;

async function login(email: string, password: string): Promise<Person> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email}: ${res.status()}`).toBe(true);
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  const api = await apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}`, 'X-Workspace-Id': WORKSPACE_ID } });
  const me = await (await api.get(apiUrl('/api/v1/auth/me'))).json();
  return { email, password, accessToken, userId: me.id, api };
}

function saltedArmScoreCsv(token: string): string {
  const rows = Array.from({ length: 12 }, (_, i) => `S${token}${i + 1},${i % 2 === 0 ? 'A' : 'B'},${(i * 1.7 + 3 + token.length).toFixed(1)}`);
  return `subject_id,arm,score\n${rows.join('\n')}\n`;
}

async function uploadArmScoreDataset(token: string): Promise<string> {
  const datasets = apiUrl(`/api/v1/workspaces/${WORKSPACE_ID}/datasets`);
  const init = await admin.api.post(datasets, { data: { organizationId: ORG_ID, originalFilename: `axi2608-${token}.csv`, contentType: 'text/csv' } });
  expect(init.status(), await init.text()).toBeLessThan(300);
  const { dataset: created, presignedUrl } = await init.json();
  const put = await fetch(presignedUrl, { method: 'PUT', headers: { 'content-type': 'text/csv' }, body: saltedArmScoreCsv(token) });
  expect(put.ok, `presigned PUT -> ${put.status}`).toBe(true);
  const finalize = await admin.api.patch(`${datasets}/${created.id}/finalize`);
  expect(finalize.status(), await finalize.text()).toBeLessThan(300);
  return created.id;
}

async function linkDataset(datasetId: string): Promise<void> {
  const res = await admin.api.post(apiUrl(`/api/v1/projects/${projectId}/datasets`), { data: { datasetId } });
  expect(res.status(), await res.text()).toBeLessThan(300);
}

async function waitReadyIngestion(datasetId: string): Promise<void> {
  const datasetPath = apiUrl(`/api/v1/workspaces/${WORKSPACE_ID}/datasets/${datasetId}`);
  await expect.poll(async () => {
    const res = await admin.api.get(datasetPath);
    const latest = res.ok() ? (await res.json()).latestIngestion : null;
    return latest?.status ?? 'none';
  }, { timeout: READY_WAIT_MS, intervals: [2_000, 5_000] }).toBe('ready');
}

/**
 * Re-applies BOTH scope seeds directly (not just via `addInitScript`, which already fired)
 * and lets the caller reload: the `localStorage` store AND the `sessionStorage` lastStudy hint
 * (`lastStudy.ts`) that `countRule.ts#firstKnownId` consults FIRST — see the file-header note.
 * Seeding `localStorage` alone is not sufficient once the session hint has been written to the
 * wrong workspace/project by an earlier landing in this same browsing context.
 */
async function reseedScope(page: Page): Promise<void> {
  await page.evaluate(([org, ws, p]) => {
    localStorage.setItem('axiome-top-org', org);
    localStorage.setItem('axiome-active-workspace', ws);
    localStorage.setItem('axiome-active-project', p);
    sessionStorage.setItem('axiome-investigator-last-workspace', ws);
    sessionStorage.setItem('axiome-investigator-last-project', p);
  }, [ORG_ID, WORKSPACE_ID, projectId] as const);
}

/** Navigates to the Study page for `projectId`, retrying the known scope-landing race (above). */
async function landOnProject(page: Page): Promise<void> {
  const attempts = 4;
  for (let i = 1; i <= attempts; i++) {
    await gotoSettled(page, `/investigator/projects/${projectId}`);
    // The shell boot (auth + scope resolution) can still be in flight after `networkidle` —
    // wait for the Study page itself to mount before reading its content, rather than racing
    // a short text check against the loading spinner.
    await page.getByTestId('investigator-home').waitFor({ state: 'visible', timeout: 30_000 }).catch(() => undefined);
    // The top-bar breadcrumb truncates the same name with an ellipsis, so a plain text match
    // is not exact=true-safe either; the page's own `<h1>` (InvestigatorHome.tsx) renders the
    // full, untruncated `project.name` and is the single source of truth for "which study".
    const landed = await page.getByRole('heading', { name: projectName, exact: true }).isVisible({ timeout: 10_000 }).catch(() => false);
    if (landed) return;
    if (i === attempts) throw new Error(`landOnProject: did not land on "${projectName}" after ${attempts} attempts`);
    await reseedScope(page);
  }
}

async function signInInvestigator(page: Page): Promise<void> {
  // Required seed (see file header) — both the `localStorage` store AND the `sessionStorage`
  // lastStudy hint that outranks it (`countRule.ts#firstKnownId` reads the hint first). With
  // either one missing or wrong, `useInvestigatorScope` can land on this shared identity's
  // FIRST workspace membership by name, which is not necessarily this test's workspace/project.
  await page.addInitScript(([org, ws, p]) => {
    localStorage.setItem('axiome-top-org', org);
    localStorage.setItem('axiome-active-workspace', ws);
    localStorage.setItem('axiome-active-project', p);
    sessionStorage.setItem('axiome-investigator-last-workspace', ws);
    sessionStorage.setItem('axiome-investigator-last-project', p);
  }, [ORG_ID, WORKSPACE_ID, projectId] as const);
  await gotoSettled(page, '/login');
  await page.locator('input[type="email"]').fill(investigator.email);
  await page.locator('input[type="password"]').fill(INVESTIGATOR_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/investigator/, { timeout: 30_000 });
  await landOnProject(page);
}

/** Mint one declared variable (label only) then fix its name/type/levels in place, per
 *  `ProjectSapVariablesCard` (AXI-2802/AXI-2808). */
async function mintVariable(page: Page, label: string, fix: { name: string; role: 'grouping_two_levels' | 'continuous'; levels?: string }): Promise<void> {
  const before = await page.locator('[data-testid^="sap-variable-"]').count();
  // `sap-variables-add-field` (`onAddField`) mints a blank row directly — no label prompt; the
  // row's own inline cells (name/label/type/levels) are fixed in place afterwards.
  await page.getByTestId('sap-variables-add-field').click();
  await expect(page.locator('[data-testid^="sap-variable-"]')).toHaveCount(before + 1, { timeout: 15_000 });
  const row = page.locator('[data-testid^="sap-variable-"]').last();
  const id = await row.getAttribute('data-testid');

  await page.getByTestId(`${id}-name`).click();
  await page.getByTestId(`${id}-name`).fill(fix.name);
  await page.getByTestId(`${id}-name`).press('Enter');

  await page.getByTestId(`${id}-label`).click();
  await page.getByTestId(`${id}-label`).fill(label);
  await page.getByTestId(`${id}-label`).press('Enter');

  await page.getByTestId(`${id}-type`).click();
  await page.getByTestId(`${id}-fix-role`).selectOption(fix.role);

  if (fix.levels) {
    const levelsCell = page.getByTestId(`${id}-levels`);
    await levelsCell.click();
    await page.getByTestId(`${id}-levels`).fill(fix.levels);
    await page.getByTestId(`${id}-levels`).press('Enter');
  }
}

/**
 * Sets the investigator's theme preference through the SERVER (`PATCH /auth/preferences`),
 * then forces a full navigation so `AuthContext`'s `syncFromServer` picks it up. A client-only
 * `localStorage` seed is overwritten by this same sync on the very next navigation — that is
 * the defect this helper exists to avoid (see the file-header note).
 */
async function setServerTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  const res = await investigator.api.patch(apiUrl('/api/v1/auth/preferences'), { data: { themePreference: theme } });
  expect(res.status(), await res.text()).toBeLessThan(300);
  await landOnProject(page);
  await expect(page.getByTestId('investigator-home')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.evaluate(() => document.documentElement.dataset.theme), { timeout: 10_000 }).toBe(theme);
}

async function shootBuffer(page: Page): Promise<Buffer> {
  await page.waitForTimeout(400);
  return page.screenshot({ fullPage: true });
}

async function captureBoth(page: Page, state: string): Promise<void> {
  await setServerTheme(page, 'dark');
  const dark = await shootBuffer(page);
  await setServerTheme(page, 'light');
  const light = await shootBuffer(page);

  // The theme-sync bug (above) produces two byte-identical screenshots when it regresses —
  // fail loudly here instead of writing a silently-wrong pair.
  expect(dark.equals(light), `state ${state}: dark and light screenshots are byte-identical`).toBe(false);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const darkPath = path.join(OUT_DIR, `study-${state}-dark.png`);
  const lightPath = path.join(OUT_DIR, `study-${state}-light.png`);
  fs.writeFileSync(darkPath, dark);
  fs.writeFileSync(lightPath, light);
  console.log(`[AXI-2608 capture] ${state} -> ${darkPath}, ${lightPath}`);
}

test.beforeAll(async () => {
  admin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  investigator = await login(INVESTIGATOR_EMAIL, INVESTIGATOR_PASSWORD);
  // The investigator identity is shared/reused across specs — record its theme preference so
  // it can be restored in `afterAll` rather than left mutated by this spec's PATCHes.
  const me = await (await investigator.api.get(apiUrl('/api/v1/auth/me'))).json();
  originalThemePreference = me.themePreference ?? null;
  projectName = `E2E AXI-2608 study-states ${Date.now()}`;
  const res = await admin.api.post(apiUrl('/api/v1/projects'), { data: { name: projectName, workspaceId: WORKSPACE_ID } });
  expect(res.status(), await res.text()).toBe(201);
  projectId = (await res.json()).id;
  const grant = await admin.api.post(apiUrl(`/api/v1/projects/${projectId}/access/grants`), { data: { userId: investigator.userId } });
  expect(grant.status(), await grant.text()).toBeLessThan(300);
});

test.afterAll(async () => {
  if (originalThemePreference) {
    await investigator.api.patch(apiUrl('/api/v1/auth/preferences'), { data: { themePreference: originalThemePreference } }).catch(() => undefined);
  }
  if (projectId) await admin.api.delete(apiUrl(`/api/v1/projects/${projectId}`)).catch(() => undefined);
  await investigator?.api.dispose();
  await admin?.api.dispose();
});

test.describe('AXI-2608 study page states capture @SI-066 @SI-065 @SI-010', () => {
  test('state 1 — set up your study', async ({ page }) => {
    await signInInvestigator(page);
    await captureBoth(page, '1-set-up-your-study');
  });

  test('state 2 — finish and finalise your plan (open draft)', async ({ page }) => {
    await signInInvestigator(page);
    await gotoSettled(page, `/investigator/projects/${projectId}/study/protocol`);
    await page.getByTestId('protocol-title').fill('AXI-2608 capture plan');
    await page.getByTestId('protocol-objective').fill('Does arm change the score?');
    await page.getByTestId('protocol-study-population').fill(POPULATION);
    await page.getByTestId('protocol-save').click();
    await expect(page.getByTestId('protocol-unsaved')).toHaveCount(0, { timeout: 15_000 });

    await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
    await expect(page.getByTestId('project-sap-page')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('sap-plan-add-primary-question').click();
    await expect(page.getByTestId('sap-add-question-modal')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('sap-add-question-text').fill('Does arm change the score?');
    await page.getByTestId('sap-add-question-submit').click();
    await expect(page.getByTestId('sap-add-question-modal')).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId('sap-plan-questions-row-Q1')).toBeVisible({ timeout: 15_000 });

    await page.getByTestId('sap-plan-timing-declared').check();
    await expect(page.getByTestId('sap-variables-card')).toBeVisible({ timeout: 15_000 });
    // AXI-2802/AXI-2808 (post-dates AXI-2602's own helper): variables are minted one at a time
    // (label only) via `AddVariableFieldControl`, then fixed in place per-row (name/type/levels)
    // — `ProjectSapVariablesCard`'s `sap-variable-<fieldId>-*` cells, not the old
    // `sap-spec-field-N-*` form this helper used before.
    await mintVariable(page, 'arm', { name: 'arm', role: 'grouping_two_levels', levels: 'A, B' });
    await mintVariable(page, 'score', { name: 'score', role: 'continuous' });

    await page.locator('[data-testid^="sap-plan-questions-row-"]').first().click();
    await expect(page.getByTestId('sap-spec-question-form')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('sap-spec-q-template').selectOption('T1');
    await page.getByTestId('sap-spec-q-slot-groupingColumn').selectOption({ label: 'arm — arm' });
    await page.getByTestId('sap-spec-q-slot-outcome').selectOption({ label: 'score — score' });
    for (const key of ['population', 'variable', 'treatmentComparison', 'intercurrentEvents', 'populationSummary']) {
      await page.getByTestId(`sap-spec-q-estimand-${key}`).fill(`AXI-2608 ${key}`);
    }
    await page.getByTestId('sap-spec-q-alpha').fill('0.05');
    await page.getByTestId('sap-spec-q-save').click();
    await expect(page).toHaveURL(new RegExp(`/investigator/projects/${projectId}/sap`));

    await captureBoth(page, '2-finish-and-finalise-your-plan');
  });

  test('state 3 — plan locked, waiting for data access', async ({ page }) => {
    await signInInvestigator(page);
    await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
    await expect.poll(async () => page.getByTestId('sap-finalise-open').isEnabled().catch(() => false), { timeout: 30_000 }).toBe(true);
    await page.getByTestId('sap-finalise-open').click();
    await expect(page.getByTestId('sap-finalise-dialog')).toBeVisible();
    await page.getByTestId('sap-finalise-confirm').click();
    await expect(page.getByTestId('sap-finalise-open')).toHaveCount(0, { timeout: 15_000 });

    await captureBoth(page, '3-plan-locked-waiting-for-data');

    const saps = await (await admin.api.get(apiUrl(`/api/v1/projects/${projectId}/saps`))).json();
    sapId = saps.id ?? saps.sapId ?? saps[0]?.id;
    const versions = await (await admin.api.get(apiUrl(`/api/v1/projects/${projectId}/saps/${sapId}/versions`))).json();
    const list = Array.isArray(versions) ? versions : versions.data ?? [];
    sapVersionId = list[0]?.id ?? list[0]?.sapVersionId;
    const qList = await (await admin.api.get(apiUrl(`/api/v1/projects/${projectId}/saps/${sapId}/versions/${sapVersionId}`))).json();
    const qs = qList.plan?.questions ?? qList.questions ?? [];
    questionId = qs[0]?.questionId ?? qs[0]?.id;
  });

  test('state 5/6/7/8 — data arrives, run, review, sign', async ({ page }) => {
    const token = `${Date.now()}`.slice(-6);
    const dataset = await uploadArmScoreDataset(token);
    await linkDataset(dataset);
    await waitReadyIngestion(dataset);

    await signInInvestigator(page);
    await captureBoth(page, '5-ready-to-run');

    await gotoSettled(page, '/investigator');
    const primary = page.getByTestId('study-primary-action');
    await expect(primary).toBeEnabled({ timeout: 30_000 });
    await primary.click();
    await captureBoth(page, '6-running'); // best-effort — may already read state 7 if the run was fast

    expect(sapId && sapVersionId, 'sap/version ids not resolved in state-3 test').toBeTruthy();
    let verdict: any = null;
    for (let i = 0; i < 40 && verdict?.state !== 'finished'; i++) {
      const v = await (await admin.api.get(apiUrl(`/api/v1/projects/${projectId}/saps/${sapId}/versions/${sapVersionId}/verdicts`))).json();
      verdict = v.questions?.[0];
      if (verdict?.state !== 'finished') await page.waitForTimeout(2_000);
    }
    await captureBoth(page, '7-review-your-results');

    // Sign as the admin (the Investigator role holds no view_analysis:publish — L6/N14):
    // the team result page's `rp-sign-button`, same second-context pattern AXI-2647 uses.
    const links = await (await admin.api.get(apiUrl(`/api/v1/projects/${projectId}/saps/${sapId}/question-analyses`))).json();
    const linkList = links.links ?? links;
    const link = linkList.find((l: any) => l.questionId === questionId) ?? linkList[0];
    const viewAnalysisId = link?.viewAnalysisId;
    if (viewAnalysisId) {
      const runIdRes = await (await admin.api.get(apiUrl(`/api/v1/view-analyses/${viewAnalysisId}`))).json();
      const runId = runIdRes.governedRunId ?? runIdRes.runId ?? runIdRes.lastRunId;
      if (runId) {
        const adminCtx = await page.context().browser()!.newContext();
        const adminPage = await adminCtx.newPage();
        await gotoSettled(adminPage, '/login');
        await adminPage.locator('input[type="email"]').fill(ADMIN_EMAIL);
        await adminPage.locator('input[type="password"]').fill(ADMIN_PASSWORD);
        await adminPage.locator('button[type="submit"]').click();
        await gotoSettled(adminPage, `/projects/${projectId}/runs/${runId}?sapId=${sapId}&questionId=${questionId}`);
        const signButton = adminPage.getByTestId('rp-sign-button');
        if (await signButton.isVisible({ timeout: 15_000 }).catch(() => false)) {
          await signButton.click();
          await expect(adminPage.getByTestId('rp-signed-note')).toBeVisible({ timeout: 30_000 });
        }
        await adminCtx.close();
      }
    }

    await captureBoth(page, '8-report-signed');
  });
});
