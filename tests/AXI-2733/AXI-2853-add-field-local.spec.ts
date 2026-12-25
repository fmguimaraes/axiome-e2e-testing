import { expect, test, request as apiRequest, type APIRequestContext, type Page, type Response } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { choose, gotoSettled } from '../AXI-2308/harness/new-analysis';

/**
 * AXI-2853 (epic AXI-2733 — Plan Before Data FR19 as amended; found by AXI-2608): the Study page
 * variables card never saves a blank-named variable row to the SAP draft. "+ Add field" opens a
 * LOCAL row that is saved only once it carries a name and a label; an in-place edit that blanks a
 * name is refused on the card with its reason; switching a variable to a grouping role declares
 * `levels: []`, so the save is admitted. The class under test: no card write is ever answered
 * `422 SAP_CONTENT_INVALID`. Scenarios: `axiome-docs/manual-e2e/AXI-2733-Investigator-SAP-Follow-Ups.md`
 * § AXI-2853 (2853.1–2853.3).
 *
 * E2E CONTRACT — the REAL surfaces: sign-in, the Investigator Study plan page, the real draft
 * routes; nothing routed or doubled. Same shared-workspace shape as AXI-2608 (a throwaway PROJECT
 * in "Mag4 - Investigator", deleted in `afterAll`; `admin@cro-one.com` holds the workspace admin
 * role there, `investigator@axiomebio.com` the seeded Investigator role). The FRONT under test is
 * `BASE_URL` (the story branch's Vite when run before merge). Every product write is made by the
 * page; the spec only observes the SAP draft writes and their statuses.
 *
 * Run: `npx playwright test tests/AXI-2733/AXI-2853-* --project chromium --no-deps`.
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 240_000 });

const WORKSPACE_ID = '1eebb49b-a1f6-4e69-b880-20d0e7d1f739';
const ORG_ID = 'e2f053a6-7d65-4dd1-81e1-f40b5d3709a3';
const ADMIN_EMAIL = process.env.E2E_TEST_EMAIL ?? 'admin@cro-one.com';
const ADMIN_PASSWORD = process.env.E2E_TEST_PASSWORD ?? 'admin';
const INVESTIGATOR_EMAIL = process.env.E2E_INVESTIGATOR_EMAIL ?? 'investigator@axiomebio.com';
const INVESTIGATOR_PASSWORD = process.env.E2E_INVESTIGATOR_PASSWORD ?? 'test';

interface Person { userId: string; api: APIRequestContext }
interface DraftWrite { method: string; path: string; status: number; body: string }

let admin: Person;
let investigator: Person;
let projectId: string;
let projectName: string;
const writes: DraftWrite[] = [];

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

/** Records every non-GET response of this project's SAP routes (status + body) the page receives. */
function observeDraftWrites(page: Page): void {
  page.on('response', async (res: Response) => {
    const req = res.request();
    const url = new URL(res.url());
    if (req.method() === 'GET' || req.method() === 'OPTIONS' || !url.pathname.includes(`/projects/${projectId}/sap`)) return;
    writes.push({ method: req.method(), path: url.pathname, status: res.status(), body: await res.text().catch(() => '') });
  });
}

const fieldWrites = () => writes.filter((w) => /\/draft$/.test(w.path) && w.method === 'PUT');
const variableRows = (page: Page) => page.locator('tr[data-testid^="sap-variable-"]');

async function signInInvestigator(page: Page): Promise<void> {
  await page.addInitScript(([org, ws, p]) => {
    localStorage.setItem('axiome-top-org', org);
    localStorage.setItem('axiome-active-workspace', ws);
    localStorage.setItem('axiome-active-project', p);
  }, [ORG_ID, WORKSPACE_ID, projectId] as const);
  await gotoSettled(page, '/login');
  await page.locator('input[type="email"]').fill(INVESTIGATOR_EMAIL);
  await page.locator('input[type="password"]').fill(INVESTIGATOR_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/investigator/, { timeout: 30_000 });
}

/** Protocol saved, one question added, variables declared before data: the card is shown. */
async function openVariablesCard(page: Page): Promise<void> {
  await gotoSettled(page, `/investigator/projects/${projectId}/study/protocol`);
  await page.getByTestId('protocol-title').fill('AXI-2853 plan');
  await page.getByTestId('protocol-objective').fill('Does arm change the score?');
  await page.getByTestId('protocol-study-population').fill('Adults with a measured arm and score, 18-75 years');
  await page.getByTestId('protocol-save').click();
  await expect(page.getByTestId('protocol-unsaved')).toHaveCount(0, { timeout: 15_000 });

  await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
  await expect(page.getByTestId('project-sap-page')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('sap-plan-add-primary-question').click();
  await expect(page.getByTestId('sap-add-question-modal')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('sap-add-question-text').fill('Does arm change the score?');
  await page.getByTestId('sap-add-question-submit').click();
  await expect(page.getByTestId('sap-add-question-modal')).toHaveCount(0, { timeout: 15_000 });
  await page.getByTestId('sap-plan-timing-declared').check();
  await expect(page.getByTestId('sap-variables-card')).toBeVisible({ timeout: 15_000 });
}

test.beforeAll(async () => {
  test.setTimeout(120_000);
  admin = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  investigator = await login(INVESTIGATOR_EMAIL, INVESTIGATOR_PASSWORD);
  projectName = `E2E AXI-2853 add field ${Date.now()}`;
  const res = await admin.api.post(apiUrl('/api/v1/projects'), { data: { name: projectName, workspaceId: WORKSPACE_ID } });
  expect(res.status(), await res.text()).toBe(201);
  projectId = (await res.json()).id;
  const grant = await admin.api.post(apiUrl(`/api/v1/projects/${projectId}/access/grants`), { data: { userId: investigator.userId } });
  expect(grant.status(), await grant.text()).toBeLessThan(300);
});

test.afterAll(async () => {
  if (projectId) await admin.api.delete(apiUrl(`/api/v1/projects/${projectId}`)).catch(() => undefined);
  await investigator?.api.dispose();
  await admin?.api.dispose();
});

test.describe('AXI-2853 variables card: no blank variable row reaches the SAP draft @SI-066 @SI-042', () => {
  test('FR19 AXI-2853.1 "+ Add field" opens a local row; nothing is saved until it has a name and a label, then one admitted save', async ({ page }) => {
    // Arrange
    observeDraftWrites(page);
    await signInInvestigator(page);
    await openVariablesCard(page);
    const rowsBefore = await variableRows(page).count();
    const savesBefore = fieldWrites().length;

    // Act — open the local row, leave it blank, cancel; then open it again and name it
    await choose(page, 'sap-variables-add-field');
    await expect(page.getByTestId('sap-variables-new-field')).toBeVisible();
    await expect(page.getByTestId('sap-variables-new-field-confirm')).toBeDisabled();
    await page.getByTestId('sap-variables-new-field-name').fill('arm');
    await expect(page.getByTestId('sap-variables-new-field-confirm')).toBeDisabled();
    await choose(page, 'sap-variables-new-field-cancel');
    await expect(page.getByTestId('sap-variables-new-field')).toHaveCount(0);
    expect(fieldWrites().length, 'a blank or half-named row is never saved').toBe(savesBefore);
    await expect(variableRows(page)).toHaveCount(rowsBefore);

    await choose(page, 'sap-variables-add-field');
    await page.getByTestId('sap-variables-new-field-name').fill('arm');
    await page.getByTestId('sap-variables-new-field-label').fill('Treatment arm');
    await choose(page, 'sap-variables-new-field-confirm');

    // Assert — exactly one save, admitted, and the named row is shown
    await expect(variableRows(page)).toHaveCount(rowsBefore + 1, { timeout: 15_000 });
    await expect.poll(() => fieldWrites().length, { timeout: 15_000 }).toBe(savesBefore + 1);
    const save = fieldWrites().at(-1) as DraftWrite;
    expect(save.status, save.body).toBeLessThan(300);
    expect(writes.filter((w) => w.status === 422), 'no 422 SAP_CONTENT_INVALID').toEqual([]);
    await expect(page.getByTestId('sap-variables-new-field')).toHaveCount(0);
    await expect(variableRows(page).last()).toContainText('Treatment arm');
  });

  test('FR19 AXI-2853.2 blanking a variable name in place is refused on the card with its reason; nothing is saved', async ({ page }) => {
    // Arrange
    observeDraftWrites(page);
    await signInInvestigator(page);
    await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
    await expect(page.getByTestId('sap-variables-card')).toBeVisible({ timeout: 30_000 });
    const row = variableRows(page).last();
    const id = (await row.getAttribute('data-testid')) as string;
    const savesBefore = fieldWrites().length;

    // Act
    await page.getByTestId(`${id}-name`).click();
    await page.getByTestId(`${id}-name`).fill('');
    await page.getByTestId(`${id}-name`).press('Enter');

    // Assert
    await expect(page.getByTestId('sap-variables-write-refusal')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('sap-variables-write-refusal')).not.toBeEmpty();
    expect(fieldWrites().length, 'the refused edit is never sent').toBe(savesBefore);
    await page.reload();
    await expect(page.getByTestId(`${id}-name`)).toHaveText('arm', { timeout: 30_000 });
  });

  test('FR19 AXI-2853.3 switching a variable to a grouping role is saved (levels declared) and its levels then set', async ({ page }) => {
    // Arrange
    observeDraftWrites(page);
    await signInInvestigator(page);
    await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
    await expect(page.getByTestId('sap-variables-card')).toBeVisible({ timeout: 30_000 });
    const id = (await variableRows(page).last().getAttribute('data-testid')) as string;
    const savesBefore = fieldWrites().length;

    // Act
    await page.getByTestId(`${id}-type`).click();
    await page.getByTestId(`${id}-fix-role`).selectOption('grouping_two_levels');
    await expect.poll(() => fieldWrites().length, { timeout: 15_000 }).toBe(savesBefore + 1);
    await page.getByTestId(`${id}-levels`).click();
    await page.getByTestId(`${id}-levels`).fill('A, B');
    await page.getByTestId(`${id}-levels`).press('Enter');

    // Assert — both saves admitted, nothing answered 422; the role and levels survive a reload
    await expect.poll(() => fieldWrites().length, { timeout: 15_000 }).toBe(savesBefore + 2);
    for (const w of fieldWrites().slice(savesBefore)) expect(w.status, w.body).toBeLessThan(300);
    expect(writes.filter((w) => w.status === 422), 'no 422 SAP_CONTENT_INVALID').toEqual([]);
    const draft = await (await investigator.api.get(apiUrl(`/api/v1/projects/${projectId}/sap-draft`))).json();
    const field = draft.plan.dataSpecification.fields.find((f: { name: string }) => f.name === 'arm');
    expect(field.semanticRole).toBe('grouping_two_levels');
    expect(field.levels).toEqual(['A', 'B']);
  });
});
