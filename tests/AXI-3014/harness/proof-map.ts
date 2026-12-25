import { expect, type Locator, type Page } from '@playwright/test';

/** The report beside its sources. */
export const reader = (page: Page) => page.getByTestId('proof-document');

/** The page draws the report only where it is looked at (NFR4): scrolls down from the top, as a reader does, until the mark is there. */
export async function lookedUp(page: Page, mark: Locator): Promise<Locator> {
  const report = reader(page);
  await expect(report.locator('[data-claim-id]').first()).toBeVisible();
  if (await mark.count() > 0) return mark.first();
  await report.evaluate((box) => { box.scrollTop = 0; });
  await expect(async () => {
    if (await mark.count() > 0) return;
    const atEnd = await report.evaluate((box) => {
      const end = box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
      box.scrollTop = end ? 0 : box.scrollTop + box.clientHeight / 2;
      return end;
    });
    expect(atEnd, 'the end of the report').toBe(false);
    expect(await mark.count(), 'the mark is drawn').toBeGreaterThan(0);
  }).toPass({ timeout: 60_000, intervals: [60] });
  return mark.first();
}
