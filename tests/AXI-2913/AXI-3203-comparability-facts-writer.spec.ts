import { expect, test, request as apiRequest, type APIRequestContext, type Page, type Request } from '@playwright/test';
import { BASE_URL, apiUrl } from '../../config/env';

/**
 * AXI-3203 (epic AXI-2913 — A35, FR154, FR155, FR156, FR160, AC27, AC30, EC38; SI-014 datasets,
 * SI-002 gateway, SI-030 tracking). Scenarios: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md`
 * §A35, rows A35-1..A35-8 (A35-6 is `manual`, reason stated there).
 *
 * A person holding the D21 permission (pending ruling; the lead recommendation
 * `governs_analysis_parameters` is implemented) states a dataset's four comparability facts on the
 * dataset page; each statement appends a `comparability_metadata` row, the newest wins, the
 * earlier ones are kept. The row is the workspace's; the author is recorded for audit.
 *
 * DATA PRECONDITIONS (all from env; every test skips when its env is not set):
 *   AXI3203_WORKSPACE_ID     the steward's workspace
 *   AXI3203_DATASET_ID       a dataset of that workspace (facts are appended to it)
 *   AXI3203_SECOND_DATASET_ID  another dataset of the same workspace, never stated (EC38)
 *   AXI3203_FOREIGN_DATASET_ID a dataset of ANOTHER workspace (FR155)
 *   E2E_TEST_EMAIL / E2E_TEST_PASSWORD      a member holding governs_analysis_parameters
 *   E2E_READER_EMAIL / E2E_READER_PASSWORD  a member of the same workspace WITHOUT it
 *   AXI3203_ANALYTICS=1      only when the served front has VITE_ANALYTICS_ENABLED=true (A35-8)
 *
 *   BASE_URL=... API_BASE_URL=... AXI3203_WORKSPACE_ID=... AXI3203_DATASET_ID=... \
 *   npx playwright test tests/AXI-2913/AXI-3203-*
 *
 * STATUS: AUTHORED, NOT RUN. The slice needs migration
 * `20261224120000_add_comparability_metadata_stated_by` applied, and the only stack available is
 * the shared demo database, which agents must not migrate or write to. Credentials only from env.
 */

const WS = process.env.AXI3203_WORKSPACE_ID;
const DS = process.env.AXI3203_DATASET_ID;
const SECOND_DS = process.env.AXI3203_SECOND_DATASET_ID;
const FOREIGN_DS = process.env.AXI3203_FOREIGN_DATASET_ID;
const EMAIL = process.env.E2E_TEST_EMAIL;
const PASSWORD = process.env.E2E_TEST_PASSWORD;
const READER_EMAIL = process.env.E2E_READER_EMAIL;
const READER_PASSWORD = process.env.E2E_READER_PASSWORD;
const ANALYTICS = process.env.AXI3203_ANALYTICS === '1';
const RANDOM_DS = '7c0d7a6e-0b1f-4c1d-9c5e-3a2b1c0d9e8f';

const FACTS = { gateParent: 'CD45+ live cells', cryoState: 'post_thaw', panel: 'TBNK-12', gatingVersion: 'gs-v3' };

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 120_000 });

interface Session { api: APIRequestContext; accessToken: string; refreshToken: string; userId: string }

async function login(email: string, password: string): Promise<Session> {
  const anon = await apiRequest.newContext();
  const res = await anon.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login: ${res.status()}`).toBeTruthy();
  const body = await res.json();
  await anon.dispose();
  const api = await apiRequest.newContext({
    extraHTTPHeaders: { Authorization: `Bearer ${body.accessToken}`, 'X-Workspace-Id': WS as string },
  });
  const me = await api.get(apiUrl('/api/v1/workspace-permissions/me'));
  expect(me.ok(), `permissions/me: ${me.status()}`).toBeTruthy();
  const userId = body.user?.id ?? JSON.parse(Buffer.from(body.accessToken.split('.')[1], 'base64url').toString()).sub;
  return { api, accessToken: body.accessToken, refreshToken: body.refreshToken, userId };
}

async function signInBrowser(page: Page, session: Session): Promise<void> {
  await page.addInitScript(
    ([access, refresh, ws]) => {
      localStorage.setItem('access_token', access);
      localStorage.setItem('refresh_token', refresh);
      localStorage.setItem('axiome-active-workspace', ws);
    },
    [session.accessToken, session.refreshToken, WS as string] as const,
  );
}

const factsUrl = (datasetId: string) => apiUrl(`/api/v1/discovery/datasets/${datasetId}/comparability-facts`);

async function readFacts(session: Session, datasetId: string): Promise<any> {
  const res = await session.api.get(factsUrl(datasetId));
  expect(res.ok(), `GET comparability-facts: ${res.status()}`).toBeTruthy();
  return res.json();
}

async function openSemanticsTab(page: Page): Promise<void> {
  await page.goto(`${BASE_URL}/datasets/${DS}`);
  await page.getByRole('tab', { name: 'Semantics' }).click();
  await expect(page.getByTestId('cf-panel')).toBeVisible({ timeout: 30_000 });
}

test.describe('AXI-3203 comparability facts writer @SI-014 @SI-002', () => {
  test.skip(!WS || !DS || !EMAIL || !PASSWORD, 'AXI3203_WORKSPACE_ID, AXI3203_DATASET_ID and E2E_TEST_EMAIL/PASSWORD are required');

  let steward: Session;
  test.beforeAll(async () => { steward = await login(EMAIL as string, PASSWORD as string); });

  test('A35-1 FR154 FR156 a permitted person states the four facts; who and when are shown @SI-014', async ({ page }) => {
    const before = (await readFacts(steward, DS as string)).historyTotal as number;
    await signInBrowser(page, steward);
    await openSemanticsTab(page);
    await page.getByTestId('cf-edit').click();
    for (const [key, value] of Object.entries(FACTS)) {
      await page.getByTestId(`cf-input-${key}`).fill(value);
    }
    await page.getByTestId('cf-save').click();
    await expect(page.getByTestId('cf-notice')).toBeVisible();
    await expect(page.getByTestId('cf-current-meta')).toContainText('Stated by You');
    for (const [key, value] of Object.entries(FACTS)) {
      await expect(page.getByTestId(`cf-fact-${key}`)).toContainText(value);
    }
    const read = await readFacts(steward, DS as string);
    expect(read.historyTotal).toBe(before + 1);
    expect(read.current).toMatchObject({ facts: FACTS, statedBy: steward.userId, source: 'stated_by_person' });
  });

  test('A35-2 FR155 NFR3 a correction is a new row: the newest wins, the first is kept unedited @SI-014', async ({ page }) => {
    const first = (await readFacts(steward, DS as string)).current;
    await signInBrowser(page, steward);
    await openSemanticsTab(page);
    await page.getByTestId('cf-edit').click();
    await page.getByTestId('cf-input-cryoState').fill('');
    await page.getByTestId('cf-save').click();
    await expect(page.getByTestId('cf-fact-cryoState')).toContainText('Not stated');
    await expect(page.getByTestId('cf-history')).toBeVisible();
    const read = await readFacts(steward, DS as string);
    expect(read.current.facts).toEqual({ ...FACTS, cryoState: null });
    expect(read.history[1]).toEqual(first);
    expect(new Date(read.history[0].capturedAt).getTime()).toBeGreaterThan(new Date(first.capturedAt).getTime());
  });

  test('A35-3 FR155 a dataset of another workspace is refused exactly like a missing one @SI-002', async () => {
    test.skip(!FOREIGN_DS, 'AXI3203_FOREIGN_DATASET_ID is required');
    const foreign = await steward.api.post(factsUrl(FOREIGN_DS as string), { data: FACTS });
    const missing = await steward.api.post(factsUrl(RANDOM_DS), { data: FACTS });
    expect(foreign.status()).toBe(404);
    expect(missing.status()).toBe(404);
    expect((await foreign.json()).message).toBe((await missing.json()).message);
  });

  test('A35-5 FR154 nothing but the four facts is accepted @SI-002', async () => {
    const before = (await readFacts(steward, DS as string)).historyTotal as number;
    for (const body of [
      { ...FACTS, workspaceId: WS },
      { ...FACTS, statedBy: 'someone-else' },
      { ...FACTS, source: 'upload.csv' },
      { panel: 7 },
      {},
    ]) {
      const res = await steward.api.post(factsUrl(DS as string), { data: body });
      expect(res.status(), JSON.stringify(body)).toBe(400);
    }
    expect((await readFacts(steward, DS as string)).historyTotal).toBe(before);
  });

  test('A35-7 EC38 a row stated for one dataset is never read for another @SI-014', async () => {
    test.skip(!SECOND_DS, 'AXI3203_SECOND_DATASET_ID is required');
    const read = await readFacts(steward, SECOND_DS as string);
    expect(read.current).toBeNull();
    expect(read.historyTotal).toBe(0);
  });

  test('A35-4 D21 FR154 without the permission the section is read-only and a POST is 403 @SI-002', async ({ page }) => {
    test.skip(!READER_EMAIL || !READER_PASSWORD, 'E2E_READER_EMAIL/PASSWORD are required');
    const reader = await login(READER_EMAIL as string, READER_PASSWORD as string);
    const res = await reader.api.post(factsUrl(DS as string), { data: FACTS });
    expect(res.status()).toBe(403);
    await signInBrowser(page, reader);
    await openSemanticsTab(page);
    await expect(page.getByTestId('cf-readonly')).toBeVisible();
    await expect(page.getByTestId('cf-edit')).toHaveCount(0);
    await expect(page.getByTestId('cf-current')).toBeVisible();
    // FR156: another person's statement names its author, never a raw user id.
    await expect(page.getByTestId('cf-current-meta')).not.toContainText(steward.userId);
  });

  test('A35-8 FR160 AC30 NFR16 comparability_facts_stated carries the fact count and the actor role only @SI-030', async ({ page }) => {
    test.skip(!ANALYTICS, 'AXI3203_ANALYTICS=1 is required: the served front must have VITE_ANALYTICS_ENABLED=true');
    const events: unknown[] = [];
    page.on('request', (req: Request) => {
      if (req.method() === 'POST' && /\/events\b/.test(req.url())) {
        try { events.push(req.postDataJSON()); } catch { /* not JSON */ }
      }
    });
    await signInBrowser(page, steward);
    await openSemanticsTab(page);
    await page.getByTestId('cf-edit').click();
    for (const [key, value] of Object.entries(FACTS)) {
      await page.getByTestId(`cf-input-${key}`).fill(value);
    }
    await page.getByTestId('cf-save').click();
    await expect(page.getByTestId('cf-notice')).toBeVisible();
    await expect.poll(() => JSON.stringify(events).includes('comparability_facts_stated'), { timeout: 20_000 }).toBe(true);
    const wire = JSON.stringify(events);
    expect(wire).toContain('"fact_count":4');
    expect(wire).toMatch(/"actor_role":"[^"]+"/);
    for (const value of Object.values(FACTS)) expect(wire).not.toContain(value);
  });
});
