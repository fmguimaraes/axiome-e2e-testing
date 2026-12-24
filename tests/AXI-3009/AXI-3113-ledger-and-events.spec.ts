import { expect, test } from '@playwright/test';
import { NO_EVENTS, serveWithEvents, trackedOn, WITH_EVENTS } from '../AXI-3019/harness/drawer';
import { addResult } from '../AXI-3019/harness/people';
import { armRows, Study } from '../AXI-3019/harness/study';
import { makeWorld, type World } from '../AXI-3010/harness/world';
import { newWord, NO_STACK, PASSWORD, Person, searchOnPage } from './harness/agents-local';
import { addOnPage, memoryOf, noteWith, openMemory, removeOnPage, textFile } from './harness/memory';

/** AXI-3102, AXI-3113 (epic AXI-3009): what the platform recorded, and the events of the page. */
test.describe('Decisions and history', { tag: ['@SI-084', '@SI-089', '@SI-016'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 240_000 });

  test('AXI-3102 AXI-3113: the record of a study is shown with its links, by type, and nothing in it can be changed there', async ({ page }) => {
    const scientist = await Person.scientist();
    const study = await Study.begin(scientist);
    try {
      const datasetId = await study.addData(armRows(), 'Arms');
      await addResult(scientist, { projectId: study.id, datasetId }, 'Score by arm', true);
      const world = { who: 'scientist', person: scientist, project: study } as unknown as World;
      await openMemory(page, world, 'scientist', 'decisions');
      const items = page.getByTestId('memory-ledger-item');
      await expect(items.filter({ hasText: 'Interpretation' })).toContainText(['The arms differ']);
      await expect(items.filter({ hasText: 'Snapshot' })).toContainText(['Score by arm']);
      await expect(items.filter({ hasText: 'Approval' })).toHaveCount(2);

      await page.getByLabel('Type').selectOption({ label: 'Interpretation' });
      await expect(items).toHaveCount(1);
      await expect(items.getByRole('button')).toHaveCount(0);
      await items.getByRole('link', { name: 'The arms differ' }).click();
      await expect(page).toHaveURL(/\/decisions\//);

      const ledger = memoryOf(study.id, 'ledger');
      const writes = await Promise.all([
        scientist.api.post(ledger, { data: { title: 'Mine' } }),
        scientist.api.patch(`${ledger}/${study.id}`, { data: { title: 'Mine' } }),
        scientist.api.delete(`${ledger}/${study.id}`),
      ]);
      expect(writes.map((answer) => answer.status())).toEqual([404, 404, 404]);
    } finally {
      await study.remove();
      await scientist.api.dispose();
    }
  });

  test('AXI-3113: the page tells that it was opened, searched and used, and never what was written or asked', async ({ page }) => {
    test.skip(!WITH_EVENTS, NO_EVENTS);
    const world = await makeWorld();
    try {
      const word = newWord();
      const noteId = await world.person.addNote(`Percentages have one decimal ${word}`);
      await serveWithEvents(page);
      const events = trackedOn(page, 'project_memory_');
      await openMemory(page, world);
      await searchOnPage(page, word);
      await expect(page.getByTestId('memory-hit')).toContainText([word]);
      await page.getByRole('button', { name: 'Close the search' }).click();
      await noteWith(page, word).getByRole('link', { name: 'History' }).click();
      await expect(page.getByTestId('memory-note-version')).toHaveCount(1);
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();
      await noteWith(page, word).getByRole('button', { name: 'Pin', exact: true }).click();
      const names = ['project_memory_opened', 'project_memory_searched', 'project_memory_item_opened', 'project_memory_note_changed'];
      await expect.poll(() => names.filter((name) => events.some(({ event }) => event === name)), { timeout: 30_000 }).toEqual(names);
      const of = (name: string) => events.find(({ event }) => event === name)!;
      expect(of('project_memory_note_changed').props).toMatchObject({ project_id: world.project.id, layer: 'note', item_id: noteId, change: 'pinned' });
      expect(events.every(({ actor_role: role }) => !!role), 'each names the role of its user').toBe(true);
      expect(JSON.stringify(events)).not.toContain(word);
    } finally {
      await world.close();
    }
  });

  test('AXI-3113 AXI-3115: the page tells that a note was written, and that a paper was added, refused and removed, and never its name', async ({ page }) => {
    test.skip(!WITH_EVENTS, NO_EVENTS);
    const world = await makeWorld();
    try {
      const word = newWord();
      await serveWithEvents(page);
      const events = trackedOn(page, 'project_memory_');
      const told = (name: string) => expect.poll(() => events.filter(({ event }) => event === name).map(({ props }) => props), { timeout: 30_000 });
      const project_id = world.project.id;
      await openMemory(page, world);
      await page.getByTestId('memory-add-note').click();
      await page.getByRole('dialog').getByLabel('Text').fill(`Percentages have one decimal ${word}`);
      await page.getByRole('dialog').getByRole('button', { name: 'Add the note' }).click();
      await expect(noteWith(page, word)).toBeVisible();
      const [noteId] = await world.person.noteIds();
      await told('project_memory_note_created').toEqual([expect.objectContaining({ project_id, layer: 'note', item_id: noteId })]);

      await page.getByTestId('memory-tab-paper').click();
      const name = `${word}.txt`;
      await expect(await addOnPage(page, textFile(name, `Arm A was dosed at noon, code ${word}.`))).toHaveAttribute('data-status', 'indexed', { timeout: 150_000 });
      const { data } = (await (await world.person.api.get(memoryOf(project_id, 'papers'))).json()) as { data: Array<{ id: string }> };
      const paper = { project_id, layer: 'paper', item_id: data[0].id };
      await told('project_memory_paper_added').toEqual([expect.objectContaining(paper)]);

      await page.getByRole('button', { name: 'Add a paper' }).click();
      await page.getByTestId('memory-paper-file').setInputFiles(textFile(`listing-${name}`, `Subjects, code ${word}.`));
      await page.getByRole('radio', { name: 'Yes, it does' }).check();
      await expect(page.getByRole('alert').filter({ hasText: 'Then it cannot be added.' })).toBeVisible();
      await told('project_memory_paper_refused').toEqual([expect.objectContaining({ project_id, layer: 'paper', reason: 'patient_listing' })]);
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

      await removeOnPage(page, name);
      await told('project_memory_paper_removed').toEqual([expect.objectContaining(paper)]);
      expect(events.every(({ actor_role: role }) => !!role), 'each names the role of its user').toBe(true);
      expect(JSON.stringify(events)).not.toContain(word);
    } finally {
      await world.close();
    }
  });
});
