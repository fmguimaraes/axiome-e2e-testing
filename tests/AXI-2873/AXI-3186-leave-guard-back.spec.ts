import { test, expect, type Page } from '@playwright/test';
import { RuleStudioWorld, RUN, canvasNode, twoConditionDefinition } from './harness/world';

/**
 * AXI-3186 (bug fix, epic AXI-2873) — EC18 / NFR11: leaving the Rule Studio with unsaved actions
 * through the BROWSER (Back button, reload) asks for confirmation. Scenarios 4.7–4.9 of
 * `axiome-docs/manual-e2e/AXI-2873-Rule-Studio.md`. The in-app link case is 4.6 in
 * `epic-rule-studio.spec.ts`.
 *
 * E2E CONTRACT: `/rules/:id` = Studio; `rule-studio-primary-action` enters edit mode
 * (`data-mode=edit` on `rule-studio-page`); `rule-studio-add-standalone` opens the "Add a
 * standalone input" dialog. The confirmation is `window.confirm` with the unsaved-changes
 * message (Back) and the native `beforeunload` prompt (reload).
 */

let world: RuleStudioWorld;

test.beforeAll(async () => {
  world = await RuleStudioWorld.create();
});
test.afterAll(async () => {
  await world.dispose();
});

const FIRST_PAINT = { timeout: 60_000 };
test.describe.configure({ timeout: 240_000 });

/** Rules list first, so Back has a page to return to; then the rule, in edit mode, with one unsaved input. */
async function openDirtyStudio(page: Page, slug: string): Promise<{ id: string; input: string }> {
  const rule = await world.draftRule(slug, twoConditionDefinition());
  await page.goto('/rules');
  await expect(page).toHaveURL(/\/rules$/, FIRST_PAINT);
  await page.goto(`/rules/${rule.id}`);
  await expect(page.getByTestId('rule-studio-page')).toBeVisible(FIRST_PAINT);
  await page.getByTestId('rule-studio-primary-action').click();
  await expect(page.getByTestId('rule-studio-page')).toHaveAttribute('data-mode', 'edit');
  const input = `e2e_back_${slug}_${RUN}`;
  const dialog = page.getByRole('dialog', { name: 'Add a standalone input' });
  await page.getByTestId('rule-studio-add-standalone').click();
  await dialog.getByPlaceholder('e.g. cd4_count').fill(input);
  await dialog.getByRole('button', { name: 'Add input' }).click();
  await expect(canvasNode(page, 'input').filter({ hasText: input })).toBeVisible();
  return { id: rule.id, input };
}

test.describe('AXI-3186 EC18 browser leave-guard', { tag: ['@SI-035', '@SI-030'] }, () => {
  test('EC18 4.7 — Back with unsaved actions asks; dismissing keeps the page and the draft', async ({ page }) => {
    const { id, input } = await openDirtyStudio(page, 'back-stay');
    const messages: string[] = [];
    page.on('dialog', async (d) => {
      messages.push(d.message());
      await d.dismiss();
    });
    await page.goBack();
    await expect.poll(() => messages).toEqual([expect.stringMatching(/unsaved changes/i)]);
    await expect(page).toHaveURL(new RegExp(`/rules/${id}$`));
    await expect(page.getByTestId('rule-studio-page')).toHaveAttribute('data-mode', 'edit');
    await expect(canvasNode(page, 'input').filter({ hasText: input })).toBeVisible();
  });

  test('EC18 4.8 — Back with unsaved actions, accepted, returns to the previous page in one press', async ({ page }) => {
    await openDirtyStudio(page, 'back-leave');
    const messages: string[] = [];
    page.on('dialog', async (d) => {
      messages.push(d.message());
      await d.accept();
    });
    await page.goBack();
    await expect(page).toHaveURL(/\/rules$/);
    await expect(page.getByTestId('rule-studio-page')).toHaveCount(0);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(/unsaved changes/i);
  });

  test('EC18 4.9 — reload with unsaved actions raises the native beforeunload prompt', async ({ page }) => {
    const { id } = await openDirtyStudio(page, 'reload');
    const types: string[] = [];
    page.on('dialog', async (d) => {
      types.push(d.type());
      await d.accept();
    });
    await page.reload();
    await expect.poll(() => types).toContain('beforeunload');
    await expect(page).toHaveURL(new RegExp(`/rules/${id}$`));
  });
});
