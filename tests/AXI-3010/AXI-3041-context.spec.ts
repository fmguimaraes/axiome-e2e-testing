import { expect, test, type Page } from '@playwright/test';
import { ELSEWHERE, NO_STACK, newWord, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, endOpenRuns, listOf, reach, read } from '../AXI-3006/harness/runs';
import { AtTheDrawer } from '../AXI-3019/harness/drawer';
import { addResult } from '../AXI-3019/harness/people';
import { chip, inProject, mention, message, openDrawer, reaches, removeFrom, runState, send } from './harness/drawer';
import { makeProject, makeWorkspace, makeWorld, newestRun, removeProject, type World } from './harness/world';

async function openWorkspace(page: Page, name: string): Promise<void> {
  const switcher = page.getByTestId('scope-dropdown-workspace');
  await switcher.click();
  await page.getByRole('button', { name, exact: true }).click();
  await expect(switcher).toContainText(name);
}

interface Template { id: string; label: string }

/** A template of the catalogue, with a word of its name that offers it: only five of a kind are shown. */
async function findTemplate({ api }: Person): Promise<{ template: Template; word: string }> {
  const { data } = await read<{ data: Template[] }>(api.get(`${API}/analysis-templates?page=1&limit=20`));
  const offeredBy = (word: string) => data.filter(({ label }) => label.toLowerCase().includes(word.toLowerCase()));
  const isAlone = ({ label }: Template) => data.filter((other) => other.label.includes(label)).length === 1;
  const found = data.filter(isAlone).flatMap((template) => template.label.split(' ')
    .filter((word) => /^[a-z]{4,}$/i.test(word) && offeredBy(word).slice(0, 5).includes(template)).map((word) => ({ template, word })));
  expect(found.length, 'the stack holds a template that can be named').toBeGreaterThan(0);
  return found[0];
}

/** AXI-3041 (epic AXI-3010): what the assistant is told. Scenarios and how to run them: `tests/AXI-3010/SCENARIOS.md`. */
test.describe('Assistant drawer: context chips and mentions', { tag: ['@SI-089', '@SI-030'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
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

    // The other company has a project with a word that no other name holds: its own person finds it, and nobody here does.
    // One word, because a mention ends at the first space.
    const outsider = await Person.outsider();
    const word = newWord();
    const { workspaceId } = outsider.place;
    const theirs = await read<{ id: string }>(outsider.api.post(`${API}/projects`, { data: { name: `Trial ${word}`, workspaceId } }));
    try {
      const seenByOwner = listOf(await read<{ data: Array<{ id: string }> }>(outsider.api.get(`${API}/projects?workspaceId=${workspaceId}&limit=100`)));
      expect(seenByOwner.map(({ id }) => id)).toContain(theirs.id);
      const list = page.getByTestId('assistant-mention-list');
      await message(page).pressSequentially(`@${word}`);
      await expect(list).toContainText('Nothing you can access has this name.');
      await expect(list.getByRole('option')).toHaveCount(0);

      // “Private” may be the first word of projects of this workspace; the one of the other company is never among them.
      await message(page).fill('');
      await message(page).pressSequentially('@Private');
      await expect(list.getByRole('status')).not.toHaveText('Searching…');
      await expect(list.getByRole('status')).not.toHaveText('The search did not work. Keep typing to try again.');
      await expect(list).not.toContainText(ELSEWHERE.project);
    } finally {
      await removeProject(outsider, theirs.id);
      await outsider.api.dispose();
    }
    const owner = await (await browser.newContext()).newPage();
    await openAs(owner, 'outsider', '/projects');
    await expect(owner.getByText(ELSEWHERE.project).first()).toBeVisible();
    await owner.context().close();
  });

  test('AXI-3041: a long name with brackets and a line break is written into the message as one clean line of 80 characters', async ({ page }) => {
    const word = newWord();
    const named = await makeProject(world.person, `${word} <b>of the arm</b>\nsecond line, ${'and so on '.repeat(8)}`);
    try {
      await inProject(page, world);
      await message(page).fill('Compare with ');
      await mention(page, word, 'project', word);
      await expect(chip(page, 'mention')).toHaveCount(1);
      await page.getByTestId('assistant-send').click();
      await reaches(page, 'completed');
      const { userMessage, pageContext } = await newestRun(world.person);
      const line = `${word} b of the arm /b second line, ${'and so on '.repeat(8)}`;
      expect(userMessage).toBe(`Compare with @${line.slice(0, 79).trimEnd()}…`);
      expect(pageContext.mentions, 'found by its id, whatever it is called').toEqual([{ type: 'project', id: named.id }]);
    } finally {
      await removeProject(world.person, named.id);
    }
  });

  test('AXI-3041: each kind of entity that is offered is sent by its own id, a result by its published version', async ({ page }) => {
    test.setTimeout(300_000); // a dataset is loaded and two analyses are made
    const mine = await AtTheDrawer.begin();
    const { person, study } = mine;
    const other = await makeProject(person, `Beside ${newWord()}`);
    try {
      const [{ datasetId }] = listOf(await read<{ data: Array<{ datasetId: string }> }>(person.api.get(`${study.at}/datasets`)));
      const [dataset, open, signed] = ['Data', 'Open', 'Signed'].map((name) => `${name} ${newWord()}`);
      await read(person.api.patch(`${API}/workspaces/${person.place.workspaceId}/datasets/${datasetId}/metadata`, { data: { displayName: dataset } }));
      const at = { projectId: study.id, datasetId };
      const analysis = await addResult(person, at, open, false);
      const published = await addResult(person, at, signed, true);
      const [version] = listOf(await read<{ data: Array<{ id: string }> }>(person.api.get(`${API}/view-analyses/${published}/published-versions?status=published&page=1&limit=1`)));
      const { template, word } = await findTemplate(person);

      await mine.open(page);
      await message(page).fill('Look at ');
      await message(page).pressSequentially(`@${open.split(' ')[1]}`);
      const list = page.getByTestId('assistant-mention-list');
      await expect(list.getByTestId('assistant-mention-analysis')).toHaveCount(1);
      await expect(list.getByTestId('assistant-mention-report'), 'an analysis nobody has signed is no result').toHaveCount(0);
      await message(page).fill('Look at ');
      await mention(page, dataset, 'dataset');
      await mention(page, open, 'analysis');
      await mention(page, signed, 'report');
      await mention(page, template.label, 'template', word);
      await mention(page, other.name, 'project');
      await expect(chip(page, 'mention')).toHaveCount(5);
      await page.getByTestId('assistant-send').click();
      await reaches(page, 'completed');
      expect((await newestRun(person)).pageContext.mentions).toEqual([
        { type: 'dataset', id: datasetId }, { type: 'analysis', id: analysis }, { type: 'report', id: version.id },
        { type: 'template', id: template.id }, { type: 'project', id: other.id },
      ]);
    } finally {
      await removeProject(person, other.id);
      await mine.end();
    }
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

  test('AXI-3041: a message whose workspace changes before it leaves is not sent, and says so', async ({ page }) => {
    const other = await makeWorkspace(world);
    let release = () => {};
    const released = new Promise<void>((resolve) => { release = resolve; });
    const ofTheProject = new RegExp(`/projects/${world.project.id}(\\?|$)`);
    try {
      await inProject(page, world);
      await expect(chip(page, 'project')).toContainText(world.project.name);
      const asked: string[] = [];
      page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith('/agent-runs')) asked.push(request.url()); });
      // The drawer reads the project again before it sends. That answer is held back, and the workspace changes meanwhile.
      await page.route(ofTheProject, async (route) => {
        await released;
        await route.continue();
      });
      await message(page).fill('Written for the first workspace');
      const isRead = page.waitForRequest((request) => ofTheProject.test(request.url()));
      await page.getByTestId('assistant-send').click();
      await isRead;
      const isInOther = page.waitForRequest((request) => request.url().includes('/agent-runs?') && request.headers()['x-workspace-id'] === other.id);
      await openWorkspace(page, other.name);
      await isInOther;
      release();
      await expect(page.getByTestId('assistant-send-notice')).toHaveText('Nothing was sent, because the workspace changed first. If your message is for this workspace, write it again.');
      await expect(page.getByTestId('assistant-run')).toHaveCount(0);
      expect(asked).toEqual([]);
    } finally {
      release();
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await other.remove();
    }
  });

  test('AXI-3041 AXI-3045: a waiting plan starts in its own workspace whatever another tab opened, and one asked for from another says to switch', async ({ page, context }) => {
    const other = await makeWorkspace(world);
    try {
      await inProject(page, world);
      await send(page, { text: 'Change the description to "Accepted in its own workspace"', mode: 'do_it', skill: 'Update this project' });
      const begin = page.getByTestId('assistant-plan-start');
      await expect(begin).toBeVisible({ timeout: 60_000 });
      const tab = await context.newPage();
      await tab.goto('/overview');
      await openWorkspace(tab, other.name);

      // This application always names the workspace of the run. One that names the open workspace is refused by the server.
      await page.route('**/agent-runs/*/accept-plan', (route) => route.continue({ headers: { ...route.request().headers(), 'x-workspace-id': other.id } }), { times: 1 });
      await begin.click();
      await expect(page.getByTestId('assistant-refusal')).toHaveText('This request was made in another workspace. Switch to that workspace, then do this again.');
      await expect(runState(page)).toHaveAttribute('data-state', 'awaiting_approval');

      const accepted = page.waitForRequest((request) => request.url().endsWith('/accept-plan'));
      await begin.click();
      expect((await accepted).headers()['x-workspace-id']).toBe(world.person.place.workspaceId);
      await reaches(page, 'completed');
      await expect(page.getByTestId('proposal-card')).toBeVisible();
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
