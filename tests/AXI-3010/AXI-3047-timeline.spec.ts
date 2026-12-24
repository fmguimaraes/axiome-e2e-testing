import { expect, test, type Page } from '@playwright/test';
import { HOME, newWord, NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, approve, endOpenRuns, proposalsOf, runOf, withSettings } from '../AXI-3006/harness/runs';
import { WORKSPACE_APPROVER, withoutRight } from '../AXI-3008/harness/proposals';
import { drawer, inProject, openDrawer, openProposal, reaches, runState, send, steps, stepTexts } from './harness/drawer';
import { highlighted } from './harness/guide';
import { AGENTS_ROLE, makePerson, makeProject, makeWorld, newestRun, platformAt, removeProject, type World } from './harness/world';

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

const checkpoint = (page: Page) => page.getByTestId('assistant-question-approve');

/** Up to the first change it proposes, on which it waits. */
async function proposeProtocol(page: Page): Promise<void> {
  await send(page, { text: 'Set up the study for "Does the score at week 12 differ between the two arms?"', mode: 'do_it', skill: 'Set up a study' });
  await page.getByTestId('assistant-question-option').first().click({ timeout: 60_000 });
  await page.getByTestId('assistant-question-send').click();
  await checkpoint(page).click({ timeout: 60_000 });
  await page.getByTestId('assistant-plan-start').click({ timeout: 60_000 });
  // It holds by itself, says why, and goes on by itself once the change is decided.
  await reaches(page, 'paused');
  await expect(runState(page)).toContainText('What it proposed waits for a decision. It goes on by itself once everything is decided.');
}

/** Up to its first change, approved, and on to the checkpoint that follows it. */
async function setUpStudy(page: Page): Promise<void> {
  await proposeProtocol(page);
  const card = await openProposal(page);
  await card.getByTestId('proposal-approve').click();
  await expect(checkpoint(page)).toBeVisible({ timeout: 60_000 });
}

/** The change this run waits for, approved by somebody else. */
async function approveNext(person: Person, runId: string): Promise<void> {
  const open = async () => (await proposalsOf(person, runId)).filter(({ status }) => status === 'proposed');
  await expect.poll(async () => (await open()).length, { timeout: 60_000 }).toBe(1);
  const answer = await approve(person, (await open())[0].id);
  expect(answer.ok(), await answer.text()).toBe(true);
}

/** AXI-3047 (epic AXI-3010): the timeline and the run's controls. Scenarios and how to run them: `tests/AXI-3010/SCENARIOS.md`. */
test.describe('Assistant drawer: timeline and run control', { tag: ['@SI-089'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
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

  test('AXI-3047: a run stopped by the monthly limit says why, and goes on once the limit is raised', async ({ page }) => {
    await inProject(page, world);
    await send(page, { text: ASK });
    await expect(steps(page)).not.toHaveCount(0);
    await withSettings({ monthlyTokenCap: 1 }, async () => {
      await reaches(page, 'paused', 30_000);
      await expect(runState(page)).toContainText('The monthly limit of your organization for the assistant is reached. You can resume once an administrator raises it');
      await page.getByTestId('assistant-run-resume').click();
      await expect(page.getByTestId('assistant-run').getByTestId('assistant-refusal')).toHaveText('The spending limit set for the assistant is reached. An administrator can raise it.');
      await expect(runState(page)).toHaveAttribute('data-state', 'paused');
    });
    await page.getByTestId('assistant-run-resume').click();
    await reaches(page, 'completed');
  });

  test('AXI-3047: a run that used all that one request may use says so, and can only be cancelled', async ({ page }) => {
    await inProject(page, world);
    await withSettings({ runTokenCap: 1 }, async () => {
      await send(page, { text: ASK });
      await reaches(page, 'paused');
    });
    await expect(runState(page)).toContainText('It has read and written as much as one request may, so it cannot go on. What was done is kept.');
    // The limit is raised again for others: what one request may use never grows.
    await expect(page.getByTestId('assistant-run-cancel')).toBeVisible();
    await expect(page.getByTestId('assistant-run-resume')).toHaveCount(0);
    await page.getByTestId('assistant-run-cancel').click();
    await reaches(page, 'cancelled');
  });

  test('AXI-3047: a run that loses a right half-way ends, and lists what was made and what was not', async ({ page }) => {
    const { place } = world.person;
    const platform = await platformAt(place);
    const { who, id } = await makePerson(platform, place, AGENTS_ROLE, WORKSPACE_APPROVER);
    const project = await makeProject(world.person, `Drawer ${newWord()}`, [world.dataset.id]);
    const theirs = await Person.at(who, { ...HOME, project: project.name });
    try {
      await inProject(page, { ...world, who, project });
      await proposeProtocol(page);
      const { id: runId } = await newestRun(theirs);
      await approveNext(world.person, runId);
      // With the right, it reads on and proposes the next change.
      await checkpoint(page).click({ timeout: 60_000 });
      await expect(page.getByTestId('proposal-card')).toHaveCount(2, { timeout: 60_000 });
      await reaches(page, 'paused');
      await withoutRight('sap:read', async () => {
        await approveNext(world.person, runId);
        await reaches(page, 'failed');
      });
      await expect(runState(page)).toContainText('You no longer have access to something it was using.');
      expect((await runOf(theirs, runId)).stateReason).toMatch(/^permission_refused/);
      await expect(page.getByTestId('assistant-outcome-made').locator('dd')).toHaveCount(2);
      await expect(page.getByTestId('assistant-outcome-notMade')).toContainText(/question/i);
      expect((await proposalsOf(world.person, runId)).map(({ status }) => status)).toEqual(['applied', 'applied']);
    } finally {
      await endOpenRuns(theirs);
      await removeProject(world.person, project.id);
      await platform.delete(`${API}/users/${id}`);
      for (const api of [theirs.api, platform]) await api.dispose();
    }
  });

  test('AXI-3047 AXI-3043: a change of Do it highlights its control when it is proposed, and again when it is made', async ({ page }) => {
    const project = await makeProject(world.person, `Drawer ${newWord()}`, [world.dataset.id]);
    const study = page.locator('[data-assistant-spotlight][data-tour="project-nav.study-link"]');
    try {
      await inProject(page, { ...world, project });
      await proposeProtocol(page);
      await expect(study, 'when it is proposed').toBeVisible();
      await page.getByTestId('assistant-spotlight-clear').click();
      await expect(highlighted(page)).toHaveCount(0);
      const card = await openProposal(page);
      await expect(highlighted(page), 'nothing shows it again before it is made').toHaveCount(0);
      await card.getByTestId('proposal-approve').click();
      await expect(page.getByTestId('proposal-state')).toHaveAttribute('data-state', 'applied', { timeout: 30_000 });
      await expect(study, 'when it is made').toBeVisible();
      await page.getByTestId('assistant-run-cancel').click();
      await reaches(page, 'cancelled');
    } finally {
      await endOpenRuns(world.person);
      await removeProject(world.person, project.id);
    }
  });
});
