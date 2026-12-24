import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { ApiCaller, createReport, createStudy, deliverTables, type Study } from './harness/study';
import { WordFile } from './harness/wordFile';
import { WordWindow } from './harness/wordWindow';

/**
 * AXI-3207 (epic AXI-3016) — finding a table value to quote, from Word. Set-up: as
 * `AXI-3206-document-link.spec.ts`. Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
const REPORT = join(FIXTURES, 'report-draft-1.docx');

test.describe('AXI-3207 — search of the newest tables', { tag: ['@SI-010', '@SI-091', '@SI-093'] }, () => {
  let study: Study;
  const windows: WordWindow[] = [];

  test.beforeAll(async () => {
    study = await createStudy();
  });
  test.afterEach(async () => {
    for (const word of windows.splice(0)) await word.close();
  });

  const openTied = async (browser: Parameters<typeof WordWindow.open>[0], report: string) => {
    const word = await WordWindow.open(browser, WordFile.open(REPORT), study.writer);
    windows.push(word);
    await word.tieTo(study, report);
    return word;
  };
  const searchFor = async ({ pane }: WordWindow, words: string) => {
    await pane.getByRole('searchbox', { name: 'Find something to quote' }).fill(words);
    await pane.getByRole('button', { name: 'Search' }).click();
    return pane.getByRole('region', { name: 'Find something to quote' });
  };

  test('AC9 FR17 — words of a row and a column give that one cell of the newest delivery, as printed', async ({ browser }) => {
    test.setTimeout(120_000);
    const root = await createReport(study, 'CSR search');
    const word = await openTied(browser, 'CSR search');
    const found = await searchFor(word, 'acr50 axiomab');
    await expect(found.getByText('There is no table delivery to search.')).toBeVisible();

    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-1.zip'));
    await searchFor(word, 'acr50 axiomab');
    await expect(found.getByRole('listitem')).toHaveCount(1);
    await expect(found.getByRole('listitem')).toContainText('45 (36.3)');

    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-2.zip'));
    await searchFor(word, 'AXIOMAB acr50');
    await expect(found.getByText('1 found in table delivery v2.')).toBeVisible();
    const [cell] = await found.getByRole('listitem').all();
    for (const text of ['46 (37.1)', 'ACR50 responders, n (%)', 'Axiomab 100 mg (N=124)', 'Table 14.2.1', 'Full Analysis Set'])
      await expect(cell!).toContainText(text);

    await searchFor(word, 'acr50 unicorn');
    await expect(found.getByText(/^Nothing found in table delivery v2/)).toBeVisible();
    await expect(found.getByRole('listitem')).toHaveCount(0);
  });

  test('NFR6 — a word that fits many cells gives the first 50 and says that there are more', async ({ browser }) => {
    const root = await createReport(study, 'CSR many');
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-1.zip'));
    const word = await openTied(browser, 'CSR many');

    const found = await searchFor(word, '14.');

    await expect(found.getByRole('listitem')).toHaveCount(50);
    await expect(found.getByText('There are more. Add a word to narrow the search.')).toBeVisible();
  });

  test('AC8 NFR5 — a person who cannot open the project finds nothing through its link', async () => {
    const root = await createReport(study, 'CSR closed');
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-1.zip'));
    const link = await study.api.expectOk<{ id: string }>('POST', `${root}/word-link`);
    const outsider = await ApiCaller.signIn(study.outsider);
    const search = (id: string) =>
      outsider.send<{ errorCode: string }>('POST', `/word-documents/${id}/table-values`, { words: 'acr50' });

    for (const id of [link.id, '0b7e0000-0000-4000-8000-000000000001']) {
      const { status, body } = await search(id);
      expect([status, body.errorCode]).toEqual([404, 'WORD_LINK_NOT_FOUND']);
    }
  });
});
