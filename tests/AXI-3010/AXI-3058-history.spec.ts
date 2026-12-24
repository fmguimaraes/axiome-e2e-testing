import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, newWord, PASSWORD } from '../AXI-3009/harness/agents-local';
import { endOpenRuns } from '../AXI-3006/harness/runs';
import { addressOf, inProject, openDrawer, reaches, send, stepTexts } from './harness/drawer';
import { makeProject, makeWorld, removeProject, type World } from './harness/world';

const past = (page: Page) => page.getByTestId('assistant-history-run');

/** AXI-3058 (epic AXI-3010): answers, sources and past requests. Scenarios and how to run them: `tests/AXI-3010/SCENARIOS.md`. */
test.describe('Assistant drawer: answers, sources and history', { tag: ['@SI-089'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  test('AXI-3058: an answer lists its sources, and each opens the page of what it names', async ({ page }) => {
    await inProject(page, world);
    await send(page, { text: 'Which datasets does this project hold?' });
    await reaches(page, 'completed');
    await expect(page.getByTestId('assistant-answer')).toContainText(world.dataset.name);
    const sources = page.getByTestId('assistant-sources');
    await expect(sources.getByRole('link', { name: world.project.name })).toHaveAttribute('href', new RegExp(world.project.id));
    await sources.getByRole('link', { name: world.dataset.name }).click();
    await expect(page).toHaveURL(new RegExp(world.dataset.id));
    await expect(page.locator('main, #root').getByRole('heading', { name: world.dataset.name }).first()).toBeVisible();
    await expect(page.getByTestId('assistant-answer'), 'the answer stays beside the page').toBeVisible();
  });

  test('AXI-3058: an answer that rests on the memory of the project cites the item, and opens it', async ({ page }) => {
    const word = newWord();
    const cited = page.getByTestId('memory-citation');
    const id = await world.person.addNote(`The scale of the pain was agreed as ${word}`);
    try {
      await expect.poll(async () => (await world.person.hits(word)).map((hit) => hit.id), { timeout: 30_000 }).toContain(id);
      await inProject(page, world);
      await send(page, { text: 'Which datasets does this project hold?' });
      await reaches(page, 'completed');
      await expect(page.getByTestId('assistant-sources')).toBeVisible();
      await expect(cited, 'a question that does not ask for the memory').toHaveCount(0);

      await send(page, { text: `What does the memory say about "${word}"?` });
      await reaches(page, 'completed');
      await expect(page.getByTestId('assistant-answer')).toContainText(word);
      await expect(cited).toHaveCount(1);
      await cited.getByRole('link').click();
      await expect(page).toHaveURL(new RegExp(`${world.project.id}/knowledge\\?.*note=${id}`));
      await expect(page.getByRole('dialog', { name: 'Note and its history' })).toContainText(word);
    } finally {
      await world.person.deleteNote(id);
    }
  });

  test('AXI-3058: past requests are kept per project, and one opens again with its steps and its answer', async ({ page }) => {
    const other = await makeProject(world.person, `Drawer ${newWord()}`);
    const [here, there] = [`Here ${newWord()}`, `There ${newWord()}`];
    try {
      await inProject(page, world);
      await send(page, { text: here });
      await reaches(page, 'completed');
      const steps = await stepTexts(page);
      const answer = await page.getByTestId('assistant-answer').innerText();
      expect(steps.length).toBeGreaterThan(0);

      await page.goto(addressOf({ ...world, project: other }));
      await openDrawer(page);
      await send(page, { text: there });
      await reaches(page, 'completed');
      await page.getByTestId('assistant-history-toggle').click();
      await expect(past(page)).toHaveCount(1);
      await expect(past(page)).toContainText(there);
      await expect(past(page)).toContainText('Done · Ask');
      await page.getByTestId('assistant-history-project').uncheck();
      await expect(past(page).filter({ hasText: here })).toHaveCount(1);
      await past(page).filter({ hasText: here }).click();
      await expect(page.getByTestId('assistant-run')).toContainText(here);
      await expect(page.getByTestId('assistant-answer')).toBeVisible();
      await expect.poll(() => stepTexts(page)).toEqual(steps);
      await expect.poll(() => page.getByTestId('assistant-answer').innerText()).toBe(answer);
    } finally {
      await removeProject(world.person, other.id);
    }
  });
});
