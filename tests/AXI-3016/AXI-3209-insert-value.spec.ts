import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import {
  approveDecision,
  compareGroups,
  draftDecision,
  publishAnalysis,
  type ComparisonRun,
} from './harness/publishedDecision';
import { ApiCaller, createReport, createStudy, deliverTables, type Study } from './harness/study';
import { WordFile } from './harness/wordFile';
import { WordWindow } from './harness/wordWindow';

/**
 * AXI-3209 (epic AXI-3016) — putting a found value in the document, and finding its source again.
 * The document is a real .docx; `WordFile` writes to it what Word would. Set-up: as
 * `AXI-3208-published-decisions.spec.ts`. Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
const REPORT = join(FIXTURES, 'report-draft-1.docx');
const SENTENCE = 'A total of 244 patients were randomised, 124 to the Axiomab 100 mg arm and 120 to the placebo arm.';
const DECISION = { label: 'CRP is lower with axiomab', description: 'Median CRP was lower\nthan with placebo.' };

interface CurrentLink {
  link: { id: string; isRemovable: boolean };
}

test.describe('AXI-3209 — inserting a quoted value', { tag: ['@SI-010', '@SI-091', '@SI-093'] }, () => {
  // In order in one worker, for the shared study; no test needs the one before it.
  test.describe.configure({ mode: 'default' });
  let study: Study;
  let run: ComparisonRun;
  const windows: WordWindow[] = [];

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    study = await createStudy();
    run = await compareGroups(study, join(FIXTURES, 'crp.csv'), 'CRP at week 12');
    const cited = await draftDecision(study, run, DECISION);
    await approveDecision(study, cited);
    await publishAnalysis(study, run, [cited]);
  });
  test.afterEach(async () => {
    for (const word of windows.splice(0)) await word.close();
  });

  /** A document tied to a new report with tables, and the cursor behind a sentence. */
  const openReport = async (browser: Parameters<typeof WordWindow.open>[0], report: string) => {
    const root = await createReport(study, report);
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-1.zip'));
    const word = await WordWindow.open(browser, WordFile.open(REPORT), study.writer);
    windows.push(word);
    await word.tieTo(study, report);
    word.file.putCursorAfter(SENTENCE);
    return { word, root, pane: word.pane };
  };
  const searchFor = async ({ pane }: WordWindow, words: string) => {
    await pane.getByRole('searchbox', { name: 'Find something to quote' }).fill(words);
    await pane.getByRole('button', { name: 'Search' }).click();
  };
  const linkOf = async (root: string) => (await study.api.expectOk<CurrentLink>('GET', `${root}/word-link`)).link;

  test('AC11 AC4 FR19 — a table value goes in as printed, and its link leads back to the cell', async ({ browser }) => {
    test.setTimeout(90_000);
    const { word, root, pane } = await openReport(browser, 'CSR insert');
    const before = word.file.paragraphs();
    await searchFor(word, 'acr50 axiomab');
    expect(word.file.paragraphs()).toEqual(before);

    await pane.getByRole('button', { name: 'Insert 45 (36.3)', exact: true }).click();

    await expect(pane.getByText('Inserted in the document: 45 (36.3)')).toBeVisible();
    const [control, ...others] = word.file.controls();
    expect([control!.text, others]).toEqual(['45 (36.3)', []]);
    expect(word.file.paragraphs()).toEqual(before.map((text) => (text === SENTENCE ? `${SENTENCE}45 (36.3)` : text)));
    expect(await linkOf(root)).toMatchObject({ isRemovable: false });

    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-2.zip'));
    word.file.putCursorIn(control!.tag);
    await pane.getByRole('button', { name: 'Where does the value at the cursor come from?' }).click();
    const source = pane.getByRole('region', { name: 'Source of the value at the cursor' });
    for (const text of ['45 (36.3)', 'ACR50 responders, n (%)', 'Axiomab 100 mg (N=124)', 'Table 14.2.1', 'Table delivery v1'])
      await expect(source).toContainText(text);
  });

  test('NFR5 — a value that a newer delivery replaced since the search is not inserted', async ({ browser }) => {
    test.setTimeout(90_000);
    const { word, root, pane } = await openReport(browser, 'CSR replaced');
    await searchFor(word, 'acr50 axiomab');
    await expect(pane.getByRole('button', { name: 'Insert 45', exact: true })).toBeVisible();
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-2.zip'));

    await pane.getByRole('button', { name: 'Insert 45', exact: true }).click();

    await expect(pane.getByRole('alert')).toContainText('The source changed since you searched');
    expect(word.file.controls()).toEqual([]);
  });

  test('FR20 FR19 — a stored value is rounded to the chosen decimals, a decision goes in word for word', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const { word, pane } = await openReport(browser, 'CSR analysis');
    await searchFor(word, 'crp');
    await pane.getByRole('button', { name: 'Insert its description' }).click();
    await expect(pane.getByText(/^Inserted in the document: Median/)).toBeVisible();
    expect(word.file.controls().map(({ text }) => text)).toEqual([DECISION.description]);

    const stored = Number(run.storedRows[0]!.pValue);
    await pane.getByRole('button', { name: 'Show the results behind it' }).click();
    await pane.getByRole('button', { name: String(stored), exact: true }).first().click();
    await pane.getByLabel('Decimals').selectOption('2');
    word.file.putCursorAfter('1 Synopsis');
    await pane.getByRole('button', { name: `Insert ${stored}, decimals: 2`, exact: true }).click();

    const written = stored < 0.01 ? '<0.01' : (Math.round(stored * 100) / 100).toFixed(2);
    await expect(pane.getByText(`Inserted in the document: ${written}`)).toBeVisible();
    const [value] = word.file.controls();
    expect(value!.text).toBe(written);
    word.file.putCursorIn(value!.tag);
    await pane.getByRole('button', { name: 'Where does the value at the cursor come from?' }).click();
    const source = pane.getByRole('region', { name: 'Source of the value at the cursor' });
    for (const text of [String(stored), `Inserted as ${written}`, DECISION.label, 'CRP at week 12, published v1'])
      await expect(source).toContainText(text);
  });

  test('FR19 EC9 EC2 — a protected document takes nothing, says why, and keeps no inserted value', async ({ browser }) => {
    const { word, root, pane } = await openReport(browser, 'CSR protected');
    const before = word.file.paragraphs();
    word.file.isProtected = true;
    await searchFor(word, 'acr50 axiomab');

    await pane.getByRole('button', { name: 'Insert 45 (36.3)', exact: true }).click();

    await expect(pane.getByRole('alert')).toContainText('Word does not allow text there, so nothing was inserted.');
    expect(word.file.paragraphs()).toEqual(before);
    expect(await linkOf(root)).toMatchObject({ isRemovable: true });
  });

  test('NFR5 — a value copied into another report, or asked for by an outsider, is not vouched for', async ({ browser }) => {
    test.setTimeout(90_000);
    const first = await openReport(browser, 'CSR origin');
    await searchFor(first.word, 'acr50 axiomab');
    await first.pane.getByRole('button', { name: 'Insert 45 (36.3)', exact: true }).click();
    await expect(first.pane.getByText('Inserted in the document: 45 (36.3)')).toBeVisible();
    const { tag } = first.word.file.controls()[0]!;
    const { id } = await linkOf(first.root);

    const { word, pane } = await openReport(browser, 'CSR copy');
    word.file.putCursorIn(tag);
    await pane.getByRole('button', { name: 'Where does the value at the cursor come from?' }).click();
    await expect(pane.getByRole('alert')).toContainText('This value was not inserted for this document.');

    const outsider = await ApiCaller.signIn(study.outsider);
    const path = `/word-documents/${id}/quoted-items/${tag.replace('axv1:', '')}`;
    const { status, body } = await outsider.send<{ errorCode: string }>('GET', path);
    expect([status, body.errorCode]).toEqual([404, 'WORD_LINK_NOT_FOUND']);
  });
});
