import { expect, test } from '@playwright/test';
import { NO_EVENTS, serveWithEvents, trackedOn, WITH_EVENTS } from '../AXI-3019/harness/drawer';
import { addResult } from '../AXI-3019/harness/people';
import { armRows, Study } from '../AXI-3019/harness/study';
import { makeWorld, type World } from '../AXI-3010/harness/world';
import { newWord, NO_STACK, PASSWORD, Person, searchOnPage } from './harness/agents-local';
import { memoryOf, noteWith, openMemory } from './harness/memory';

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
});
