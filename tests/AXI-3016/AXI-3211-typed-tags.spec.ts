import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { createReport, createStudy, deliverTables, type Study } from './harness/study';
import { WordFile } from './harness/wordFile';
import { WordWindow } from './harness/wordWindow';

/**
 * AXI-3211 (epic AXI-3016) — a tag typed in the text is searched for, and replaced by the chosen value.
 * The document is a real .docx; `WordFile` writes to it what Word would. Set-up: as
 * `AXI-3207-table-search.spec.ts`. Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
const SENTENCE = 'A total of 244 patients were randomised, 124 to the Axiomab 100 mg arm and 120 to the placebo arm.';
const TAG = '[[acr50 axiomab]]';
const FIND = `Find a value for ${TAG}`;

test.describe('AXI-3211 — tags typed in the document', { tag: ['@SI-091'] }, () => {
  // In order in one worker, for the shared study; no test needs the one before it.
  test.describe.configure({ mode: 'default' });
  let study: Study;
  const windows: WordWindow[] = [];

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    study = await createStudy();
  });
  test.afterEach(async () => {
    for (const word of windows.splice(0)) await word.close();
  });

  const openReport = async (browser: Parameters<typeof WordWindow.open>[0], report: string, version = {}) => {
    const root = await createReport(study, report);
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-1.zip'));
    const word = await WordWindow.open(browser, WordFile.open(join(FIXTURES, 'report-draft-1.docx')), study.writer, version);
    windows.push(word);
    await word.tieTo(study, report);
    const list = word.pane.getByRole('button', { name: /^(List the tags|Lister les balises)$/ });
    await expect(list).toBeVisible();
    return { word, list, pane: word.pane };
  };

  test('AC14 AC4 FR23 FR24 — the chosen value takes the place of the tag, and nothing else changes', async ({ browser }) => {
    test.setTimeout(90_000);
    const { word, pane } = await openReport(browser, 'CSR tag');
    const before = word.file.paragraphs();

    await word.type(SENTENCE, ` Of these, ${TAG} responded, not [[n]].`);
    await pane.getByRole('button', { name: FIND }).click();

    await expect(pane.getByText(`The value you insert next replaces ${TAG} in the text.`)).toBeVisible();
    expect(word.selected).toBe(TAG);
    await pane.getByRole('button', { name: 'Insert 45 (36.3)', exact: true }).click();

    await expect(pane.getByText('Inserted in the document: 45 (36.3)')).toBeVisible();
    const written = `${SENTENCE} Of these, 45 (36.3) responded, not [[n]].`;
    expect(word.file.paragraphs()).toEqual(before.map((text) => (text === SENTENCE ? written : text)));
    expect(word.file.controls()).toEqual([{ tag: expect.stringMatching(/^axv1:/), text: '45 (36.3)' }]);
    await expect(pane.getByRole('button', { name: FIND })).toBeHidden();
    await expect(pane.getByRole('button', { name: 'Find a value for [[n]]' })).toBeVisible();
    await expect.poll(() => word.events.map(({ event }) => event)).toContain('word_tag_resolved');
    const { props } = word.events.find(({ event }) => event === 'word_tag_resolved')!;
    expect(props).toEqual({ source: 'tables', item_id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(JSON.stringify(word.events)).not.toMatch(/acr50|36\.3/i);
  });

  test('AC14 FR23 — a Word that does not report typing lists the tags when asked, and one is replaced as well', async ({ browser }) => {
    test.setTimeout(90_000);
    const { word, list, pane } = await openReport(browser, 'CSR older Word', { wordApi: 5 });
    await word.type(SENTENCE, ` Of these, ${TAG} responded.`);
    await expect(pane.getByText(/^Type a tag such as/)).toBeVisible();
    await expect(pane.getByRole('button', { name: FIND })).toHaveCount(0);

    await list.click();
    await pane.getByRole('button', { name: FIND }).click();
    await pane.getByRole('button', { name: 'Insert 45 (36.3)', exact: true }).click();

    await expect(pane.getByText('Inserted in the document: 45 (36.3)')).toBeVisible();
    expect(word.file.paragraphs()).toContain(`${SENTENCE} Of these, 45 (36.3) responded.`);
  });

  test('FR23 EC12 — an unfinished, empty, split or too long tag is not listed, and stays as typed', async ({ browser }) => {
    const { word, list, pane } = await openReport(browser, 'CSR no tag');
    const typed = ` See [[acr50, [[]] and [[${'x'.repeat(101)}]].`;
    await word.type(SENTENCE, typed);
    // One tag over two paragraphs.
    word.file.type('1 Synopsis', ' [[acr50');
    word.file.type(typed, ' axiomab]]');

    await list.click();

    await expect(pane.getByText(/^There is no tag in the text/)).toBeVisible();
    expect(word.file.paragraphs()).toEqual(expect.arrayContaining(['1 Synopsis [[acr50', `${SENTENCE}${typed} axiomab]]`]));
  });

  test('AC14 FR23 EC2 — a tag that was removed is not taken for another one that reads the same', async ({ browser }) => {
    test.setTimeout(90_000);
    const { word, list, pane } = await openReport(browser, 'CSR moved tag', { wordApi: 5 });
    const [ADULTS, CHILDREN] = [` In adults, ${TAG} responded.`, ` In children, ${TAG} responded.`];
    await word.type(SENTENCE, ADULTS);
    await list.click();
    await pane.getByRole('button', { name: FIND }).click();
    await expect(pane.getByRole('button', { name: 'Insert 45 (36.3)', exact: true })).toBeVisible();

    word.file.edit(ADULTS, CHILDREN);
    const left = word.file.documentXml();
    await pane.getByRole('button', { name: 'Insert 45 (36.3)', exact: true }).click();

    await expect(pane.getByRole('alert')).toContainText('The text changed since the tags were listed');
    expect(word.file.documentXml()).toBe(left);
  });

  test('FR9 EC2 FR23 — an edited tag, or one in a protected document, is left as it is', async ({ browser }) => {
    test.setTimeout(90_000);
    const { word, list, pane } = await openReport(browser, 'CSR kept tag');
    await word.type(SENTENCE, ` Of these, ${TAG} responded.`);
    await list.click();
    await pane.getByRole('button', { name: FIND }).click();
    const insert = pane.getByRole('button', { name: 'Insert 45 (36.3)', exact: true });
    await insert.waitFor();

    word.file.isProtected = true;
    await insert.click();
    await expect(pane.getByRole('alert')).toContainText('Word does not allow this tag to be replaced, so nothing was inserted.');

    word.file.isProtected = false;
    word.file.type('[[acr50 axiomab', ' 100 mg');
    await insert.click();
    await expect(pane.getByRole('alert')).toContainText('The text changed since the tags were listed');
    expect(word.file.paragraphs()).toContain(`${SENTENCE} Of these, [[acr50 axiomab 100 mg]] responded.`);
    expect(word.file.controls()).toEqual([]);
  });

  test('NFR4 AC14 EC2 — a tag is listed, refused and replaced in French', async ({ browser }) => {
    test.setTimeout(90_000);
    const { word, list, pane } = await openReport(browser, 'CSR balise', { language: 'fr-FR' });
    await word.type(SENTENCE, ` Of these, ${TAG} responded.`);
    await list.click();
    await pane.getByRole('button', { name: `Trouver une valeur pour ${TAG}` }).click();
    await expect(pane.getByText(`La prochaine valeur insérée remplacera ${TAG} dans le texte.`)).toBeVisible();
    const insert = pane.getByRole('button', { name: 'Insérer 45 (36.3)', exact: true });

    word.file.isProtected = true;
    await insert.click();
    await expect(pane.getByRole('alert')).toContainText('Word ne permet pas de remplacer cette balise');
    word.file.isProtected = false;
    await insert.click();

    await expect(pane.getByText('Inséré dans le document : 45 (36.3)')).toBeVisible();
    expect(word.file.paragraphs()).toContain(`${SENTENCE} Of these, 45 (36.3) responded.`);
  });
});
