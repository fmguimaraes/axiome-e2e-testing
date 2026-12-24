import { expect, test, type Page } from '@playwright/test';
import { inProject, openProposal, reaches, send } from '../AXI-3010/harness/drawer';
import { makePerson, makeProject, makeWorld, newestRun, platformAt, removeProject, type World } from '../AXI-3010/harness/world';
import { API, propose, QUESTION, reach, start } from '../AXI-3006/harness/runs';
import { approve, listed, outcomes, proposalOf, refused } from '../AXI-3008/harness/proposals';
import { mark, saysItsOrigin } from '../AXI-3008/harness/marks';
import { newWord, NO_STACK, PASSWORD, Person } from './harness/agents-local';
import { noteWith, openMemory } from './harness/memory';

/** AXI-3106, AXI-3109, AXI-3111 (epic AXI-3009): the assistant reads the memory of its project, cites it, and proposes a note. */
const WORKSPACE_ROLES = { Viewer: '00000000-0000-0000-0000-000000000100', Reviewer: '00000000-0000-0000-0000-000000000101' };
const HARBOUR = { organization: 'Harbour Test Institute', workspace: 'Harbour workspace' };

const answerStep = (page: Page) => page.getByTestId('replay-step').filter({ hasText: 'The assistant gave its answer' });

test.describe('The assistant and the memory of a project', { tag: ['@SI-084', '@SI-089', '@SI-092'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterAll(() => world?.close());

  test('AXI-3111: an answer lists the note it used, the link opens it, and once deleted the answer says so', async ({ page }) => {
    const word = newWord();
    const noteId = await world.person.addNote(`Batch 3 reads low ${word}`);
    await inProject(page, world);
    await send(page, { text: `What does the memory say about "${word}"?` });
    await reaches(page, 'completed');
    await expect(page.getByTestId('assistant-answer')).toContainText('Batch 3 reads low');
    const runId = (await newestRun(world.person)).id;
    const cited = page.getByTestId('assistant-sources').getByTestId('memory-citation');
    await expect(cited).toHaveText([/^Working note, \d{4}-\d{2}-\d{2}$/]);
    await expect(page.getByTestId('assistant-memory-not-cited')).toHaveCount(0);
    await cited.getByRole('link').click();
    await expect(page.getByRole('dialog', { name: 'Note and its history' })).toContainText(word);

    await world.person.deleteNote(noteId);
    await page.goto(`/assistant/runs/${runId}/replay`);
    await answerStep(page).click();
    await expect(page.getByTestId('replay-answer').getByTestId('memory-citation')).toHaveText([/^Working note, \d{4}-\d{2}-\d{2} \(deleted since\)$/]);
  });

  test('AXI-3111: what the assistant read in the memory and did not name is listed apart', async ({ page }) => {
    const word = newWord();
    await world.person.addNote(`Batch 4 reads high ${word}`);
    await inProject(page, world);
    await send(page, { text: `Rehearse memory without its source: "${word}"` });
    await reaches(page, 'completed');
    const read = page.getByTestId('assistant-memory-not-cited');
    await expect(read).toContainText(/Read in the project memory, not cited \(\d+\)/);
    await read.locator('summary').click();
    await expect(read.getByRole('link', { name: 'Working note' }).first()).toBeVisible();

    await page.goto(`/assistant/runs/${(await newestRun(world.person)).id}/replay`);
    await answerStep(page).click();
    await expect(page.getByTestId('replay-answer').getByTestId('assistant-memory-not-cited')).toContainText('Read in the project memory, not cited');
  });

  test('AXI-3111: an answer that needed no memory lists no item of it, neither cited nor read', async ({ page }) => {
    await world.person.addNote(`Which datasets this project holds is written down ${newWord()}`);
    await inProject(page, world);
    await send(page, { text: QUESTION });
    await reaches(page, 'completed');
    await expect(page.getByTestId('assistant-answer')).toContainText(world.dataset.name);
    await expect(page.getByTestId('memory-citation')).toHaveCount(0);
    await expect(page.getByTestId('assistant-memory-not-cited')).toHaveCount(0);
    const { id } = await newestRun(world.person);
    const answer = await world.person.api.get(`${API}/projects/${world.project.id}/memory/citations?runId=${id}`);
    expect(await answer.json()).toMatchObject({ citations: [], notCited: [] });
  });

  test('AXI-3109: a Viewer and a Reviewer who may use agents cannot approve a proposed note, and it stays unknown to the memory', async () => {
    const word = newWord();
    const run = await propose(world.person, `Remember that "The freezer was moved ${word}"`);
    const [{ id }] = await listed(world.person, `runId=${run.id}`);
    const platform = await platformAt(world.person.place);
    try {
      for (const role of Object.values(WORKSPACE_ROLES)) {
        const reader = await makePerson(platform, world.person.place, 'Agent User', role);
        const person = await Person.at(reader.who, { ...HARBOUR, project: world.project.name });
        try {
          expect((await proposalOf(person, id)).id, 'the reader sees the proposal').toBe(id);
          await refused(await approve(person, id), 403);
        } finally {
          await person.api.dispose();
          await platform.delete(`${API}/users/${reader.id}`);
        }
      }
      expect(outcomes(await proposalOf(world.person, id))).toEqual([]);
      expect(JSON.stringify(await world.person.hits(word))).not.toContain('The freezer was moved');
    } finally {
      await platform.dispose();
    }
  });

  test('AXI-3109: a note the assistant proposes is found by nobody before a person approves it, and then says who did', async ({ page }) => {
    const word = newWord();
    await inProject(page, world);
    await send(page, { text: `Remember that "Greenhouse 2 closed in May ${word}"`, mode: 'do_it', skill: 'Update this project' });
    await page.getByTestId('assistant-plan-start').click({ timeout: 60_000 });
    await reaches(page, 'completed');
    const found = async () => JSON.stringify(await world.person.hits(word));
    expect(await found(), 'not before it is approved').not.toContain('Greenhouse 2');
    const card = await openProposal(page);
    await expect(card).toContainText(`Greenhouse 2 closed in May ${word}`);
    await card.getByTestId('proposal-approve').click();
    await expect.poll(found, { timeout: 30_000 }).toContain('Greenhouse 2');
    const { id: runId } = await newestRun(world.person);
    await openMemory(page, world);
    await expect(noteWith(page, word)).toContainText('Proposed by the assistant, approved by Dora Drawer');
    await saysItsOrigin(page, mark(noteWith(page, word)), { runId, approver: 'Dora Drawer' });
  });

  test('AXI-3106: neither a person nor the assistant finds in one project what another project of the same workspace holds', async () => {
    const word = newWord();
    const other = await makeProject(world.person, `Other ${world.who}`);
    const there = await Person.at(world.who, { ...HARBOUR, project: other.name });
    try {
      const noteId = await world.person.addNote(`Known in the first project only ${word}`);
      expect((await world.person.hits(word)).map(({ id }) => id)).toContain(noteId);
      expect(JSON.stringify(await there.hits(word))).not.toContain('Known in the first');
      const run = await start(there, 'ask', 'none', `What does the memory say about "${word}"?`);
      expect((await reach(there, run.id)).state).toBe('completed');
      const answer = await there.api.get(`/api/v1/agent-runs/${run.id}/answer`);
      const text = await answer.text();
      expect(text).not.toContain(noteId);
      expect(text).not.toContain('Known in the first');
    } finally {
      await removeProject(there, other.id);
      await there.api.dispose();
    }
  });
});
