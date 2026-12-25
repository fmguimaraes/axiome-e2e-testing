import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { BASE_URL } from '../../config/env';
import {
  approveDecision,
  compareGroups,
  draftDecision,
  publishAnalysis,
  resultFiles,
  unpublishAnalysis,
  withdrawDecision,
  type CitedDecision,
  type ComparisonRun,
} from './harness/publishedDecision';
import { HAS_OBJECT_STORE, OBJECT_STORE_SKIP_REASON } from './harness/objectStore';
import { ApiCaller, createReport, createStudy, deliverTables, type Study } from './harness/study';
import { WordFile } from './harness/wordFile';
import { WordWindow } from './harness/wordWindow';

/**
 * AXI-3210 (epic AXI-3016) — each verification checks the values quoted in the document against
 * their source, and the pane updates the one the writer clicks. Set-up: as
 * `AXI-3208-published-decisions.spec.ts`. Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
const REPORT = join(FIXTURES, 'report-draft-1.docx');
const SENTENCE = 'A total of 244 patients were randomised, 124 to the Axiomab 100 mg arm and 120 to the placebo arm.';
const [TYPED, COPIED] = [' ACR50 was reached by ', ' It was as high in both strata: '];
const WITHDRAWN = { label: 'Relief is faster with axiomab', description: 'Relief came sooner than with placebo.' };
const DECISION = { label: 'CRP is lower with axiomab', description: 'Median CRP was lower than with placebo.' };

interface QuoteCheck {
  state: string;
  sources: { kind: string; version?: number; publications?: { version: number }[]; contentHash: string | null }[];
  items: { copy: number; status: string; text: string; currentText: string | null; isOutdated: boolean }[];
}

test.describe('AXI-3210 — checking and updating quoted values', { tag: ['@SI-010', '@SI-090', '@SI-091', '@SI-093'] }, () => {
  // In order in one worker, for the shared study; no test needs the one before it.
  test.describe.configure({ mode: 'default' });
  let study: Study;
  let run: ComparisonRun;
  let withdrawn: CitedDecision;
  const windows: WordWindow[] = [];

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    study = await createStudy();
    run = await compareGroups(study, join(FIXTURES, 'crp.csv'), 'CRP at week 12');
    const cited = await draftDecision(study, run, DECISION);
    withdrawn = await draftDecision(study, run, WITHDRAWN);
    for (const decision of [cited, withdrawn]) await approveDecision(study, decision);
    await publishAnalysis(study, run, [cited, withdrawn]);
  });
  test.afterEach(async () => {
    for (const word of windows.splice(0)) await word.close();
  });

  /** A document tied to a new report with tables, where the writer typed the start of a sentence. */
  const openReport = async (browser: Parameters<typeof WordWindow.open>[0], report: string, typed: string) => {
    const root = await createReport(study, report);
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-1.zip'));
    const word = await WordWindow.open(browser, WordFile.open(REPORT), study.writer);
    windows.push(word);
    await word.tieTo(study, report);
    word.file.type(SENTENCE, typed);
    word.file.putCursorAfter(typed);
    return { word, root, pane: word.pane, quoted: word.pane.getByRole('region', { name: 'Values from Axiome in this document' }) };
  };
  const search = async ({ pane }: WordWindow, words: string) => {
    await pane.getByRole('searchbox', { name: 'Find something to quote' }).fill(words);
    await pane.getByRole('button', { name: 'Search' }).click();
  };
  /** The p-value behind the CRP decision; both decisions cite the analysis with CRP in its name. */
  const choosePValue = async (word: WordWindow): Promise<string> => {
    const stored = String(run.storedRows[0]!.pValue);
    await search(word, 'crp');
    const decision = word.pane.getByRole('listitem').filter({ hasText: DECISION.label });
    await decision.getByRole('button', { name: 'Show the results behind it' }).click();
    await decision.getByRole('button', { name: stored, exact: true }).first().click();
    return stored;
  };
  const checkOf = (root: string, { runId }: WordWindow) =>
    study.api.expectOk<QuoteCheck>('GET', `${root}/verification-runs/${runId}/quote-check`);

  test('AC12 FR22 EC10 — a value a new delivery changed is found with both values, and only the clicked copy is updated', async ({
    browser,
  }) => {
    test.setTimeout(100_000);
    const { word, root, pane, quoted } = await openReport(browser, 'CSR changed', TYPED);
    await search(word, 'acr50 axiomab');
    await pane.getByRole('button', { name: 'Insert 45 (36.3)', exact: true }).click();
    await expect(pane.getByText('Inserted in the document: 45 (36.3)')).toBeVisible();
    const { tag } = word.file.controls()[0]!;
    // The writer copies the value further on, and later edits a third copy.
    for (const text of ['45 (36.3)', '47 (36.3)']) {
      word.file.type('1 Synopsis', COPIED);
      word.file.putCursorAfter(COPIED);
      word.file.insertControl(tag, 'copy', text);
    }
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-2.zip'));
    await pane.reload();
    await word.signIn(study.writer);
    const before = word.file.paragraphs();

    await word.verify();

    const texts = () => word.file.controls().map(({ text }) => text);
    const old = texts();
    expect(old.filter((text) => text === '45 (36.3)')).toHaveLength(2);
    const { state, items, sources } = await checkOf(root, word);
    expect([state, sources]).toMatchObject(['checked', [{ kind: 'tables', version: 2 }]]);
    const statusOf = (text: string) => (text === '45 (36.3)' ? 'source_changed' : 'text_edited');
    expect(items).toMatchObject(
      old.map((text, index) => ({ copy: index + 1, text, status: statusOf(text), currentText: '46 (37.1)' })),
    );
    await expect(quoted.getByText('The source changed', { exact: true })).toHaveCount(2);
    await expect(quoted.getByText('Edited in Word: not what Axiome inserted')).toHaveCount(1);
    expect(word.file.paragraphs()).toEqual(before);

    await quoted.getByRole('button', { name: 'Update to 46 (37.1)' }).last().click();

    await expect(quoted.getByText('Updated in the document. Re-check to confirm.')).toHaveCount(1);
    const last = old.lastIndexOf('45 (36.3)');
    expect(texts()).toEqual(old.map((text, index) => (index === last ? '46 (37.1)' : text)));
    const after = word.file.paragraphs();
    const changed = after.filter((text, index) => text !== before[index]);
    expect([after.length, changed.length]).toEqual([before.length, 1]);
    const copies = before[after.indexOf(changed[0]!)]!.split('45 (36.3)');
    const oneUpdated = copies.slice(1).map((_, at) => `${copies.slice(0, at + 1).join('45 (36.3)')}46 (37.1)${copies.slice(at + 1).join('45 (36.3)')}`);
    expect(oneUpdated).toContain(changed[0]);
    await word.verify();
    await expect(quoted.getByText('Up to date: 1')).toBeVisible();
    await expect(quoted.getByText('The source changed', { exact: true })).toHaveCount(1);
  });

  test('FR22 EC2 EC3 — nothing is updated in a protected document, nor a text edited since the check', async ({ browser }) => {
    test.setTimeout(100_000);
    const { word, root, pane, quoted } = await openReport(browser, 'CSR refused', TYPED);
    await search(word, 'acr50 axiomab');
    await pane.getByRole('button', { name: 'Insert 45 (36.3)', exact: true }).click();
    await expect(pane.getByText('Inserted in the document: 45 (36.3)')).toBeVisible();
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-2.zip'));
    await pane.reload();
    await word.signIn(study.writer);
    await word.verify();
    const update = quoted.getByRole('button', { name: 'Update to 46 (37.1)' });

    word.file.isProtected = true;
    await update.click();
    await expect(quoted.getByRole('alert')).toContainText('Word does not allow this value to be changed');
    word.file.isProtected = false;
    const { tag } = word.file.controls()[0]!;
    word.file.replaceInControl(tag, 1, '45 (36%)');
    await update.click();

    await expect(quoted.getByRole('alert')).toContainText('This text changed in Word since the check');
    expect(word.file.controls().map(({ text }) => text)).toEqual(['45 (36%)']);
  });

  /** The first table value, inserted through the pane. */
  const insertValue = async (word: WordWindow) => {
    await search(word, 'acr50 axiomab');
    await word.pane.getByRole('button', { name: 'Insert 45 (36.3)', exact: true }).click();
    await expect(word.pane.getByText('Inserted in the document: 45 (36.3)')).toBeVisible();
    return word.file.controls()[0]!.tag;
  };
  /** The writer pastes a copy of an inserted value behind other words. */
  const paste = ({ file }: WordWindow, tag: string) => {
    file.type('1 Synopsis', COPIED);
    file.putCursorAfter(COPIED);
    file.insertControl(tag, 'copy', '45 (36.3)');
  };
  const NOT_KNOWN = 'Axiome cannot tell which copy of this value it checked. Nothing was changed.';
  const [OLD, NEW] = ['45 (36.3)', '46 (37.1)'];
  /** A value inserted once by the pane, pasted elsewhere by the writer, and changed by a second delivery. */
  const openWithCopies = async (browser: Parameters<typeof WordWindow.open>[0], report: string, copyIt: (word: WordWindow, tag: string) => void) => {
    const opened = await openReport(browser, report, TYPED);
    const { word, root, pane } = opened;
    const tag = await insertValue(word);
    copyIt(word, tag);
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-2.zip'));
    await pane.reload();
    await word.signIn(study.writer);
    await word.verify();
    return { ...opened, tag, update: opened.quoted.getByRole('button', { name: `Update to ${NEW}` }) };
  };
  type Opened = Awaited<ReturnType<typeof openWithCopies>>;
  const pasteAfter = ({ file }: WordWindow, tag: string, words: string) => {
    file.putCursorAfter(words);
    file.insertControl(tag, 'copy', OLD);
  };
  /** The Update of these copies is refused, and the document stays as the writer left it, to the last character. */
  const expectRefused = async ({ word, quoted, update }: Opened, copies: number[]) => {
    const left = word.file.documentXml();
    for (const copy of copies) {
      await update.nth(copy - 1).click();
      await expect(quoted.getByRole('alert')).toContainText(NOT_KNOWN);
    }
    expect(word.file.documentXml()).toBe(left);
  };
  /** After a new check, the last Update changes the last copy and no other character of the text. */
  const expectLastUpdated = async ({ word, quoted, update }: Opened) => {
    await quoted.getByRole('button', { name: 'Re-check' }).click();
    // The answer stays until the new check is done, which takes longer than five seconds on a busy computer.
    await expect(quoted.getByRole('alert')).toHaveCount(0, { timeout: 30_000 });
    const old = word.file.controls().map(({ text }) => text);
    await expect(update).toHaveCount(old.length);
    const around = word.file.textAround();
    await update.last().click();
    await expect(quoted.getByText('Updated in the document. Re-check to confirm.')).toHaveCount(1);
    expect(word.file.controls().map(({ text }) => text)).toEqual([...old.slice(1), NEW]);
    expect(word.file.textAround()).toEqual(around);
  };

  test('FR22 EC3 — with one copy deleted and one pasted since the check, Update changes nothing and shows the copies', async ({ browser }) => {
    test.setTimeout(100_000);
    const opened = await openWithCopies(browser, 'CSR moved copy', paste);
    const { word, quoted, tag } = opened;
    expect(word.file.controls()).toHaveLength(2);
    word.file.removeControl(tag, 1);
    pasteAfter(word, tag, 'Overall, 189 of 244 patients (77.5%) were female.');

    await expectRefused(opened, [1]);

    const next = quoted.getByRole('button', { name: 'Show the next copy' });
    for (const copy of [1, 2]) {
      await next.click();
      await expect(quoted.getByText(`Copy ${copy} of 2 is selected in the document.`)).toBeVisible();
      expect(word.selectedControl).toBe(copy - 1);
    }
    await expectLastUpdated(opened);
  });

  test('FR22 EC3 — copies in table cells are told apart by the cells around them, or not updated', async ({ browser }) => {
    test.setTimeout(100_000);
    const [FIRST, SECOND, THIRD] = ['22, 78', '24, 80', '22, 80'];
    const opened = await openWithCopies(browser, 'CSR cells', (word, tag) => {
      word.file.removeControl(tag, 1);
      for (const cell of [FIRST, SECOND]) pasteAfter(word, tag, cell);
    });
    const { word, tag } = opened;
    word.file.removeControl(tag, 1);
    pasteAfter(word, tag, THIRD);
    await expectRefused(opened, [1, 2]);
    await expectLastUpdated(opened);
  });

  test('FR22 EC3 — copies in two equal paragraphs are not updated once the document changed, until a new check', async ({ browser }) => {
    test.setTimeout(100_000);
    const opened = await openWithCopies(browser, 'CSR equal paragraphs', ({ file }) => {
      for (let more = 0; more < 2; more += 1) file.repeatParagraph(TYPED);
    });
    const { word } = opened;
    word.file.type('1 Synopsis', ' of the study');
    // The first one follows other words, so it is certain; the two behind it read the same.
    await expectRefused(opened, [2, 3]);
    await expectLastUpdated(opened);
  });

  /** Behind the value, the paragraphs read the same for longer than the pane compares. */
  const TAIL = ` of them. ${'The response was judged at each visit by the same reader. '.repeat(5)}`;
  test('FR22 EC3 — when the first of two paragraphs alike is deleted, the other one is not updated in its place', async ({ browser }) => {
    test.setTimeout(100_000);
    const opened = await openWithCopies(browser, 'CSR deleted paragraph', ({ file }) => {
      file.typeBehindControl(TAIL);
      file.repeatParagraph(TYPED);
    });
    opened.word.file.removeParagraph(TYPED);
    expect(opened.word.file.controls()).toHaveLength(1);
    await expectRefused(opened, [1]);
    await expectLastUpdated(opened);
  });

  test('FR22 EC3 — a copy of the paragraph pasted before the checked one is not updated in its place', async ({ browser }) => {
    test.setTimeout(100_000);
    const opened = await openWithCopies(browser, 'CSR pasted paragraph', ({ file }) => file.typeBehindControl(TAIL));
    opened.word.file.repeatParagraph(TYPED, 'before');
    await expectRefused(opened, [1]);
    await expectLastUpdated(opened);
  });

  const statusesIn = async (root: string, word: WordWindow) =>
    (await checkOf(root, word)).items.map(({ text, status }) => [text, status]);

  test('FR21 EC10 — each copy inside the document is checked, and one from another report is not from this document', async ({
    browser,
  }) => {
    test.setTimeout(100_000);
    const own = await openReport(browser, 'CSR copies', TYPED);
    const tag = await insertValue(own.word);
    paste(own.word, tag);
    await own.word.verify();
    await expect(own.quoted.getByText('Up to date: 2')).toBeVisible();
    expect(await statusesIn(own.root, own.word)).toEqual([['45 (36.3)', 'up_to_date'], ['45 (36.3)', 'up_to_date']]);

    const other = await openReport(browser, 'CSR pasted', TYPED);
    paste(other.word, tag);
    await other.word.verify();

    await expect(other.quoted.getByText('Not from this document: it may be copied from another report')).toBeVisible();
    await expect(other.quoted.getByText(/^Up to date/)).toHaveCount(0);
    await expect(other.quoted.getByRole('button', { name: /^Update/ })).toHaveCount(0);
    expect((await checkOf(other.root, other.word)).items).toMatchObject([{ status: 'not_from_document', currentText: null }]);
  });

  test('FR21 EC1 — with tracked changes, a value is read as if they were all accepted', async ({ browser }) => {
    test.setTimeout(100_000);
    const { word, root, pane, quoted } = await openReport(browser, 'CSR tracked', TYPED);
    const tag = await insertValue(word);
    paste(word, tag);
    word.file.replaceTracked(tag, 1, '99 (9.9)', '45 (36.3)');
    word.file.replaceTracked(tag, 2, '45 (36.3)', '44 (35.5)');

    await word.verify();

    await expect(pane.getByText('This document has tracked changes. It was checked as if they were all accepted.')).toBeVisible();
    expect(await statusesIn(root, word)).toEqual([['45 (36.3)', 'up_to_date'], ['44 (35.5)', 'text_edited']]);
    await expect(quoted.getByText('Up to date: 1')).toBeVisible();
    await expect(quoted.getByText('Edited in Word: not what Axiome inserted')).toHaveCount(1);
  });

  test('FR21 EC8 — a source that cannot be read just now leaves the value not checked, and never confirms it', async ({ browser }) => {
    test.skip(!HAS_OBJECT_STORE, OBJECT_STORE_SKIP_REASON);
    test.setTimeout(100_000);
    const { word, root, pane, quoted } = await openReport(browser, 'CSR source unread', ' The arms differed on CRP, p-value ');
    const stored = await choosePValue(word);
    await pane.getByRole('button', { name: `Insert ${stored}, decimals: 3`, exact: true }).click();
    await expect(pane.getByText(/^Inserted in the document/)).toBeVisible();
    const files = await resultFiles(study, run);
    await files.remove();
    try {
      await word.verify();
      await expect(quoted.getByText('The source could not be read just now')).toBeVisible();
      await expect(pane.getByRole('button', { name: /Confirmed by a published decision/ })).toHaveCount(0);
      expect((await checkOf(root, word)).items).toMatchObject([{ status: 'not_checked' }]);
    } finally {
      await files.putBack();
    }
    await word.verify();
    await expect(quoted.getByText('Up to date: 1')).toBeVisible();
  });

  test('FR21 EC11 — the text of a decision that lost its approval stays, and its source is no longer available', async ({ browser }) => {
    test.setTimeout(100_000);
    const { word, pane, quoted } = await openReport(browser, 'CSR withdrawn', TYPED);
    await search(word, 'relief');
    await pane.getByRole('button', { name: 'Insert its description' }).click();
    await expect(pane.getByText(/^Inserted in the document: Relief/)).toBeVisible();
    const inserted = word.file.controls();
    await word.verify();
    await expect(quoted.getByText('Up to date: 1')).toBeVisible();

    await withdrawDecision(study, withdrawn);
    await word.verify();

    await expect(quoted.getByText('The source is no longer available')).toBeVisible();
    expect(word.file.controls()).toEqual(inserted);
  });

  test('AC13 FR12 EC11 — a published decision confirms its number in Word and on the Proof Map, until it is withdrawn', async ({
    browser,
  }) => {
    test.setTimeout(110_000);
    const { word, root, pane, quoted } = await openReport(browser, 'CSR decision', ' The arms differed on CRP, p-value ');
    const stored = await choosePValue(word);
    await pane.getByLabel('Decimals').selectOption('5');
    await pane.getByRole('button', { name: `Insert ${stored}, decimals: 5`, exact: true }).click();
    await expect(pane.getByText(/^Inserted in the document/)).toBeVisible();
    const [value] = word.file.controls();
    // The same number, typed and not quoted, in the sentence before.
    word.file.type(SENTENCE, ` Typed by hand, the p-value of CRP was ${value!.text}.`);

    await word.verify();

    const finding = pane.getByRole('button', { name: /Confirmed by a published decision/ });
    await expect(finding).toHaveCount(1);
    await expect(finding).toContainText(value!.text);
    await finding.click();
    await expect(pane.getByRole('region', { name: 'Findings' })).toContainText('CRP at week 12, published v1');
    const web = await openProofMap(browser, root, word.runId!);
    const numbers = web.getByRole('button', { name: `${value!.text}, Unmatched` });
    await expect(numbers).toHaveCount(2);
    await numbers.first().click();
    await expect(web.getByTestId('decision-behind')).toHaveCount(0);
    await numbers.last().click();
    await expect(web.getByTestId('decision-behind')).toContainText(`Confirmed by a published decision`);
    await web.getByRole('button', { name: /^Values from Axiome/ }).click();
    await expect(web.getByTestId('quoted-value')).toContainText([/Up to date/]);
    await web.context().close();
    const { sources } = await checkOf(root, word);
    expect(sources).toMatchObject([{ kind: 'decision', publications: [{ version: 1 }], contentHash: expect.any(String) }]);

    await unpublishAnalysis(study, run);

    expect((await checkOf(root, word)).items).toMatchObject([{ status: 'up_to_date', isOutdated: true }]);
    await word.verify();
    await expect(quoted.getByText('The source is no longer available')).toBeVisible();
    await expect(pane.getByRole('button', { name: /Confirmed by a published decision/ })).toHaveCount(0);
    expect(word.file.controls()).toEqual([value]);
  });

  test('NFR5 — the check of a report is not given to who cannot open its project', async ({ browser }) => {
    const { word, root } = await openReport(browser, 'CSR outsider', TYPED);
    await word.verify();
    const outsider = await ApiCaller.signIn(study.outsider, study.workspaceId);
    const { status } = await outsider.send('GET', `${root}/verification-runs/${word.runId}/quote-check`);
    expect([403, 404]).toContain(status);
  });

  /** The web app, signed in as the writer, on that verification. */
  const openProofMap = async (browser: Parameters<typeof WordWindow.open>[0], root: string, runId: string) => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await page.goto(`${BASE_URL}/login`);
    await page.locator('input[type="email"]').fill(study.writer.email);
    await page.locator('input[type="password"]').fill(study.writer.password);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
    await page.goto(`${BASE_URL}${root.replace('/report-spaces/', '/reports/')}/proof-map/${runId}`);
    await page.getByTestId('proof-document').waitFor();
    return page;
  };
});
