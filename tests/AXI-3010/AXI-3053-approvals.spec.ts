import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, newWord, PASSWORD } from '../AXI-3009/harness/agents-local';
import { API, endOpenRuns, MAY_STOP, projectOf, proposalsOf } from '../AXI-3006/harness/runs';
import { copyThatExpires, NO_RECORDS } from '../AXI-3008/harness/records';
import { inProject, openDrawer, openProposal, proposeDescription } from './harness/drawer';
import { makeWorld, newestRun, type World } from './harness/world';

const stateOf = (page: Page) => page.getByTestId('proposal-card').getByTestId('proposal-state');

/** AXI-3053 (epic AXI-3010): decisions in the drawer. Scenarios and how to run them: `tests/AXI-3010/SCENARIOS.md`. */
test.describe('Assistant drawer: approvals in line', { tag: ['@SI-089'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  const statusNow = async () => (await proposalsOf(world.person, (await newestRun(world.person)).id))[0].status;
  const described = async () => (await projectOf(world.person)).description;

  test('AXI-3053: a change is approved in the drawer, and only then made', async ({ page }) => {
    const words = `Approved ${newWord()}`;
    const before = await described();
    await inProject(page, world);
    await proposeDescription(page, words);
    const card = await openProposal(page);
    await expect(card.getByTestId('proposal-changes')).toContainText(before);
    await expect(card.getByTestId('proposal-changes')).toContainText(words);
    await expect(stateOf(page)).toHaveAttribute('data-state', 'waiting');
    expect(await described()).toBe(before);
    await card.getByTestId('proposal-approve').click();
    await expect(stateOf(page)).toHaveAttribute('data-state', 'applied', { timeout: 30_000 });
    expect(await described()).toBe(words);
    await expect(page.getByTestId('proposal-approve')).toHaveCount(0);
  });

  test('AXI-3053: a change is edited in the drawer, and what is made is the version of the user', async ({ page }) => {
    const [proposed, mine] = [`Proposed ${newWord()}`, `Mine ${newWord()}`];
    await inProject(page, world);
    await proposeDescription(page, proposed);
    const card = await openProposal(page);
    await card.getByTestId('proposal-edit').click();
    await card.getByTestId('proposal-edit-form').getByLabel('Description', { exact: true }).fill(mine);
    await card.getByTestId('proposal-edit-done').click();
    await expect(card.getByTestId('proposal-changes')).toContainText(mine);
    await card.getByRole('button', { name: 'Approve my version' }).click();
    await expect(stateOf(page)).toHaveAttribute('data-state', 'applied', { timeout: 30_000 });
    expect(await described()).toBe(mine);
  });

  test('AXI-3053: a change is rejected with a reason, and nothing is made', async ({ page }) => {
    const before = await described();
    await inProject(page, world);
    await proposeDescription(page, `Unwanted ${newWord()}`);
    const card = await openProposal(page);
    await card.getByTestId('proposal-reject').click();
    await expect(card.getByTestId('proposal-reject-confirm'), 'a reason is needed').toBeDisabled();
    await card.getByLabel('Why do you reject it?').fill('Not in our words');
    await card.getByTestId('proposal-reject-confirm').click();
    await expect(stateOf(page)).toHaveAttribute('data-state', 'rejected');
    expect(await statusNow()).toBe('rejected');
    expect(await described()).toBe(before);
    await page.reload();
    await openDrawer(page);
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-history-run').first().click();
    await openProposal(page);
    await expect(page.getByTestId('proposal-card')).toContainText('Not in our words');
  });

  test('AXI-3053: a change that is out of date says so and cannot be approved', async ({ page }) => {
    const byHand = `By hand ${newWord()}`;
    await inProject(page, world);
    await proposeDescription(page, `Too late ${newWord()}`);
    const card = await openProposal(page);
    await expect(card.getByTestId('proposal-approve')).toBeEnabled();
    const answer = await world.person.api.patch(`${API}/projects/${world.project.id}`, { data: { description: byHand } });
    expect(answer.ok(), await answer.text()).toBe(true);
    await card.getByTestId('proposal-approve').click();
    await expect(stateOf(page)).toHaveAttribute('data-state', 'stale');
    await expect(card).toContainText('What it would change has changed since, so it can no longer be approved.');
    await expect(card.getByTestId('proposal-approve')).toHaveCount(0);
    expect(await described()).toBe(byHand);
  });

  test('AXI-3053: a change nobody decided in time says so and cannot be approved', async ({ page }) => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const before = await described();
    await inProject(page, world);
    await proposeDescription(page, `Never decided ${newWord()}`);
    const { id } = (await proposalsOf(world.person, (await newestRun(world.person)).id))[0];
    const [late, inTime] = [copyThatExpires(id, "- interval '1 minute'"), copyThatExpires(id, "+ interval '1 hour'")];
    const own = page.getByTestId('assistant-proposal-page');
    await page.goto(`/assistant/proposals/${inTime}`);
    await expect(own.getByTestId('proposal-approve')).toBeEnabled();
    await page.goto(`/assistant/proposals/${late}`);
    await expect(own.getByTestId('proposal-state').first()).toHaveAttribute('data-state', 'expired');
    await expect(own).toContainText('Nobody decided in time, so it can no longer be approved. Nothing was changed.');
    await expect(own.getByTestId('proposal-approve')).toHaveCount(0);
    expect(await described()).toBe(before);
  });

  test('AXI-3053: the card leads to the inbox, with the proposals of this request alone', async ({ page }) => {
    await inProject(page, world);
    await proposeDescription(page, `First ${newWord()}`);
    const first = (await proposalsOf(world.person, (await newestRun(world.person)).id))[0].id;
    await proposeDescription(page, `Second ${newWord()}`);
    const run = await newestRun(world.person);
    const card = await openProposal(page);
    await card.getByTestId('proposal-inbox').click();
    await expect(page).toHaveURL(new RegExp(run.id));
    await expect(page.getByTestId('assistant-proposals-page').getByTestId('inbox-item')).toHaveCount(1);
    await expect(page.getByTestId('assistant-proposals-page').getByTestId('inbox-one-request')).toBeVisible();
    // Without the filter, the first request is there too.
    await page.goto('/assistant/proposals');
    await expect.poll(() => page.getByTestId('inbox-item').count()).toBeGreaterThan(1);
    expect(first).not.toBe((await proposalsOf(world.person, run.id))[0].id);
  });
});
