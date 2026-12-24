import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, openAs, PASSWORD } from '../AXI-3009/harness/agents-local';
import { endOpenRuns, reach, withSettings } from '../AXI-3006/harness/runs';
import { addressOf, drawer, enter, inProject, openDrawer, openProposal, proposeDescription, WIDTH } from './harness/drawer';
import { appearanceOf, notSentenceCase } from './harness/appearance';
import { lowContrast } from './harness/contrast';
import { makeWorld, newestRun, type World } from './harness/world';

/** AXI-3039 (epic AXI-3010): the drawer's shell. Scenarios and how to run them: `tests/AXI-3010/SCENARIOS.md`. */
test.describe('Assistant drawer: the shell', { tag: ['@SI-089', '@SI-030'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  /** The right edge of the header, the menu, the page and the footer, and of anything fixed to the window. */
  const rightEdges = (page: Page) => page.evaluate(() => {
    const parts = Array.from(document.querySelectorAll('body *')).filter((element) => {
      const { width, height } = element.getBoundingClientRect();
      return !element.closest('[data-testid="assistant-drawer"]') && width > 0 && height > 0 && (element.matches('header, nav, main, footer') || getComputedStyle(element).position === 'fixed');
    });
    return [document.body, ...parts].map((element) => Math.round(element.getBoundingClientRect().right));
  });

  test('AXI-3039: the drawer opens on every page from the shortcut, and moves header, menu, page and footer aside', async ({ page }) => {
    await enter(page, world);
    const { width } = page.viewportSize()!;
    for (const path of ['/overview', '/projects', '/rules', '/help', '/uploads', '/assistant/proposals', addressOf(world), addressOf(world, '/reports')]) {
      await page.goto(path);
      await expect(page.getByTestId('assistant-toggle')).toBeVisible();
      await expect(drawer(page)).toHaveCount(0);
      expect(Math.max(...await rightEdges(page)), `${path}: the application fills the window`).toBe(width);
      await page.keyboard.press('Control+j');
      await expect(drawer(page), path).toBeVisible();
      const box = (await drawer(page).boundingBox())!;
      expect([Math.round(box.x), Math.round(box.width)], path).toEqual([width - WIDTH, WIDTH]);
      expect(Math.max(...await rightEdges(page)), `${path}: nothing is under the drawer`).toBeLessThanOrEqual(width - WIDTH);
      await page.keyboard.press('Control+j');
      await expect(drawer(page), path).toHaveCount(0);
      expect(Math.max(...await rightEdges(page)), `${path}: the application has its width back`).toBe(width);
    }
  });

  test('AXI-3039: the page beside the open drawer stays in use, at 1280 pixels too', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openAs(page, world.who, '/projects');
    await openDrawer(page);
    await page.getByPlaceholder('Search projects').fill('Symptom study');
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody tr')).toContainText('Symptom study at week 12');
    // Each button of the page's header can be reached, and none is covered by the drawer.
    const covered = await page.evaluate(() => {
      const seen = Array.from(document.querySelectorAll('#root button, #root a')).filter((each) => {
        const { top, bottom, width } = each.getBoundingClientRect();
        return width > 0 && top >= 0 && bottom <= 160;
      });
      return seen.filter((each) => each.getBoundingClientRect().right > document.body.clientWidth + 1).map((each) => each.textContent);
    });
    expect(covered).toEqual([]);
    await page.getByText('Symptom study at week 12').click();
    await expect(page).toHaveURL(/symptom-study-at-week-12/);
    await expect(drawer(page), 'the drawer stays open from page to page').toBeVisible();
  });

  test('AXI-3039: it opens in under 300 ms', async ({ page }) => {
    await openAs(page, world.who, '/projects');
    await expect(page.getByTestId('assistant-toggle')).toBeVisible();
    const took = await page.evaluate(async () => {
      const button = document.querySelector<HTMLElement>('[data-testid="assistant-toggle"]')!;
      const shown = () => document.querySelector('[data-testid="assistant-message"]') !== null;
      const flip = async (wanted: boolean) => {
        const from = performance.now();
        button.click();
        while (shown() !== wanted) await new Promise(requestAnimationFrame);
        return performance.now() - from;
      };
      const times: number[] = [];
      for (let each = 0; each < 6; each += 1) {
        times.push(await flip(true));
        await flip(false);
      }
      return times;
    });
    test.info().annotations.push({ type: 'opening, ms', description: took.map(Math.round).join(', ') });
    // The first one also loads the drawer's own code.
    expect(Math.max(...took)).toBeLessThan(300);
  });

  test('AXI-3039: the keyboard alone opens it, stays in it, asks, and leaves it where it began', async ({ page }) => {
    await enter(page, world);
    await page.goto(addressOf(world));
    const toggle = page.getByTestId('assistant-toggle');
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('assistant-message')).toBeFocused();
    // The skills are read after the drawer opened; their button is there once they are.
    await expect(page.getByTestId('assistant-skill')).toBeVisible();
    const places = new Set<string>();
    for (let each = 0; each < 40; each += 1) {
      await page.keyboard.press('Tab');
      const at = await page.evaluate(() => {
        const { activeElement: active } = document;
        return active?.closest('[data-testid="assistant-drawer"]') ? active.getAttribute('data-testid') ?? active.getAttribute('aria-label') ?? active.tagName : 'outside';
      });
      places.add(at);
    }
    expect([...places]).not.toContain('outside');
    expect([...places]).toEqual(expect.arrayContaining(['assistant-close', 'assistant-history-toggle', 'assistant-mode', 'assistant-skill', 'assistant-message']));
    await page.keyboard.press('Escape');
    await expect(drawer(page)).toHaveCount(0);
    await expect(toggle).toBeFocused();

    await page.keyboard.press('Control+j');
    await page.keyboard.type('Which datasets does this project hold?');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('assistant-send')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('assistant-run')).toBeVisible();
    await reach(world.person, (await newestRun(world.person)).id);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`AXI-3039: its text has the contrast of WCAG 2.1 AA, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await inProject(page, world);
      await page.getByTestId('assistant-skill').click();
      await expect(page.getByTestId('assistant-skills')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.dataset.theme ?? 'light')).toBe(scheme);
      const { checked, low } = await lowContrast(drawer(page));
      expect(checked).toBeGreaterThan(15);
      expect(low).toEqual([]);
    });
  }

  test('AXI-3039: nothing in it casts a shadow, only the marks of the assistant have the accent colour, and labels are in sentence case', async ({ page }) => {
    await inProject(page, world);
    await page.getByTestId('assistant-skill').click();
    await expect(page.getByTestId('assistant-skill-choice').first()).toBeVisible();
    const looks = async () => {
      const { checked, shadows, accents, labels } = await appearanceOf(drawer(page));
      expect(checked, 'what was looked at').toBeGreaterThan(40);
      expect(shadows).toEqual([]);
      expect(accents, 'the mark in the header is one of them').toContain('sparkles');
      expect(accents.filter((name) => !['sparkles', 'crosshair'].includes(name))).toEqual([]);
      expect(labels).toEqual(expect.arrayContaining(['Assistant', 'Send']));
      expect(notSentenceCase(labels, ['Axiome', 'English', world.project.name, world.dataset.name])).toEqual([]);
    };
    await looks();
    // With a proposal open, the drawer holds everything it can: steps, a change and its buttons.
    await page.getByTestId('assistant-skill').click();
    await expect(page.getByTestId('assistant-skill-choice')).toHaveCount(0);
    await proposeDescription(page, 'words of the test');
    await openProposal(page);
    await looks();
  });

  test('AXI-3039: without the right to use agents there is no button, and the shortcut does nothing', async ({ page, browser }) => {
    await openAs(page, 'member', '/rules');
    await expect(page.getByRole('heading', { name: 'Rules', exact: true })).toBeVisible();
    await expect(page.getByTestId('assistant-toggle')).toHaveCount(0);
    await page.keyboard.press('Control+j');
    // The same page, the same keys, for a person who has the right.
    const allowed = await (await browser.newContext()).newPage();
    await openAs(allowed, world.who, '/rules');
    await expect(allowed.getByTestId('assistant-toggle')).toBeVisible();
    await allowed.keyboard.press('Control+j');
    await expect(drawer(allowed)).toBeVisible();
    await expect(drawer(page)).toHaveCount(0);
    await allowed.context().close();
  });

  test('AXI-3039: when an administrator turns agents off, the open drawer closes and says why', async ({ page }) => {
    await inProject(page, world);
    await withSettings({ enabled: false }, async () => {
      // The window gets the focus: one of the moments at which the drawer asks.
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(drawer(page)).toHaveCount(0);
      await expect(page.getByText('The assistant is turned off for your organization.')).toBeVisible();
    });
    await openDrawer(page);
    await expect(drawer(page)).toBeVisible();
  });
});
