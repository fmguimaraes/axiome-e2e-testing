import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { BASE_URL } from '../../config/env';
import {
  approveDecision,
  compareGroups,
  draftDecision,
  publishAnalysis,
  unpublishAnalysis,
  type ComparisonRun,
} from './harness/publishedDecision';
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
const DECISION = { label: 'CRP is lower with axiomab', description: 'Median CRP was lower than with placebo.' };

interface QuoteCheck {
  state: string;
  sources: { kind: string; version?: number; publications?: { version: number }[]; contentHash: string | null }[];
  items: { copy: number; status: string; text: string; currentText: string | null; isOutdated: boolean }[];
}

test.describe('AXI-3210 — checking and updating quoted values', { tag: ['@SI-010', '@SI-090', '@SI-091', '@SI-093'] }, () => {
  test.describe.configure({ mode: 'serial' });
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
  const checkOf = (root: string, { runId }: WordWindow) =>
    study.api.expectOk<QuoteCheck>('GET', `${root}/verification-runs/${runId}/quote-check`);

  test('AC12 FR22 — a value a new delivery changed is found with both values, and only the clicked copy is updated', async ({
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

  test('AC13 FR12 EC11 — a published decision confirms its number in Word and on the Proof Map, until it is withdrawn', async ({
    browser,
  }) => {
    test.setTimeout(110_000);
    const { word, root, pane, quoted } = await openReport(browser, 'CSR decision', ' The arms differed on CRP, p-value ');
    const stored = String(run.storedRows[0]!.pValue);
    await search(word, 'crp');
    await pane.getByRole('button', { name: 'Show the results behind it' }).click();
    await pane.getByRole('button', { name: stored, exact: true }).first().click();
    await pane.getByLabel('Decimals').selectOption('5');
    await pane.getByRole('button', { name: `Insert ${stored}`, exact: true }).click();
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
