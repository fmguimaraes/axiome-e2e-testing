import { expect, test } from '@playwright/test';
import { makeWorld, type World } from '../AXI-3010/harness/world';
import { newWord, NO_STACK, PASSWORD, searchOnPage } from './harness/agents-local';
import { densePdf, docxOf, pdfOf } from './harness/files';
import { addPaper, indexed, openMemory } from './harness/memory';

/** AXI-3097, AXI-3113 (epic AXI-3009): papers with pages, Word files, and a file that is hard to read. */
const PDF = 'application/pdf';
const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

test.describe('The papers of a project', { tag: ['@SI-084', '@SI-089', '@SI-040'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 240_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterAll(() => world?.close());

  test('AXI-3097 AXI-3113: a passage of a PDF says its page, in the results and in the paper', async ({ page }) => {
    const word = newWord();
    const name = `${word}.pdf`;
    const buffer = pdfOf(['Background.\nThe arms were invented.', `Dosing.\nArm A received the drug twice a week, code ${word}.`, 'Discussion.\nNothing more.']);
    await openMemory(page, world, world.who, 'papers');
    await page.getByRole('button', { name: 'Add a paper' }).click();
    await page.getByTestId('memory-paper-file').setInputFiles({ name, mimeType: PDF, buffer });
    await page.getByRole('radio', { name: 'No, it does not' }).check();
    await page.getByRole('button', { name: 'Add the paper' }).click();
    const paper = page.getByTestId('memory-paper').filter({ hasText: name });
    await expect(paper).toHaveAttribute('data-status', 'indexed', { timeout: 150_000 });

    await searchOnPage(page, word);
    await page.getByTestId('memory-hit').getByRole('link', { name: `${name}, Page 2` }).click();
    const reader = page.getByTestId('memory-paper-reader');
    await expect(reader).toContainText('3 pages');
    const second = reader.locator('section').filter({ has: page.getByRole('heading', { name: 'Page 2', exact: true }) });
    await expect(second.getByTestId('memory-passage-target')).toContainText('twice a week');
    await expect(reader.getByTestId('memory-passage-target')).toHaveCount(1);
  });

  test('AXI-3097 AXI-3113: a Word file is searched too, and says that it records no pages', async ({ page }) => {
    const word = newWord();
    const name = `${word}.docx`;
    const id = await addPaper(world.person, { name, mimeType: WORD, buffer: docxOf(['Dosing.', `Arm B received the drug once a week, code ${word}.`]) });
    expect(await indexed(world.person, id)).toMatchObject({ status: 'indexed', pageCount: null });
    await openMemory(page, world);
    await searchOnPage(page, word);
    await page.getByTestId('memory-hit').getByRole('link', { name: new RegExp(`${name}, Passage`) }).click();
    await expect(page.getByTestId('memory-passage-target')).toContainText('once a week');
    await expect(page.getByTestId('memory-paper-reader')).toContainText('This file records no pages.');
  });

  test('AXI-3097: a very dense PDF is read or refused with its reason, and the platform goes on reading others', async ({ page }) => {
    const word = newWord();
    const dense = await addPaper(world.person, { name: `dense-${word}.pdf`, mimeType: PDF, buffer: densePdf() });
    const found = await indexed(world.person, dense, 200_000);
    if (found.status !== 'indexed') {
      expect(found).toMatchObject({ status: expect.stringMatching(/^(failed|refused)$/), reason: expect.stringMatching(/^too_/) });
      await openMemory(page, world, world.who, 'papers');
      const row = page.getByTestId('memory-paper').filter({ hasText: `dense-${word}.pdf` });
      await expect(row).toContainText(/too (large|complex|much)/);
    }
    const after = await addPaper(world.person, { name: `after-${word}.txt`, mimeType: 'text/plain', buffer: Buffer.from(`Read after the dense one, code ${word}.`) });
    expect((await indexed(world.person, after)).status).toBe('indexed');
    expect(JSON.stringify(await world.person.hits(word))).toContain('Read after the dense one');
  });
});
