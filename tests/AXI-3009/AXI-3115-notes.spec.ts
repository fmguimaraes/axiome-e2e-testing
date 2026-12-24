import { expect, test } from '@playwright/test';
import { makePerson, makeWorld, platformAt, ROLE, type World } from '../AXI-3010/harness/world';
import { newWord, NO_STACK, PASSWORD, Person, searchOnPage } from './harness/agents-local';
import { memoryOf, noteWith, openMemory } from './harness/memory';

/** AXI-3115, AXI-3093 (epic AXI-3009): the notes of a project, for who may change them and for who only reads them. */
const READERS = {
  Viewer: '00000000-0000-0000-0000-000000000100',
  // The platform's Reviewer; it is seeded under the name Sponsor Viewer.
  Reviewer: '00000000-0000-0000-0000-000000000101',
};

test.describe('The notes of a project', { tag: ['@SI-084', '@SI-089', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterAll(() => world?.close());

  test('AXI-3115: a pinned note comes first, an expired one leaves every search until it is renewed, and its history names each change', async ({ page }) => {
    const [older, newer] = [newWord(), newWord()];
    await world.person.addNote(`Percentages have one decimal ${older}`);
    await world.person.addNote(`Visits are named by week ${newer}`);
    await openMemory(page, world);
    const rows = page.getByTestId('memory-note');
    await expect(rows.first()).toContainText(newer);
    await noteWith(page, older).getByRole('button', { name: 'Pin', exact: true }).click();
    await expect(rows.first()).toContainText(older);
    await expect(rows.first()).toContainText('Pinned');

    await noteWith(page, older).getByRole('button', { name: 'Expire now' }).click();
    await expect(noteWith(page, older)).toHaveCount(0);
    expect(JSON.stringify(await world.person.hits(older))).not.toContain('one decimal');
    await page.getByLabel('State').selectOption({ label: 'Expired' });
    await expect(noteWith(page, older)).toContainText('The assistant no longer uses it.');

    await noteWith(page, older).getByRole('button', { name: 'Renew for 12 months' }).click();
    await page.getByLabel('State').selectOption({ label: 'Active' });
    await expect(noteWith(page, older)).toBeVisible();
    expect(JSON.stringify(await world.person.hits(older))).toContain('one decimal');

    await noteWith(page, older).getByRole('link', { name: 'History' }).click();
    const lines = page.getByRole('dialog').getByTestId('memory-note-version');
    await expect(lines).toHaveText([/^Renewed by Dora Drawer/, /^Made to expire by Dora Drawer/, /^Pinned by Dora Drawer/, /^Written by Dora Drawer[\s\S]*one decimal/]);
  });

  for (const [name, role] of Object.entries(READERS)) {
    test(`AXI-3093 AXI-3115: a ${name} reads and searches the memory, and can change nothing in it`, async ({ page }) => {
      const word = newWord();
      const noteId = await world.person.addNote(`Kept as it is ${word}`);
      const platform = await platformAt(world.person.place);
      const reader = await makePerson(platform, world.person.place, 'Agent User', role);
      const person = await Person.at(reader.who, { organization: 'Harbour Test Institute', workspace: 'Harbour workspace', project: world.project.name });
      try {
        await openMemory(page, world, reader.who);
        await expect(noteWith(page, word)).toBeVisible();
        await expect(page.getByText('You can read this. Changing it needs the right to edit the project.')).toBeVisible();
        await expect(page.getByTestId('memory-add-note')).toHaveCount(0);
        await expect(noteWith(page, word).getByRole('button')).toHaveCount(0);
        await page.getByTestId('memory-tab-paper').click();
        await expect(page.getByText('Papers the assistant can search and cite, page by page.')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Add a paper' })).toHaveCount(0);
        await searchOnPage(page, word);
        await expect(page.getByTestId('memory-hit')).toContainText([word]);

        const { projectId } = person.place;
        const note = memoryOf(projectId, `notes/${noteId}`);
        const writes = [
          person.api.post(memoryOf(projectId, 'notes'), { data: { text: 'Mine' } }),
          person.api.patch(note, { data: { expectedVersion: 1, text: 'Mine' } }),
          person.api.post(`${note}/expiry`, { data: { action: 'expire', expectedVersion: 1 } }),
          person.api.delete(note),
          person.api.post(`${memoryOf(projectId, 'papers')}?containsPatientListings=false`, {
            data: Buffer.from('Mine'), headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': 'mine.txt' },
          }),
        ];
        expect((await Promise.all(writes)).map((answer) => answer.status())).toEqual([403, 403, 403, 403, 403]);
        expect(JSON.stringify(await world.person.hits(word))).toContain('Kept as it is');
      } finally {
        await person.api.dispose();
        await platform.delete(`/api/v1/users/${reader.id}`);
        await platform.dispose();
      }
    });
  }
});
