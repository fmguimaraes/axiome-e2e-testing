import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { endOpenRuns, eventsOf, projectOf, proposalsOf } from '../AXI-3006/harness/runs';
import { inProject, proposeDescription, reaches, send } from './harness/drawer';
import { FIRST, guideMe, guideStep, highlighted, SECOND } from './harness/guide';
import { makeWorld, newestRun, type World } from './harness/world';

/** AXI-3050 (epic AXI-3010): Show me. Scenarios and how to run them: `tests/AXI-3010/SCENARIOS.md`. */
test.describe('Assistant drawer: Show me', { tag: ['@SI-089', '@SI-037'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  test('AXI-3050: a request for a change changes and proposes nothing in Show me, and is proposed in Do it', async ({ page }) => {
    const words = 'Words that only Do it may propose';
    const before = await projectOf(world.person);
    await inProject(page, world);
    await send(page, { text: `Change the description to "${words}"`, mode: 'show_me', skill: 'Update this project' });
    await reaches(page, 'completed');
    const shown = await newestRun(world.person);
    expect(shown.mode).toBe('show_me');
    expect(await proposalsOf(world.person, shown.id)).toEqual([]);
    expect(await projectOf(world.person)).toEqual(before);
    await expect(page.getByTestId('proposal-card')).toHaveCount(0);
    await expect(page.getByTestId('assistant-plan-start')).toHaveCount(0);
    expect(JSON.stringify(await eventsOf(world.person, shown.id))).not.toContain('projects.update');

    await proposeDescription(page, words);
    const done = await newestRun(world.person);
    expect(done.mode).toBe('do_it');
    expect(await proposalsOf(world.person, done.id)).toHaveLength(1);
    expect(JSON.stringify(await eventsOf(world.person, done.id))).toContain('projects.update');
  });

  test('AXI-3050: a step is ticked only once its user has done it', async ({ page }) => {
    await guideMe(page, world);
    await reaches(page, 'completed');
    // The run of the assistant has ended, and still no step is ticked.
    await expect(guideStep(page, FIRST)).toHaveAttribute('data-standing', 'now');
    await expect(guideStep(page, SECOND)).toHaveAttribute('data-standing', 'ahead');
    await expect(page.getByTestId('assistant-guide-hint')).toHaveText('Open the study page and check which results are signed.');
    await highlighted(page).click();
    await expect(page).toHaveURL(/\/study/);
    await expect(page.getByTestId('assistant-guide-where')).toHaveText('You used the control. Finish the step, then say that you have done it.');
    await expect(guideStep(page, FIRST)).toHaveAttribute('data-standing', 'now');

    await page.getByTestId('assistant-guide-confirm').click();
    await expect(guideStep(page, FIRST)).toHaveAttribute('data-standing', 'done');
    await expect(guideStep(page, SECOND)).toHaveAttribute('data-standing', 'now');
    await expect(page.getByTestId('assistant-guide-finished')).toHaveCount(0);
    await page.getByTestId('assistant-guide-confirm').click();
    await expect(page.getByTestId('assistant-guide-finished')).toHaveText('You have done every step.');
    await expect(highlighted(page)).toHaveCount(0);
  });

  test('AXI-3050: a request without a skill says that there is nothing to follow', async ({ page }) => {
    await inProject(page, world);
    await send(page, { text: 'Where are the datasets?', mode: 'show_me' });
    await expect(page.getByTestId('assistant-guide-none')).toContainText('There are no steps to show on the page for this request.');
    await expect(highlighted(page)).toHaveCount(0);
    await reaches(page, 'completed');
  });
});
