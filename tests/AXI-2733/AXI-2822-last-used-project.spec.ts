import { expect, test, request as apiRequest, type APIRequestContext, type Page } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { gotoSettled } from '../AXI-2308/harness/new-analysis';

/**
 * AXI-2822 (epic AXI-2733 — HG FR8 as amended; found by AXI-2820): the Investigator lands on his
 * own persisted selection, never on a stale session hint or a first-by-name fallback.
 *  - AC1: a persisted project (localStorage, written by his own pick) wins over the session
 *    last-study hint naming another project.
 *  - AC2: with no project known, the first-by-name project lands for the page only: nothing is
 *    written to localStorage or to the session hint, so his next real selection is not outranked.
 *  - Review round 1 (B1): with no workspace known, the first-by-name workspace IS persisted
 *    (every request carries its scope from localStorage as `X-Workspace-Id`), marked as the
 *    fallback and never written to the session hint — every API request the page sends carries the
 *    landed workspace.
 *  - AC3 (a single-project workspace auto-lands and is stored as before) is held by unit tests
 *    (UT-INVESTIGATOR-6749, 6753): the shared investigator identity belongs to no single-project
 *    workspace this spec could create without a platform admin.
 * Scenarios: `axiome-docs/manual-e2e/AXI-2733-Investigator-SAP-Follow-Ups.md` § AXI-2822 (2822.1–2822.3).
 *
 * E2E CONTRACT — the REAL surfaces: the real `/login` page, the real investigator shell and its
 * scope reads; nothing routed or doubled. Two throwaway projects in the shared "Mag4 -
 * Investigator" workspace (created and deleted by `admin@cro-one.com`, the workspace admin; the
 * seeded `investigator@axiomebio.com` is granted both). Storage is seeded only the way the product
 * itself writes it. FRONT = `BASE_URL` (the story branch's Vite when run before merge).
 *
 * Run: `npx playwright test tests/AXI-2733/AXI-2822-* --project chromium --no-deps`.
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 180_000 });

const WORKSPACE_ID = '1eebb49b-a1f6-4e69-b880-20d0e7d1f739';
const ORG_ID = 'e2f053a6-7d65-4dd1-81e1-f40b5d3709a3';
const ADMIN_EMAIL = process.env.E2E_TEST_EMAIL ?? 'admin@cro-one.com';
const ADMIN_PASSWORD = process.env.E2E_TEST_PASSWORD ?? 'admin';
const INVESTIGATOR_EMAIL = process.env.E2E_INVESTIGATOR_EMAIL ?? 'investigator@axiomebio.com';
const INVESTIGATOR_PASSWORD = process.env.E2E_INVESTIGATOR_PASSWORD ?? 'test';
const FALLBACK_MARK = 'axiome-investigator-fallback-workspace';

interface Person { userId: string; api: APIRequestContext }
interface Project { id: string; name: string }

let admin: Person;
let investigator: Person;
let first: Project; // the hint names this one
let chosen: Project; // his persisted selection

async function login(email: string, password: string): Promise<Person> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email}: ${res.status()}`).toBe(true);
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  const api = await apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}`, 'X-Workspace-Id': WORKSPACE_ID } });
  const me = await (await api.get(apiUrl('/api/v1/auth/me'))).json();
  return { userId: me.id, api };
}

async function createProject(label: string): Promise<Project> {
  const name = `E2E AXI-2822 ${label} ${Date.now()}`;
  const res = await admin.api.post(apiUrl('/api/v1/projects'), { data: { name, workspaceId: WORKSPACE_ID } });
  expect(res.status(), await res.text()).toBe(201);
  const id = (await res.json()).id as string;
  const grant = await admin.api.post(apiUrl(`/api/v1/projects/${id}/access/grants`), { data: { userId: investigator.userId } });
  expect(grant.status(), await grant.text()).toBeLessThan(300);
  return { id, name };
}

/** The real login page; the shell then resolves the scope from whatever storage holds. */
async function signIn(page: Page): Promise<void> {
  await gotoSettled(page, '/login');
  await page.locator('input[type="email"]').fill(INVESTIGATOR_EMAIL);
  await page.locator('input[type="password"]').fill(INVESTIGATOR_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/investigator/, { timeout: 30_000 });
  await expect(page.getByTestId('investigator-home')).toBeVisible({ timeout: 30_000 });
}

const storage = (page: Page) => page.evaluate((mark) => ({
  workspace: localStorage.getItem('axiome-active-workspace'),
  org: localStorage.getItem('axiome-top-org'),
  project: localStorage.getItem('axiome-active-project'),
  mark: localStorage.getItem(mark),
  hintWorkspace: sessionStorage.getItem('axiome-investigator-last-workspace'),
  hintProject: sessionStorage.getItem('axiome-investigator-last-project'),
}), FALLBACK_MARK);

test.beforeAll(async () => {
  test.setTimeout(120_000);
  admin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  investigator = await login(INVESTIGATOR_EMAIL, INVESTIGATOR_PASSWORD);
  first = await createProject('hinted');
  chosen = await createProject('chosen');
});

test.afterAll(async () => {
  for (const p of [first, chosen]) if (p) await admin.api.delete(apiUrl(`/api/v1/projects/${p.id}`)).catch(() => undefined);
  await investigator?.api.dispose();
  await admin?.api.dispose();
});

test.describe('AXI-2822 investigator lands on his own selection, never a stored fallback @SI-066 @SI-030', () => {
  test('AC1 FR8 AXI-2822.1 a persisted project selection wins over a stale session hint naming another project', async ({ page }) => {
    // Arrange — his own pick persisted; the session hint (as an earlier landing would leave it) names another project
    await page.addInitScript(([org, ws, mine, hinted]) => {
      if (sessionStorage.getItem('axi2822-seeded')) return;
      sessionStorage.setItem('axi2822-seeded', '1');
      localStorage.setItem('axiome-top-org', org);
      localStorage.setItem('axiome-active-workspace', ws);
      localStorage.setItem('axiome-active-project', mine);
      sessionStorage.setItem('axiome-investigator-last-workspace', ws);
      sessionStorage.setItem('axiome-investigator-last-project', hinted);
    }, [ORG_ID, WORKSPACE_ID, chosen.id, first.id] as const);

    // Act
    await signIn(page);

    // Assert — his project, and the hint now follows it
    await expect(page.getByRole('heading', { name: chosen.name, exact: true })).toBeVisible({ timeout: 30_000 });
    expect(await storage(page)).toMatchObject({ project: chosen.id, hintProject: chosen.id });
    await page.reload();
    await expect(page.getByRole('heading', { name: chosen.name, exact: true })).toBeVisible({ timeout: 30_000 });
  });

  test('AC2 FR8 AXI-2822.2 with no project known the first-by-name project lands for the page only; his next selection then lands', async ({ page }) => {
    // Arrange — workspace known, no project anywhere
    await page.addInitScript(([org, ws]) => {
      if (sessionStorage.getItem('axi2822-seeded')) return;
      sessionStorage.setItem('axi2822-seeded', '1');
      localStorage.setItem('axiome-top-org', org);
      localStorage.setItem('axiome-active-workspace', ws);
      localStorage.removeItem('axiome-active-project');
    }, [ORG_ID, WORKSPACE_ID] as const);

    // Act
    await signIn(page);

    // Assert — a project landed, but nothing records it as his choice
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 });
    expect(await storage(page)).toMatchObject({ workspace: WORKSPACE_ID, project: null, hintProject: null });

    // Act — he selects a project the way the product persists it, then reloads
    await page.evaluate((p) => localStorage.setItem('axiome-active-project', p), chosen.id);
    await page.reload();

    // Assert — the fallback never outranks his selection
    await expect(page.getByRole('heading', { name: chosen.name, exact: true })).toBeVisible({ timeout: 30_000 });
  });

  test('FR8 AXI-2822.3 with no workspace known the fallback workspace is persisted and marked, and every request carries it as X-Workspace-Id', async ({ page }) => {
    // Arrange — a fresh browser: nothing stored at all; record the workspace header of every API request
    const headers: string[] = [];
    page.on('request', (r) => {
      const ws = r.headers()['x-workspace-id'];
      if (ws && new URL(r.url()).pathname.startsWith('/api/')) headers.push(ws);
    });

    // Act — the real login; the landed workspace may hold no project, so wait on the scope, not the home
    await gotoSettled(page, '/login');
    await page.locator('input[type="email"]').fill(INVESTIGATOR_EMAIL);
    await page.locator('input[type="password"]').fill(INVESTIGATOR_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/investigator/, { timeout: 30_000 });
    await expect.poll(async () => (await storage(page)).workspace, { timeout: 30_000 }).not.toBeNull();
    const landed = await storage(page);
    headers.length = 0;
    await gotoSettled(page, '/investigator');

    // Assert — persisted (org + workspace), marked as the fallback, not remembered as his choice
    expect(landed.workspace).not.toBeNull();
    expect(landed.org).not.toBeNull();
    expect(landed.mark).toBe(landed.workspace);
    expect(landed.hintWorkspace).toBeNull();
    // every scoped request after the landing carries the landed workspace — no drift
    expect(headers.length).toBeGreaterThan(0);
    expect([...new Set(headers)]).toEqual([landed.workspace]);
    expect((await storage(page)).workspace).toBe(landed.workspace);
  });
});
