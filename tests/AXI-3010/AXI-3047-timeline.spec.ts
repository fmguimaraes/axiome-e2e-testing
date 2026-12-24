import { expect, test, type Page } from '@playwright/test';
import { newWord, NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { endOpenRuns, withSettings } from '../AXI-3006/harness/runs';
import { drawer, inProject, openDrawer, openProposal, reaches, runState, send, steps, stepTexts } from './harness/drawer';
import { makeProject, makeWorld, newestRun, removeProject, type World } from './harness/world';

const STEP = 'assistant-step';
const ASK = 'Which datasets does this project hold?';
const statuses = (page: Page) => steps(page).evaluateAll((items) => items.map((item) => item.getAttribute('data-status')));

/** Notes every status each step shows from now on, in the order in which the user sees them. */
const watchStatuses = (page: Page) => page.evaluate((id) => {
  const seen: string[] = [];
  Object.assign(window, { seenStatuses: seen });
  const look = () => document.querySelectorAll(`[data-testid="${id}"]`).forEach((step, place) => {
    const said = `${place} ${step.getAttribute('data-status')}`;
    if (!seen.includes(said)) seen.push(said);
  });
  new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
}, STEP);

/** Notes every control that is highlighted from now on. */
const watchHighlights = (page: Page) => page.evaluate(() => {
  const lit: string[] = [];
  Object.assign(window, { lit });
  const look = () => document.querySelectorAll('[data-assistant-spotlight]').forEach((control) => lit.push(control.textContent ?? ''));
  new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
});

/** Up to its first change, approved, and on to the checkpoint that follows it. */
async function setUpStudy(page: Page): Promise<void> {
  await send(page, { text: 'Set up the study for "Does the score at week 12 differ between the two arms?"', mode: 'do_it', skill: 'Set up a study' });
  await page.getByTestId('assistant-question-option').first().click({ timeout: 60_000 });
  await page.getByTestId('assistant-question-send').click();
  await page.getByTestId('assistant-question-approve').click({ timeout: 60_000 });
  await page.getByTestId('assistant-plan-start').click({ timeout: 60_000 });
  // It holds by itself, says why, and goes on by itself once the change is decided.
  await reaches(page, 'paused');
  await expect(runState(page)).toContainText('What it proposed waits for a decision. It goes on by itself once everything is decided.');
  const card = await openProposal(page);
  await card.getByTestId('proposal-approve').click();
  await expect(page.getByTestId('assistant-question-approve')).toBeVisible({ timeout: 60_000 });
}

/** AXI-3047 (epic AXI-3010): the timeline and the run's controls. Scenarios and how to run them: `tests/AXI-3010/SCENARIOS.md`. */
test.describe('Assistant drawer: timeline and run control', { tag: ['@SI-089'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterAll(() => world?.close());

  test('AXI-3047: the steps appear while the assistant works, each with its state in words', async ({ page }) => {
    await inProject(page, world);
    await watchStatuses(page);
    await send(page, { text: ASK });
    await expect(page.getByTestId('assistant-thinking')).toBeVisible();
    await expect(steps(page)).not.toHaveCount(0);
    await expect(runState(page), 'the first step is there before the end').not.toHaveAttribute('data-state', 'completed');
    await reaches(page, 'completed');
    const seen = await page.evaluate(() => (window as unknown as { seenStatuses: string[] }).seenStatuses);
    expect(seen).toContain('0 done');
    expect((await statuses(page)).every((status) => status === 'done')).toBe(true);
    for (const text of await stepTexts(page)) expect(text).toMatch(/\bDone$/);
    await expect(drawer(page)).not.toContainText(/confiden|probab|certainty|score of|\d ?% sure/i);
  });

  test('AXI-3047: a run is paused, resumed and cancelled from the drawer', async ({ page }) => {
    await inProject(page, world);
    await send(page, { text: ASK });
    await page.getByTestId('assistant-run-pause').click();
    await reaches(page, 'paused');
    await expect(runState(page)).toContainText('Nothing more is done until you resume it.');
    expect((await newestRun(world.person)).state).toBe('paused');
    const held = await stepTexts(page);
    await page.reload();
    await openDrawer(page);
    await reaches(page, 'paused');
    expect(await stepTexts(page)).toEqual(held);

    await page.getByTestId('assistant-run-resume').click();
    await reaches(page, 'completed');
    expect(await steps(page).count()).toBeGreaterThan(held.length);

    await send(page, { text: 'And once more' });
    await page.getByTestId('assistant-run-cancel').click();
    await reaches(page, 'cancelled');
    await expect(page.getByTestId('assistant-outcome')).toContainText('Nothing was changed.');
    expect((await newestRun(world.person)).state).toBe('cancelled');
  });

  test('AXI-3047: a cancelled run says what was changed and what was not', async ({ page }) => {
    await inProject(page, world);
    await setUpStudy(page);
    await expect(page.getByTestId('proposal-state')).toHaveAttribute('data-state', 'applied');
    await page.getByTestId('assistant-run-cancel').click();
    await reaches(page, 'cancelled');
    await expect(page.getByTestId('assistant-outcome-made').locator('dd')).toHaveCount(1);
    await expect(page.getByTestId('assistant-outcome-notMade').locator('dd')).not.toHaveCount(0);
    await expect(page.locator(`[data-testid="${STEP}"][data-status="not_started"]`).first()).toContainText('Not begun');
  });

  test('AXI-3047: the run goes on through a change of page and is the same in two tabs', async ({ page, context }) => {
    await inProject(page, world);
    await send(page, { text: ASK });
    await page.locator('nav, aside').getByRole('link', { name: 'Reports', exact: true }).first().click();
    await expect(page).toHaveURL(/\/reports/);
    await expect(page.getByTestId('assistant-run')).toContainText(ASK);
    const second = await context.newPage();
    await second.goto(page.url());
    await openDrawer(second);
    await expect(second.getByTestId('assistant-run')).toContainText(ASK);
    // Both follow it to its end by themselves.
    await reaches(page, 'completed');
    await reaches(second, 'completed');
    expect((await stepTexts(page)).length).toBeGreaterThan(1);
    expect(await stepTexts(second)).toEqual(await stepTexts(page));
  });

  test('AXI-3047: when the live stream drops, no step is missed and none is shown twice', async ({ page, context }) => {
    let opened = 0;
    let cut = 0;
    await page.routeWebSocket(/socket\.io/, (socket) => {
      const server = socket.connectToServer();
      opened += 1;
      // Two lines go dead, each with the first news of the run that it carries.
      server.onMessage((message) => {
        const isNews = String(message).includes('agent-run:events');
        if (!isNews || cut === 2) return socket.send(message);
        cut += 1;
        return void socket.close({ code: 1012 });
      });
    });
    await inProject(page, world);
    await send(page, { text: ASK });
    await reaches(page, 'completed');
    expect(cut, 'the line was cut in the middle of the run').toBe(2);
    expect(opened, 'and opened again').toBeGreaterThan(2);
    const shown = await stepTexts(page);
    expect(new Set(shown).size).toBe(shown.length);
    // What a tab reads that was not there: the whole run, from the server.
    const other = await context.newPage();
    await other.goto(page.url());
    await openDrawer(other);
    await other.getByTestId('assistant-history-toggle').click();
    await other.getByTestId('assistant-history-run').first().click();
    await reaches(other, 'completed');
    await expect.poll(() => stepTexts(other)).toEqual(shown);
  });

  test('AXI-3047: a run that is stopped because agents are turned off says why', async ({ page }) => {
    await inProject(page, world);
    await send(page, { text: ASK });
    await expect(steps(page)).not.toHaveCount(0);
    await withSettings({ enabled: false }, async () => {
      await reaches(page, 'cancelled', 30_000);
      await expect(runState(page)).toContainText('The assistant was turned off for your organization while this was running.');
    });
  });

  test('AXI-3047 AXI-3043: a step of Do it that is tied to a control highlights it', async ({ page }) => {
    const project = await makeProject(world.person, `Drawer ${newWord()}`, [world.dataset.id]);
    try {
      await inProject(page, { ...world, project });
      await watchHighlights(page);
      await setUpStudy(page);
      const lit = await page.evaluate(() => (window as unknown as { lit: string[] }).lit);
      await page.getByTestId('assistant-run-cancel').click();
      await reaches(page, 'cancelled');
      expect(lit, 'the controls that were highlighted while the skill set the study up').not.toEqual([]);
    } finally {
      await endOpenRuns(world.person);
      await removeProject(world.person, project.id);
    }
  });
});
