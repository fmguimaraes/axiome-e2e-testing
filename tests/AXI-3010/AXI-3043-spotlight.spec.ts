import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { endOpenRuns } from '../AXI-3006/harness/runs';
import { chip, drawer, inProject, reaches, send } from './harness/drawer';
import { askGuide, guideMe, guideStep, highlighted, note, SECOND, STUDY } from './harness/guide';
import { makeWorld, type World } from './harness/world';

const outline = (page: Page) => page.locator('nav, aside').getByRole('link', { name: STUDY, exact: true }).first()
  .evaluate((link) => [getComputedStyle(link).outlineStyle, getComputedStyle(link).boxShadow, getComputedStyle(link).outlineWidth].join(' '));

/** AXI-3043 (epic AXI-3010): the control of a step, highlighted. Scenarios and how to run them: `tests/AXI-3010/SCENARIOS.md`. */
test.describe('Assistant drawer: the spotlight', { tag: ['@SI-089', '@SI-030', '@SI-038'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  test('AXI-3043 AXI-3050: the control of the step is highlighted and brought into view, and stays in use', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 420 });
    await inProject(page, world);
    const link = page.locator('nav, aside').getByRole('link', { name: STUDY, exact: true }).first();
    const plain = await outline(page);
    await link.evaluate((element) => {
      let box: HTMLElement | null = element.parentElement;
      while (box && box.scrollHeight <= box.clientHeight + 1) box = box.parentElement;
      box!.scrollTop = box!.scrollHeight;
    });
    await expect(link, 'scrolled away in its menu').not.toBeInViewport();
    await askGuide(page);
    await expect(highlighted(page)).toHaveText(STUDY);
    await expect(highlighted(page)).toBeInViewport({ ratio: 1 });
    await expect(note(page)).toHaveText('Highlighted on the page: the “Study” link of the project, in the navigation menu.');
    expect(await outline(page), 'the highlight can be seen').not.toBe(plain);
    await highlighted(page).click();
    await expect(page).toHaveURL(/\/study/);
    await expect(highlighted(page), 'used, it is not highlighted any more').toHaveCount(0);
    await reaches(page, 'completed');
  });

  test('AXI-3043 AXI-3050: two steps in a row with the same control both highlight it', async ({ page }) => {
    await inProject(page, world);
    await send(page, { text: 'How do I set up the study?', mode: 'show_me', skill: 'Set up a study' });
    const step = page.getByTestId('assistant-guide-step');
    await expect(step.nth(0)).toHaveAttribute('data-standing', 'now');
    await expect(highlighted(page)).toHaveText(STUDY);
    await page.getByTestId('assistant-guide-confirm').click();
    await expect(step.nth(1)).toHaveAttribute('data-standing', 'now');
    await expect(note(page)).toHaveText('Highlighted on the page: the “Study” link of the project, in the navigation menu.');
    // It stays highlighted while the drawer says that it is. What must not happen has no event to wait for.
    await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 600); }));
    await expect(note(page)).toHaveAttribute('data-status', 'shown');
    await expect(highlighted(page)).toHaveText(STUDY);
  });

  test('AXI-3043: a control that is folded away or on another page is named in words', async ({ page }) => {
    await guideMe(page, world);
    await expect(note(page)).toHaveAttribute('data-status', 'shown');
    // A narrow window folds the menu away: nothing fails, and the words say where the link is.
    await page.setViewportSize({ width: 900, height: 720 });
    await expect(note(page)).toHaveText('On this page, but not visible right now: the “Study” link of the project, in the navigation menu.');
    await expect(highlighted(page)).toHaveCount(0);
    await page.getByRole('button', { name: /open (navigation )?menu/i }).click();
    await expect(note(page)).toHaveAttribute('data-status', 'shown');
    await expect(highlighted(page)).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 720 });

    await page.getByTestId('assistant-guide-confirm').click();
    await expect(guideStep(page, SECOND)).toHaveAttribute('data-standing', 'now');
    await expect(note(page)).toHaveText('You will find it here: the “Download” button of an export, in the review center.');
    await expect(highlighted(page)).toHaveCount(0);
    await reaches(page, 'completed');
  });

  test('AXI-3043: on a page that declares nothing about itself no control is highlighted, and the step says in words where it is', async ({ page }) => {
    await guideMe(page, world);
    await page.getByTestId('assistant-guide-confirm').click();
    await expect(guideStep(page, SECOND)).toHaveAttribute('data-standing', 'now');
    await expect(chip(page, 'project')).toBeVisible();
    // The list of proposals is such a page: the assistant is told its address and nothing more.
    await page.getByTestId('assistant-inbox').click();
    await expect(page.getByTestId('assistant-proposals-page')).toBeVisible();
    await expect(chip(page, 'page')).toBeVisible();
    for (const kind of ['project', 'entity', 'selection']) await expect(chip(page, kind)).toHaveCount(0);
    await expect(guideStep(page, SECOND)).toHaveAttribute('data-standing', 'now');
    await expect(note(page)).toHaveAttribute('data-status', 'elsewhere');
    await expect(note(page)).toHaveText('You will find it here: the “Download” button of an export, in the review center.');
    await expect(highlighted(page)).toHaveCount(0);
    await reaches(page, 'completed');
  });

  test('AXI-3043: the highlight stays from page to page and ends with Escape, before the drawer closes', async ({ page }) => {
    await guideMe(page, world);
    await expect(highlighted(page)).toHaveCount(1);
    await page.locator('nav, aside').getByRole('link', { name: 'Reports', exact: true }).first().click();
    await expect(page).toHaveURL(/\/reports/);
    await expect(highlighted(page)).toHaveText(STUDY);
    await page.keyboard.press('Escape');
    await expect(highlighted(page)).toHaveCount(0);
    await expect(drawer(page)).toBeVisible();
    await page.getByTestId('assistant-message').press('Escape');
    await expect(drawer(page)).toHaveCount(0);
  });
});
