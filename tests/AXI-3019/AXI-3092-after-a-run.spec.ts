import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { API, read } from '../AXI-3006/harness/runs';
import { reaches, send } from '../AXI-3010/harness/drawer';
import { AtTheDrawer, agreeOnScreen, NO_EVENTS, serveWithEvents, trackedOn, WITH_EVENTS } from './harness/drawer';
import { approveMethod } from './harness/people';
import { answerOf, playUntil } from './harness/play';
import { METHODS, SCORE } from './harness/planned';
import { OPERATOR, skillOf } from './harness/skills';
import { armRows, newLetters, TWO_DICTIONARIES } from './harness/study';

/** AXI-3092 (epic AXI-3019). Scenarios and how to run them: `tests/AXI-3019/SCENARIOS.md`. */
const QUESTION = 'Does the score differ between the three arms?';
const card = (page: Page, name: string) => page.getByTestId(`assistant-${name}`);

test.describe('What the operator leaves at the end', { tag: ['@SI-089', '@SI-030'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 175_000 });
  let mine: AtTheDrawer | null = null;
  const begin = async (...args: Parameters<typeof AtTheDrawer.begin>) => (mine = await AtTheDrawer.begin(...args));
  test.afterEach(async () => {
    await mine?.end();
    mine = null;
  });

  test('AXI-3092: at the end of a run the person opens its result, which is highlighted on its page', async ({ page }) => {
    const { person, study, open, runId } = await begin();
    for (const method of METHODS) await approveMethod(method);
    await study.plan([SCORE]);
    await playUntil(person, (await study.ask('run-planned-analyses', 'Run the planned analyses')).id);
    await open(page);
    await send(page, { text: 'Prepare the review', mode: 'do_it', skill: 'Prepare the review' });
    expect(await agreeOnScreen(page)).toEqual(['checkpoint']);
    const { sources } = await answerOf(person, await runId());
    const result = sources.find(({ type }) => type === 'result')!;
    const link = card(page, 'sources').getByRole('link').and(page.locator(`[href*="${result.id}"]`));
    await link.first().click();
    await expect(page).toHaveURL(new RegExp(result.id));
    await expect(page.locator('[data-assistant-spotlight][data-tour="result.page-header"]')).toBeVisible({ timeout: 20_000 });
  });

  test('AXI-3092: each step of using the operator is counted once, by role, skill and mode, and with nothing the person wrote', async ({ page }) => {
    test.skip(!WITH_EVENTS, NO_EVENTS);
    const { person, open } = await begin();
    await serveWithEvents(page);
    const tracked = trackedOn(page);
    await open(page);
    const secret = newLetters(14);
    await send(page, { text: `${QUESTION} ${secret}`, mode: 'do_it', skill: 'Match my question' });
    const cards = await agreeOnScreen(page);
    await reaches(page, 'completed');
    const count = (name: string) => tracked.filter(({ event }) => event === name).length;
    await expect.poll(() => count('operator_question_matched'), { timeout: 20_000 }).toBe(1);
    expect([count('operator_skill_started'), count('operator_run_completed'), count('operator_question_unmatched')]).toEqual([1, 1, 0]);
    expect([count('operator_option_chosen'), count('operator_checkpoint_approved')]).toEqual(['options', 'checkpoint'].map((kind) => cards.filter((each) => each === kind).length));
    await send(page, { text: `Prepare the review ${secret}`, mode: 'do_it', skill: 'Prepare the review' });
    await expect(card(page, 'checkpoint')).toBeVisible({ timeout: 60_000 });
    await card(page, 'question-decline').click();
    await expect.poll(() => count('operator_run_stopped'), { timeout: 30_000 }).toBe(1);
    expect(tracked.find(({ event }) => event === 'operator_run_stopped')!.props).toMatchObject({ skill_id: 'prepare-review', reason: 'cancelled' });
    await send(page, { text: `Show me ${secret}`, mode: 'show_me', skill: 'Prepare the review' });
    const { steps } = await skillOf(person, 'prepare-review');
    for (const _ of steps) await card(page, 'guide-confirm').click();
    await expect.poll(() => count('operator_show_me_step_completed'), { timeout: 20_000 }).toBe(steps.length);
    const { id: userId } = await read<{ id: string }>(person.api.get(`${API}/auth/me`));
    for (const { actor_role: role, props } of tracked) {
      expect(role).toBeTruthy();
      expect(Object.keys(props).filter((key) => key !== 'reason').sort()).toEqual(['mode', 'project_id', 'run_id', 'skill_id']);
      expect(OPERATOR).toContain(props.skill_id);
    }
    for (const word of [secret, QUESTION, userId]) expect(JSON.stringify(tracked.map(({ props }) => props))).not.toContain(word);
  });

  test('AXI-3092: approving a mapping and opening what a run made are counted once each', async ({ page }) => {
    test.skip(!WITH_EVENTS, NO_EVENTS);
    const { open } = await begin(TWO_DICTIONARIES, armRows().map((row, at) => [...row, at === 0 ? 'biomarker' : 'IL6']));
    await serveWithEvents(page);
    const tracked = trackedOn(page);
    const of = (name: string) => tracked.filter(({ event }) => event === name).map(({ props }) => props);
    await open(page);
    await send(page, { text: 'Map the columns of my dataset', mode: 'do_it', skill: 'Map my data' });
    expect(await agreeOnScreen(page)).toEqual(['options', 'checkpoint', 'plan']);
    expect(of('operator_mapping_approved')).toEqual([]);
    await page.getByTestId('proposal-toggle').click();
    await page.getByTestId('proposal-approve').click();
    await expect.poll(() => of('operator_mapping_approved'), { timeout: 30_000 }).toMatchObject([{ skill_id: 'map-data', mode: 'do_it', edited: false }]);
    await reaches(page, 'completed');
    for (const _ of ['opened', 'opened again']) await card(page, 'made').getByRole('link').first().click();
    await expect.poll(() => of('operator_result_opened'), { timeout: 30_000 }).toMatchObject([{ skill_id: 'map-data', mode: 'do_it' }]);
    expect(JSON.stringify(tracked.map(({ props }) => props))).not.toMatch(/biomarker|marker|Arms/);
  });
});
