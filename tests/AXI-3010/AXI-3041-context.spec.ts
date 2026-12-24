import { expect, test, type Locator, type Page } from '@playwright/test';
import { ELSEWHERE, NO_STACK, newWord, openAs, PASSWORD } from '../AXI-3009/harness/agents-local';
import { API, reach } from '../AXI-3006/harness/runs';
import { inProject, openDrawer, reaches, send } from './harness/drawer';
import { makeProject, makeWorkspace, makeWorld, newestRun, removeProject, type World } from './harness/world';

const chip = (page: Page, kind: string): Locator => page.getByTestId(`assistant-chip-${kind}`);
const message = (page: Page): Locator => page.getByTestId('assistant-message');
const removeFrom = (which: Locator) => which.getByRole('button', { name: /^Remove from the context/ }).click();

async function openWorkspace(page: Page, name: string): Promise<void> {
  const switcher = page.getByTestId('scope-dropdown-workspace');
  await switcher.click();
  await page.getByRole('button', { name, exact: true }).click();
  await expect(switcher).toContainText(name);
}

/** Types `@` and one word of the name at the end of the message, and takes the entity that is offered. */
async function mention(page: Page, name: string): Promise<void> {
  const word = name.split(' ').sort((one, two) => two.length - one.length)[0];
  await message(page).press('End');
  await message(page).pressSequentially(`@${word}`);
  await page.getByTestId('assistant-mention-list').getByRole('option').filter({ hasText: name }).first().click();
}

/** AXI-3041 (epic AXI-3010): what the assistant is told. Scenarios and how to run them: `tests/AXI-3010/SCENARIOS.md`. */
test.describe('Assistant drawer: context chips and mentions', { tag: ['@SI-089', '@SI-030'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterAll(() => world?.close());

  test('AXI-3041: what the chips show is what the run is given, and a removed chip is not sent', async ({ page }) => {
    await inProject(page, world);
    await expect(chip(page, 'page')).toBeVisible();
    await expect(chip(page, 'project')).toContainText(world.project.name);
    await send(page, { text: 'What is in this project?' });
    await reaches(page, 'completed');
    const whole = await newestRun(world.person);
    expect(whole.projectId).toBe(world.project.id);
    expect(whole.pageContext.scope.projectId).toBe(world.project.id);

    await removeFrom(chip(page, 'project'));
    await expect(chip(page, 'project')).toHaveCount(0);
    await send(page, { text: 'And what is in it now?' });
    await reaches(page, 'completed');
    const without = await newestRun(world.person);
    expect(without.userMessage).toBe('And what is in it now?');
    expect(without.projectId).toBeNull();
    expect(JSON.stringify(without.pageContext)).not.toContain(world.project.id);
  });

  test('AXI-3041: a removed chip can be put back before the message is sent', async ({ page }) => {
    await inProject(page, world);
    await removeFrom(chip(page, 'project'));
    await removeFrom(chip(page, 'page'));
    await expect(page.getByTestId('assistant-context')).toContainText('Nothing about this page is sent.');
    await page.getByTestId('assistant-restore').click();
    await expect(chip(page, 'page')).toBeVisible();
    await send(page, { text: 'With everything again' });
    expect((await newestRun(world.person)).projectId).toBe(world.project.id);
    await reaches(page, 'completed');
  });

  test('AXI-3041: a mentioned entity goes with the message; what the user cannot open is never offered', async ({ page, browser }) => {
    const { name } = world.dataset;
    await inProject(page, world);
    await message(page).fill('Compare with ');
    await mention(page, name);
    await expect(chip(page, 'mention')).toContainText(name);
    await expect(message(page)).toHaveValue(new RegExp(`Compare with @?.*${name}`));
    await page.getByTestId('assistant-send').click();
    await reaches(page, 'completed');
    expect((await newestRun(world.person)).pageContext.mentions).toEqual([{ type: 'dataset', id: world.dataset.id }]);

    // “Private project of the second company” is there for its own people, and is offered to nobody here.
    await message(page).pressSequentially('@Private');
    await expect(page.getByTestId('assistant-mention-list')).toContainText('Nothing you can access has this name.');
    const owner = await (await browser.newContext()).newPage();
    await openAs(owner, 'outsider', '/projects');
    await expect(owner.getByText(ELSEWHERE.project).first()).toBeVisible();
    await owner.context().close();
  });

  test('AXI-3041: an entity deleted before the message leaves is shown as unavailable and is not sent', async ({ page }) => {
    const gone = await makeProject(world.person, `Gone ${newWord()}`);
    try {
      await inProject(page, world);
      await message(page).fill('Look at ');
      await mention(page, gone.name);
      await mention(page, world.dataset.name);
      await expect(chip(page, 'mention')).toHaveCount(2);
      await expect(page.locator('[data-unavailable]')).toHaveCount(0);
      await removeProject(world.person, gone.id);
      await page.getByTestId('assistant-send').click();
      await expect(page.locator('[data-unavailable]')).toContainText(gone.name);
      await reaches(page, 'completed');
      expect((await newestRun(world.person)).pageContext.mentions).toEqual([{ type: 'dataset', id: world.dataset.id }]);
    } finally {
      await world.person.api.delete(`${API}/projects/${gone.id}`);
    }
  });

  test('AXI-3041: a page that declares nothing about itself gives the page alone', async ({ page }) => {
    await inProject(page, world);
    await expect(chip(page, 'project')).toBeVisible();
    await page.goto('/projects');
    await openDrawer(page);
    await expect(chip(page, 'page')).toBeVisible();
    for (const kind of ['project', 'entity', 'selection', 'mention']) await expect(chip(page, kind)).toHaveCount(0);
  });

  test('AXI-3041 AXI-3045: a message written in one workspace is not sent from another', async ({ page }) => {
    const other = await makeWorkspace(world);
    try {
      await inProject(page, world);
      await message(page).fill('Compare with ');
      await mention(page, world.dataset.name);
      await expect(chip(page, 'mention')).toHaveCount(1);
      await openWorkspace(page, other.name);
      await openDrawer(page);
      await expect(message(page)).toHaveValue('');
      await expect(chip(page, 'mention')).toHaveCount(0);
      await expect(page.getByTestId('assistant-send')).toBeDisabled();
    } finally {
      await other.remove();
    }
  });

  test('AXI-3041 AXI-3047: a run is followed in its own workspace, whatever another tab opens', async ({ page, context }) => {
    const other = await makeWorkspace(world);
    try {
      await inProject(page, world);
      await send(page, { text: 'What is in this project?' });
      const tab = await context.newPage();
      await tab.goto('/overview');
      await openWorkspace(tab, other.name);
      await reaches(page, 'completed');
      const run = await newestRun(world.person);
      await reach(world.person, run.id, ['completed']);
      expect(run.projectId).toBe(world.project.id);
    } finally {
      await other.remove();
    }
  });
});
