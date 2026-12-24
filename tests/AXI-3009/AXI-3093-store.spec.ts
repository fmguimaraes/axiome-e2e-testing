import { expect, test } from '@playwright/test';
import { API, MAY_STOP, read } from '../AXI-3006/harness/runs';
import { NO_RECORDS, rows, sql, sqlIn } from '../AXI-3008/harness/records';
import { AGENTS_ROLE, makePerson, makeProject, makeWorld, platformAt, ROLE, type World } from '../AXI-3010/harness/world';
import { HOME, newWord, NO_STACK, PASSWORD, Person } from './harness/agents-local';
import { addPaper, indexed, noteWith, openMemory, textFile } from './harness/memory';
import { fileOf, memoryDatabases, projectsIn, rowsOf, storeOf, stores, versionsAt } from './harness/stores';

/** AXI-3093 (epic AXI-3009): where the memory is kept, what is left of a deleted study, and whose note it stays. */
test.describe('The store of the project memory', { tag: ['@SI-084', '@SI-002', '@SI-010', '@SI-013'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 240_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterAll(() => world?.close());

  test('AXI-3093 AXI-3106 AXI-3117: each organisation has a memory database of its own, which holds its projects only, and the shared one holds none', async () => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const outsider = await Person.outsider();
    const people = [world.person, outsider];
    const notes = await Promise.all(people.map((person) => person.addNote(`Kept apart ${newWord()}`)));
    try {
      const known = stores();
      expect(memoryDatabases().sort(), 'every memory database belongs to one organisation').toEqual(known.map(({ database }) => database).sort());
      expect(new Set(known.map(({ organizationId }) => organizationId)).size).toBe(known.length);
      for (const { place } of people) {
        for (const { organizationId, database } of known) {
          const isMine = organizationId === place.organizationId;
          expect(projectsIn(database).includes(place.projectId), `${database} holds the project of ${place.organizationId}`).toBe(isMine);
        }
      }
      for (const { organizationId, database } of known) {
        expect(sqlIn(database, 'SELECT organization_id FROM memory_store_identity;')).toBe(organizationId);
        const held = projectsIn(database);
        const owned = rows<{ id: string }>(`SELECT p.id FROM projects p JOIN workspaces w ON w.id = p.workspace_id WHERE w.owner_organization_id = '${organizationId}'`);
        expect(held.filter((id) => !owned.some((project) => project.id === id)), `${database} holds projects of its organisation only`).toEqual([]);
      }
      const shared = "SELECT count(*) FROM information_schema.tables WHERE table_name IN ('memory_notes', 'memory_note_versions', 'memory_papers', 'memory_passages', 'memory_passage_vectors', 'memory_usages');";
      expect(sql(shared)).toBe('0');
    } finally {
      await Promise.all(people.map((person, index) => person.deleteNote(notes[index])));
      await outsider.api.dispose();
    }
  });

  test('AXI-3093 AXI-3117: once a study is deleted, nothing of its notes and papers is left in the database or in the file store', async () => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const word = newWord();
    const study = await makeProject(world.person, `Short study ${word.slice(0, 10)}`);
    const there = await Person.at(world.who, { ...HOME, project: study.name });
    try {
      await there.addNote(`Forgotten with its study ${word}`);
      const paper = await addPaper(there, textFile(`${word}.txt`, `Read in a study that goes, code ${word}.`));
      expect((await indexed(there, paper)).status).toBe('indexed');
      const database = storeOf(there.place.organizationId);
      const file = fileOf(database, paper);
      expect(rowsOf(database, study.id)).toMatchObject({ memory_notes: 1, memory_note_versions: 1, memory_papers: 1, memory_passages: 1 });
      expect(versionsAt(file)).toEqual([file]);

      expect((await there.api.delete(`${API}/projects/${study.id}`)).ok()).toBe(true);
      const left = () => Object.values(rowsOf(database, study.id)).reduce((sum, count) => sum + count, 0);
      await expect.poll(left, { timeout: 60_000 }).toBe(0);
      await expect.poll(() => versionsAt(file), { timeout: 60_000 }).toEqual([]);
      expect(sqlIn(database, `SELECT count(*) FROM memory_project_erasures WHERE erased_project_id = '${study.id}';`)).toBe('1');
      expect((await there.search(word)).status()).toBe(404);
    } finally {
      await there.api.delete(`${API}/projects/${study.id}`);
      await there.api.dispose();
    }
  });

  test('AXI-3093 AXI-3115: the note of somebody who left the workspace stays, under their name', async ({ page }) => {
    const word = newWord();
    const { place } = world.person;
    const platform = await platformAt(place);
    const author = await makePerson(platform, place, AGENTS_ROLE, ROLE.Admin, 'Nora');
    const nora = await Person.at(author.who, { ...HOME, project: world.project.name });
    try {
      const noteId = await nora.addNote(`Written before leaving ${word}`);
      expect((await platform.delete(`${API}/workspaces/${place.workspaceId}/members/${author.id}`)).ok()).toBe(true);
      await expect.poll(async () => (await nora.search(word)).ok(), { timeout: 90_000, message: 'she can no longer open the study' }).toBe(false);
      const { authorId } = await read<{ authorId: string }>(world.person.api.get(`${API}/projects/${world.project.id}/memory/notes/${noteId}`));
      expect(authorId).toBe(author.id);
      await openMemory(page, world);
      await expect(noteWith(page, word)).toContainText('Written by Nora Drawer');
    } finally {
      await nora.api.dispose();
      await platform.delete(`${API}/users/${author.id}`);
      await platform.dispose();
    }
  });
});
