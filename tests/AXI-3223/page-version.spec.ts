import { expect, test } from '@playwright/test';
import { NO_STACK, openAs, PASSWORD } from '../AXI-3009/harness/agents-local';

/** AXI-3267 (Validation-Pack FR19): the pages say which commit they were built from, and never guess it. */
const COMMIT = process.env.FRONT_COMMIT?.trim() ?? '';
/** The version the build was told, or "unknown". */
const VERSION = process.env.FRONT_VERSION?.trim() || 'unknown';
/** The button of the account menu shows the initials of the scientist of the stack, Sofia Scientist. */
const INITIALS = /^SS/;
const NO_COMMIT = 'set FRONT_COMMIT to the full commit the pages were built from, or to "unknown" when the build was not told';

test.describe('The version of the pages', () => {
  test.skip(!COMMIT, NO_COMMIT);

  test('AC11 FR19 — the first page names the version and the commit, before anyone signs in', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('meta[name="axiome-commit"]')).toHaveAttribute('content', COMMIT);
    await expect(page.locator('meta[name="axiome-version"]')).toHaveAttribute('content', VERSION);
  });

  test('AC11 FR19 — About Axiome shows the same commit', async ({ page }) => {
    test.skip(!PASSWORD, NO_STACK);
    await openAs(page, 'scientist', '/');
    await page.getByRole('button', { name: INITIALS }).click();
    await page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: 'About' }).click();
    const shown = COMMIT === 'unknown' ? 'commit unknown' : `#${COMMIT.slice(0, 7)}`;
    await expect(page.getByText(shown, { exact: true }).first()).toBeVisible();
    await expect(page.getByTitle(COMMIT, { exact: true }).first(), 'the whole commit').toBeVisible();
    await expect(page.getByText(VERSION, { exact: true }).first()).toBeVisible();
  });
});
