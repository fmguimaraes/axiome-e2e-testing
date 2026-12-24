import { expect, test } from '@playwright/test';
import { API, MAY_STOP, read } from '../AXI-3006/harness/runs';
import { makePerson, makeWorld, platformAt, type World } from '../AXI-3010/harness/world';
import { NO_RECORDS } from '../AXI-3008/harness/records';
import { HOME, newWord, NO_STACK, PASSWORD, Person, searchOnPage } from './harness/agents-local';
import { densePdf, docxOf, endlessPdf, pdfOf, picturePdf, swellingPdf } from './harness/files';
import { addOnPage, addPaper, indexed, memoryOf, openMemory, paperNamed, removeOnPage, textFile } from './harness/memory';
import { fileOf, storeOf, versionsAt } from './harness/stores';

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
    const paper = await addOnPage(page, { name, mimeType: PDF, buffer });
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

  test('AXI-3097 AXI-3113: a passage from which a rule was taken links to that rule, for who may see the rule', async ({ page }) => {
    const word = newWord();
    const doi = `10.5555/${word}`;
    const sentence = `A sample with a viability under seventy percent is left out ${word}`;
    const { person, project } = world;
    const platform = await platformAt(person.place);
    const role = `Librarian ${word.slice(0, 8)}`;
    const permissions = ['agents:use', 'rule:read', 'rule:acquire'];
    const { id: roleId } = await read<{ id: string }>(platform.post(`${API}/roles`, { data: { name: role, description: 'Of a test', scope: 'ORGANIZATION', permissions } }));
    const { who, id: userId } = await makePerson(platform, person.place, role);
    const librarian = await Person.at(who, { ...HOME, project: project.name });
    const { workspaceId } = librarian.place;
    const rule = { code: `QC-${word.slice(0, 10).toUpperCase()}`, title: 'Viability of a sample', category: 'qc_guard', protocolType: 'QC_RULE', scope: 'workspace', workspaceId };
    const { id: ruleId } = await read<{ id: string }>(librarian.api.post(`${API}/rules`, { data: rule }));
    try {
      const source = { reference: `https://doi.org/${doi}`, referenceType: 'doi', excerpt: sentence, acquisitionMethod: 'manual', acquiredAt: new Date().toISOString() };
      await read(librarian.api.post(`${API}/rules/acquisitions`, { data: { ruleCode: rule.code, ...source } }));
      const name = `${word}.pdf`;
      const buffer = pdfOf([`A paper about samples.\ndoi:${doi}`, `Methods.\n${sentence}.`]);
      expect((await indexed(librarian, await addPaper(librarian, { name, mimeType: PDF, buffer }))).status).toBe('indexed');

      await openMemory(page, world, who);
      await searchOnPage(page, `viability ${word}`);
      await page.getByTestId('memory-hit').getByRole('link', { name: `${name}, Page 2` }).click();
      const passage = page.getByTestId('memory-passage-target');
      await expect(passage).toContainText('Rule taken from this passage:');
      await expect(page.getByRole('heading', { name: 'Rules taken from this paper' })).toBeVisible();
      const link = passage.getByRole('link', { name: `${rule.code} ${rule.title}` });
      await expect(link).toHaveAttribute('href', `/rules/${ruleId}`);
      await link.click();
      await expect(page).toHaveURL(new RegExp(`/rules/${ruleId}`));
    } finally {
      await platform.delete(`${API}/rules/${ruleId}`);
      await librarian.api.dispose();
      await platform.delete(`${API}/users/${userId}`);
      await platform.delete(`${API}/roles/${roleId}`);
      await platform.dispose();
    }
  });

  test('AXI-3097 AXI-3113: a paper removed on the page is found by no search, and no version of its file is left', async ({ page }) => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const word = newWord();
    const name = `${word}.txt`;
    const id = await addPaper(world.person, textFile(name, `Arm A was dosed at noon, code ${word}.`));
    expect((await indexed(world.person, id)).status).toBe('indexed');
    const file = fileOf(storeOf(world.person.place.organizationId), id);
    expect(versionsAt(file)).toEqual([file]);
    await openMemory(page, world, world.who, 'papers');
    await searchOnPage(page, word);
    await expect(page.getByTestId('memory-hit').filter({ hasText: 'dosed at noon' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Close the search' }).click();
    await removeOnPage(page, name);

    await searchOnPage(page, word);
    await expect(page.getByTestId('memory-hit').filter({ hasText: 'dosed at noon' })).toHaveCount(0);
    expect(JSON.stringify(await world.person.hits(word))).not.toContain('dosed at noon');
    await expect.poll(() => versionsAt(file), { timeout: 60_000 }).toEqual([]);
  });

  test('AXI-3097: a file declared to hold patient listings is refused, and a suspected one waits for a person', async ({ page }) => {
    const word = newWord();
    const { person } = world;
    const [declared, suspected, cleared] = [`declared-${word}.txt`, `suspected-${word}.txt`, `cleared-${word}.txt`];
    await openMemory(page, world, world.who, 'papers');
    await page.getByRole('button', { name: 'Add a paper' }).click();
    await page.getByTestId('memory-paper-file').setInputFiles(textFile(declared, `Subjects of the study, code ${word}.`));
    await page.getByRole('radio', { name: 'Yes, it does' }).check();
    await expect(page.getByRole('alert').filter({ hasText: 'Then it cannot be added.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add the paper' })).toBeDisabled();
    const headers = { 'Content-Type': 'application/octet-stream', 'X-File-Name': declared };
    const sent = await person.api.post(`${memoryOf(world.project.id, 'papers')}?containsPatientListings=true`, { data: Buffer.from('Subjects'), headers });
    expect(sent.status()).toBe(422);
    expect(await sent.text()).toContain('MEMORY_PAPER_PATIENT_LISTING');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

    const listing = (code: string) => `Listing 16.2.7 Adverse events\nHeadache after the first dose, code ${code}.`;
    const found = async () => (await person.hits(word)).filter(({ layer, excerpt }) => layer === 'paper' && excerpt.includes(word)).length;
    for (const name of [suspected, cleared]) {
      const row = await addOnPage(page, textFile(name, listing(`${word} ${name}`)));
      await expect(row).toHaveAttribute('data-status', 'awaiting_review', { timeout: 150_000 });
      await expect(row).toContainText('It is not searchable until someone checks.');
    }
    await expect(paperNamed(page, declared)).toHaveCount(0);
    expect(await found(), 'none of them before a person has looked').toBe(0);

    await paperNamed(page, suspected).getByRole('button', { name: 'Check it' }).click();
    const question = page.getByRole('dialog', { name: 'Does it contain patient-level listings?' });
    await expect(question).toContainText('Listing 16.2');
    await question.getByRole('button', { name: 'Yes, refuse it' }).click();
    await expect(paperNamed(page, suspected)).toHaveAttribute('data-status', 'refused', { timeout: 30_000 });
    await expect(paperNamed(page, suspected)).toContainText('which are never kept in project memory');
    expect(await found()).toBe(0);

    await paperNamed(page, cleared).getByRole('button', { name: 'Check it' }).click();
    await question.getByRole('button', { name: 'No, index it' }).click();
    await expect(paperNamed(page, cleared)).toHaveAttribute('data-status', 'indexed', { timeout: 150_000 });
    expect(await found()).toBe(1);
  });

  test('AXI-3097 AXI-3113: a paper that cannot be read in time, and one that swells when it is opened, say so on the page', async ({ page }) => {
    test.setTimeout(420_000);
    const word = newWord();
    const told = [
      { name: `endless-${word}.pdf`, buffer: endlessPdf(), reason: 'too_complex', says: 'Its layout is too complex to be read in time.' },
      { name: `swelling-${word}.pdf`, buffer: await swellingPdf(), reason: 'too_large', says: 'It is too large to be read in one piece.' },
    ];
    for (const { name, buffer, reason } of told) {
      const id = await addPaper(world.person, { name, mimeType: PDF, buffer });
      expect(await indexed(world.person, id, 180_000)).toMatchObject({ status: 'failed', reason });
    }
    await openMemory(page, world, world.who, 'papers');
    for (const { name, says } of told) {
      await expect(paperNamed(page, name)).toContainText('Did not work');
      await expect(paperNamed(page, name)).toContainText(says);
    }
  });

  test('AXI-3097: a scan without text is refused as not readable, and nothing of it is searched', async ({ page }) => {
    const name = `scan-${newWord()}.pdf`;
    await openMemory(page, world, world.who, 'papers');
    const row = await addOnPage(page, { name, mimeType: PDF, buffer: picturePdf() });
    await expect(row).toHaveAttribute('data-status', 'refused', { timeout: 150_000 });
    await expect(row).toContainText('It is a scan: it holds pictures of pages, and no text to search.');
    expect(JSON.stringify(await world.person.hits(name))).not.toContain(name);
  });

  test('AXI-3097: the same file added twice is kept once, and the page says who added it', async ({ page }) => {
    const word = newWord();
    const [first, second] = [`first-${word}.txt`, `second-${word}.txt`];
    const text = `Arm B was dosed at night, code ${word}.`;
    await openMemory(page, world, world.who, 'papers');
    await expect(await addOnPage(page, textFile(first, text))).toHaveAttribute('data-status', 'indexed', { timeout: 150_000 });
    await addOnPage(page, textFile(second, text));
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('status').filter({ hasText: `This project already has this file: “${first}”, added by Dora Drawer` })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).last().click();
    await expect(paperNamed(page, word)).toHaveCount(1);
    expect((await world.person.hits(word)).filter(({ excerpt }) => excerpt.includes(word))).toHaveLength(1);
  });
});
