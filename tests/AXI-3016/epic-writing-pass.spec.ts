import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { createReport, createStudy, deliverTables, type Study } from './harness/study';
import { WordFile } from './harness/wordFile';
import { WordWindow } from './harness/wordWindow';

/**
 * Epic AXI-3016 — the writing stories in one pass (tie, search, insert, check, update), with a Word
 * in French: what the pane says, what it sends as usage events, and what it leaves on the machine.
 * Set-up: as `AXI-3207-table-search.spec.ts`. Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
const SENTENCE = 'A total of 244 patients were randomised, 124 to the Axiomab 100 mg arm and 120 to the placebo arm.';
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const WRITING_EVENTS = ['word_document_linked', 'word_source_searched', 'word_value_inserted', 'word_value_updated'];
/** Words of the English pane that no French text, and no label of the tables, has. */
const ENGLISH = /\b(the|this|your|insert|update|search|check|choose|show|signed|found|checked)\b/i;

test.describe('AXI-3016 — writing in a French Word', { tag: ['@SI-010', '@SI-091', '@SI-093'] }, () => {
  test.describe.configure({ mode: 'serial' });
  let study: Study;
  let word: WordWindow;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    study = await createStudy();
  });
  test.afterAll(() => word?.close());

  test('NFR4 AC11 AC12 — tying, searching, inserting, checking and updating are all in French', async ({ browser }) => {
    test.setTimeout(120_000);
    const root = await createReport(study, 'CSR FR');
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-1.zip'));
    word = await WordWindow.open(browser, WordFile.open(join(FIXTURES, 'report-draft-1.docx')), study.writer, { language: 'fr-FR' });
    const { pane, file } = word;
    const isFrench = async () => expect(await pane.locator('body').innerText()).not.toMatch(ENGLISH);
    await expect(pane.getByRole('combobox', { name: 'Projet' })).toBeVisible();
    await isFrench();
    await word.tieTo(study, 'CSR FR');
    await expect(pane.getByText(`Ce document est le rapport CSR FR, projet ${study.projectName}.`)).toBeVisible();

    file.putCursorAfter(SENTENCE);
    await pane.getByRole('searchbox', { name: 'Trouver quoi citer' }).fill('acr50 axiomab');
    await pane.getByRole('button', { name: 'Rechercher' }).click();
    await expect(pane.getByText('Résultats dans la livraison de tableaux v1 : 1.')).toBeVisible();
    await expect(pane.getByText('Aucune décision publiée de ce projet ne correspond à ces mots.')).toBeVisible();
    await isFrench();
    await pane.getByRole('button', { name: 'Insérer 45 (36.3)', exact: true }).click();
    await expect(pane.getByText('Inséré dans le document : 45 (36.3)')).toBeVisible();
    await isFrench();

    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-2.zip'));
    await pane.reload();
    await word.signIn(study.writer);
    await word.verify();
    const quoted = pane.getByRole('region', { name: 'Valeurs d’Axiome dans ce document' });
    await expect(quoted.getByText('La source a changé', { exact: true })).toBeVisible();
    await quoted.getByRole('button', { name: 'Mettre à jour : 46 (37.1)' }).click();
    await expect(quoted.getByText('Mis à jour dans le document. Revérifiez pour confirmer.')).toBeVisible();
    expect(file.controls().map(({ text }) => text)).toEqual(['46 (37.1)']);
  });

  test('FR24 — the usage events of that pass hold ids, kinds and counts, and no word or number of the work', async () => {
    const names = () => word.events.map(({ event }) => event);
    for (const name of WRITING_EVENTS) await expect.poll(names).toContain(name);
    const isAllowed = ([key, value]: [string, unknown]) =>
      key === 'result_count' ? Number.isInteger(value) : ['tables', 'decisions'].includes(value as string) || ID.test(value as string);
    const others = word.events.flatMap(({ event, props }) =>
      Object.entries(props).filter((prop) => !isAllowed(prop)).map((prop) => [event, ...prop]),
    );
    expect(others).toEqual([]);
    const sent = JSON.stringify(word.events).toLowerCase();
    for (const secret of ['acr50', 'axiomab', '36.3', '37.1', 'csr fr', '.docx', '.zip', study.projectName, study.writer.email])
      expect(sent).not.toContain(secret.toLowerCase());
    for (const status of word.eventAnswers) expect(status).toBeLessThan(300);
  });

  test('NFR2 — nothing of the document, the search or the values stays in the browser', async () => {
    const kept = await word.pane.evaluate(async () => ({
      local: { ...localStorage },
      session: { ...sessionStorage },
      databases: (await indexedDB.databases()).map(({ name }) => name),
      caches: await caches.keys(),
      cookies: document.cookie,
    }));
    expect(kept).toEqual({ local: {}, session: {}, databases: [], caches: [], cookies: '' });
  });
});
