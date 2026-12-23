import { test, expect, type Page } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { RuleStudioWorld, RUN } from './harness/world';

/**
 * AXI-3163 (bug fix, epic AXI-2873 — FR34): a Rule Family chosen in the Studio's Settings tab is
 * saved, in edit state (PATCH) and in create state (POST), as the classic pages save it.
 * Scenarios: `axiome-docs/manual-e2e/AXI-2873-Rule-Studio.md` §2.9 (9.1 edit, 9.2 create).
 *
 * E2E CONTRACT: drawer Settings tab `rule-studio-drawer-tab-settings`; family selector
 * `rule-family-selector` with one checkbox per assignable family `rule-family-selector-option-<id>`;
 * edit save `rule-studio-save-draft`; create `rule-studio-create-submit`. Membership is read back from
 * `GET /rule-family-membership/rules/:id` — the server's word, never the page's.
 *
 * Fixtures: a throwaway workspace-scope draft rule (`RuleStudioWorld.draftRule`) and one
 * organization-scope family in that rule's organization, both removed afterwards. The admin
 * identity creates the family, so it may assign it.
 */

let world: RuleStudioWorld;
let organizationId: string;
let familyId: string;
const createdFamilies: string[] = [];

const FIRST_PAINT = { timeout: 60_000 };
test.describe.configure({ timeout: 240_000, mode: 'serial' });

const orgHeader = () => ({ 'X-Organization-Id': organizationId });

async function familiesOf(ruleId: string): Promise<string[]> {
  const res = await world.api.get(`/api/v1/rule-family-membership/rules/${ruleId}`, orgHeader());
  expect(res.status, `families of ${ruleId}`).toBe(200);
  return (res.body.families ?? []).map((f: { id: string }) => f.id);
}

async function pickFamilyInSettings(page: Page): Promise<void> {
  await page.getByTestId('rule-studio-drawer-tab-settings').click();
  await expect(page.getByTestId('rule-family-selector')).toBeVisible();
  const option = page.getByTestId(`rule-family-selector-option-${familyId}`);
  await option.check();
  await expect(option).toBeChecked();
}

test.beforeAll(async () => {
  world = await RuleStudioWorld.create();
  const probe = await world.draftRule('fam-probe');
  organizationId = (await world.rule(probe.id)).ownerOrganizationId;
  expect(organizationId, 'fixture rule resolves an owner organization').toBeTruthy();
  const res = await world.api.post('/api/v1/rule-families', { name: `E2E AXI-3163 family ${RUN}`, scope: 'organization' }, orgHeader());
  expect(res.status, `create family: ${JSON.stringify(res.body)}`).toBeLessThan(300);
  familyId = res.body.id;
  createdFamilies.push(familyId);
});

test.afterAll(async () => {
  await world.dispose().catch(() => undefined);
  const cleanup = await RuleStudioWorld.create();
  for (const id of createdFamilies) {
    await cleanup.api.ctx.delete(apiUrl(`/api/v1/rule-families/${id}`), { headers: orgHeader() }).catch(() => undefined);
  }
  await cleanup.dispose().catch(() => undefined);
});

test.describe('AXI-3163 §2.9 family chosen in the Studio is saved (FR34)', { tag: ['@SI-035'] }, () => {
  test('FR34 AC8 — edit state: a family checked in the Settings tab is saved with the rule (9.1)', async ({ page }) => {
    const rule = await world.draftRule('fam-edit');
    expect(await familiesOf(rule.id)).not.toContain(familyId);
    await page.goto(`/rules/${rule.id}`);
    await expect(page.getByTestId('rule-studio-page')).toBeVisible(FIRST_PAINT);
    await page.getByTestId('rule-studio-primary-action').click();
    await expect(page.getByTestId('rule-studio-page')).toHaveAttribute('data-mode', 'edit');
    await pickFamilyInSettings(page);
    await page.getByTestId('rule-studio-save-draft').click();
    await expect.poll(() => familiesOf(rule.id)).toContain(familyId);
    await expect(page.getByTestId('rule-studio-save-error')).toHaveCount(0);
  });

  test('FR34 AC10 — create state: a family checked in the Settings tab is sent with the new rule (9.2)', async ({ page }) => {
    await page.addInitScript(
      ([org, ws]) => {
        localStorage.setItem('axiome-top-org', org);
        localStorage.setItem('axiome-active-workspace', ws);
        localStorage.removeItem('axiome-active-project');
      },
      [organizationId, world.workspaceId ?? ''],
    );
    await page.goto('/rules/new');
    await expect(page.getByTestId('rule-studio-page')).toHaveAttribute('data-mode', 'create', FIRST_PAINT);
    await page.getByTestId('create-rule-type-INTERPRET_RULE').click();
    await page.getByTestId('create-rule-new-prefix').fill('ETW');
    await page.getByTestId('create-rule-new-prefix').blur();
    await page.getByTestId('rule-studio-create-title').fill(`E2E family create ${RUN}`);
    await page.getByTestId('rule-studio-create-question').fill('E2E question?');
    await pickFamilyInSettings(page);
    await page.getByTestId('rule-studio-create-submit').click();
    await expect(page).toHaveURL(/\/rules\/(?!new)[^/]+$/);
    const id = page.url().split('/').pop()!;
    world.created.push(id);
    await expect.poll(() => familiesOf(id)).toContain(familyId);
  });
});
