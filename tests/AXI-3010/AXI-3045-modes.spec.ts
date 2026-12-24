import { expect, test, type APIRequestContext } from '@playwright/test';
import { inside, NO_STACK, openAs, PASSWORD, signIn } from '../AXI-3009/harness/agents-local';
import { API, endOpenRuns, projectOf, proposalsOf, runBody } from '../AXI-3006/harness/runs';
import { inProject, openDrawer, reaches, runState, send } from './harness/drawer';
import { makePerson, makeWorld, newestRun, platformAt, ROLE, type Newcomer, type World } from './harness/world';

const PLAN = 'Nothing has started. Read the plan, then start it.';

/** AXI-3045 (epic AXI-3010): modes, skills and the plan. Scenarios and how to run them: `tests/AXI-3010/SCENARIOS.md`. */
test.describe('Assistant drawer: modes, skill and plan', { tag: ['@SI-089'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  test('AXI-3045: the mode and the skill the user picks are those of the run', async ({ page }) => {
    await inProject(page, world);
    await expect(page.getByTestId('assistant-mode').locator('option')).toHaveText(['Ask', 'Show me', 'Do it']);
    await page.getByTestId('assistant-skill').click();
    const offered = await page.getByTestId('assistant-skill-choice').allInnerTexts();
    const served = await (await world.person.api.get(`${API}/agents/skills`)).json() as { data?: unknown[] } | unknown[];
    expect(offered.length).toBeGreaterThanOrEqual((Array.isArray(served) ? served : served.data!).length);
    await page.keyboard.press('Escape');

    await send(page, { text: 'With no skill' });
    await reaches(page, 'completed');
    // In Ask, “No skill” is the general skill of the assistant.
    expect(await newestRun(world.person)).toMatchObject({ mode: 'ask', skillId: 'ask-about-this-project', userMessage: 'With no skill' });

    await send(page, { text: 'With a skill', mode: 'show_me', skill: 'Assemble the report' });
    expect(await newestRun(world.person)).toMatchObject({ mode: 'show_me', skillId: 'assemble-report', userMessage: 'With a skill' });
    await expect(page.getByTestId('assistant-run-skill')).toHaveAttribute('href', /skills\/assemble-report\?version=/);
    await reaches(page, 'completed');
  });

  test('AXI-3045: in Do it nothing is done before the user has read the plan and started it', async ({ page }) => {
    const before = await projectOf(world.person);
    await inProject(page, world);
    await send(page, { text: 'Change the description to "Started by hand"', mode: 'do_it', skill: 'Update this project' });
    await reaches(page, 'awaiting_approval');
    await expect(runState(page)).toContainText(PLAN);
    const plan = page.getByTestId('assistant-plan');
    // The steps, their tools with what each may do, the values, and the cost.
    await expect(plan.getByTestId('assistant-plan-changes')).toContainText('You approve each change before it is made.');
    await expect(plan.getByTestId('assistant-plan-steps')).toContainText('makes a change, after you approve it');
    await expect(plan.getByTestId('assistant-plan-arguments')).toContainText('Started by hand');
    await expect(plan.getByTestId('assistant-plan-cost')).toHaveText(/^(About|At most) \D*[\d.]+/);

    // It waits, through a reload too, and has done nothing.
    await page.reload();
    await openDrawer(page);
    await expect(plan.getByTestId('assistant-plan-start')).toBeVisible();
    const run = await newestRun(world.person);
    expect(run).toMatchObject({ mode: 'do_it', state: 'awaiting_approval' });
    expect(await proposalsOf(world.person, run.id)).toEqual([]);
    expect(await projectOf(world.person)).toEqual(before);

    await plan.getByTestId('assistant-plan-start').click();
    await reaches(page, 'completed');
    await expect(plan).toHaveCount(0);
    expect(await proposalsOf(world.person, run.id)).toHaveLength(1);
  });

  test('AXI-3045: a plan that is cancelled never starts', async ({ page }) => {
    const before = await projectOf(world.person);
    await inProject(page, world);
    await send(page, { text: 'Change the description to "Never written"', mode: 'do_it', skill: 'Update this project' });
    await reaches(page, 'awaiting_approval');
    await page.getByTestId('assistant-run-cancel').click();
    await reaches(page, 'cancelled');
    await expect(page.getByTestId('assistant-plan-start')).toHaveCount(0);
    await expect(page.getByTestId('assistant-outcome')).toContainText('Nothing was changed.');
    const { id } = await newestRun(world.person);
    expect(await proposalsOf(world.person, id)).toEqual([]);
    expect(await projectOf(world.person)).toEqual(before);
  });

  test.describe('for an Investigator', () => {
    let platform: APIRequestContext;
    let investigator: Newcomer;

    test.beforeAll(async () => {
      if (!PASSWORD) return;
      platform = await platformAt(world.person.place);
      investigator = await makePerson(platform, world.person.place, 'Agent User', ROLE.Investigator);
    });
    test.afterAll(async () => {
      await platform?.delete(`${API}/users/${investigator.id}`);
      await platform?.dispose();
    });

    test('AXI-3045: the server lets an Investigator ask, and nothing else', async () => {
      const { place: { organizationId, workspaceId, projectId } } = world.person;
      const api = await signIn(investigator.who, inside(organizationId, workspaceId));
      const answers = [];
      for (const mode of ['do_it', 'show_me', 'ask']) {
        const answer = await api.post(`${API}/agent-runs`, { data: runBody(projectId, mode, 'none', 'What is here?') });
        answers.push([mode, answer.status(), ((await answer.json()) as { details?: { code: string } }).details?.code]);
      }
      expect(answers).toEqual([['do_it', 403, 'mode_not_allowed'], ['show_me', 403, 'mode_not_allowed'], ['ask', 201, undefined]]);
      await api.dispose();
    });

    test('AXI-3045: an Investigator with the right to use agents has the drawer, with Ask alone', async ({ page }) => {
      await openAs(page, investigator.who, '/');
      await expect(page.getByRole('link', { name: 'Study', exact: true })).toBeVisible();
      await openDrawer(page);
      await expect(page.getByTestId('assistant-mode').locator('option')).toHaveText(['Ask']);
    });
  });
});
