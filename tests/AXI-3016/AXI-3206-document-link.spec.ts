import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { ApiCaller, createReport, createStudy, deliverTables, type Person, type Study } from './harness/study';
import { WordFile } from './harness/wordFile';
import { WordWindow } from './harness/wordWindow';

/**
 * AXI-3206 (epic AXI-3016) — a Word document belongs to one project's report. The real pane, its
 * sign-in window, the gateway and the verifier; only Word itself is replaced (`harness/fakeOffice.ts`).
 * Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 *
 * Needs the add-in's development server (`npm run dev` in axiome-word-addin, or WORD_ADDIN_URL),
 * CORS_ORIGINS of the gateway with that address, REPORT_VERIFICATION_ENABLED=true, a unit host,
 * and a platform administrator (E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD).
 */
const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
const REPORT = join(FIXTURES, 'report-draft-1.docx');
const FROM_WORD = { 'x-file-name': 'report.docx', 'x-report-origin': 'word' };
const FROM_WEB = { 'x-file-name': 'report.docx' };

type Refusal = { errorCode: string };

test.describe('AXI-3206 — a document tied to one report', { tag: ['@SI-010', '@SI-091', '@SI-093'] }, () => {
  let study: Study;
  const windows: WordWindow[] = [];

  test.beforeAll(async () => {
    study = await createStudy();
  });
  test.afterEach(async () => {
    for (const word of windows.splice(0)) await word.close();
  });

  const openWord = async (browser: Parameters<typeof WordWindow.open>[0], file: WordFile, person: Person) => {
    const word = await WordWindow.open(browser, file, person);
    windows.push(word);
    return word;
  };
  const isTiedTo = (name: string) => `This document is the report ${name}, project ${study.projectName}.`;

  test('AC8 FR15 EC5 — a tied document is checked, and a copy of it reopens on its project and is its next version', async ({ browser }) => {
    test.setTimeout(120_000);
    const root = await createReport(study, 'CSR one');
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-1.zip'));
    const word = await openWord(browser, WordFile.open(REPORT), study.writer);
    await expect(word.pane.getByLabel('Table delivery')).toHaveCount(0);

    await word.tieTo(study, 'CSR one');
    await expect(word.pane.getByText(isTiedTo('CSR one'))).toBeVisible();
    await expect(word.pane.getByText(/^Save the document/)).toBeVisible();
    expect(word.file.customXml()).toHaveLength(1);
    await word.pane.getByLabel('Table delivery').selectOption({ index: 1 });
    await word.pane.getByRole('button', { name: 'Verify' }).click();
    const results = word.pane.getByRole('region', { name: 'Results' });
    await expect(results).toContainText('report version 1 against delivery version 1', { timeout: 90_000 });

    const again = await openWord(browser, word.file.copy(), study.writer);
    await expect(again.pane.getByText(isTiedTo('CSR one'))).toBeVisible();
    await expect(again.pane.getByLabel('Table delivery')).toBeVisible();
    await expect(again.pane.getByLabel('Project')).toHaveCount(0);
    await expect(again.pane.getByRole('button', { name: /Untie/ })).toHaveCount(0);
    again.file.type('1 Synopsis', ' (revised)');
    await again.verify();
    await expect(again.pane.getByRole('region', { name: 'Results' })).toContainText('report version 2 against delivery version 1');
  });

  test('AC8 FR16 — a tied document is refused by every other report, from Word and from the web app', async ({ browser }) => {
    const [own, other] = [await createReport(study, 'CSR two'), await createReport(study, 'CSR three')];
    const word = await openWord(browser, WordFile.open(REPORT), study.writer);
    await word.tieTo(study, 'CSR two');
    await expect(word.pane.getByText(isTiedTo('CSR two'))).toBeVisible();
    const send = (root: string, file: WordFile, headers: Record<string, string>) =>
      study.api.send<Refusal>('POST', `${root}/documents`, file.bytes(), headers);

    for (const headers of [FROM_WORD, FROM_WEB]) {
      const refused = await send(other, word.file, headers);
      expect([refused.status, refused.body.errorCode]).toEqual([422, 'REPORT_UPLOAD_OTHER_REPORT']);
    }
    const untied = await send(own, WordFile.open(REPORT), FROM_WORD);
    expect([untied.status, untied.body.errorCode]).toEqual([422, 'REPORT_UPLOAD_NOT_LINKED']);
    expect((await send(own, word.file, FROM_WORD)).status).toBe(201);
    expect(await study.api.expectOk<unknown[]>('GET', `${other}/documents`)).toHaveLength(0);
  });

  test('NFR5 FR16 — a person without access to the project gets the answer of an unknown link', async ({ browser }) => {
    const root = await createReport(study, 'CSR four');
    const link = await study.api.expectOk<{ id: string }>('POST', `${root}/word-link`);
    const outsider = await ApiCaller.signIn(study.outsider);
    const ask = (id: string) => outsider.send<Refusal & { message: string }>('GET', `/word-documents/${id}`);

    const [hidden, unknown, noId] = [await ask(link.id), await ask('0b7e0000-0000-4000-8000-000000000001'), await ask('x')];
    for (const { status, body } of [hidden, unknown, noId])
      expect([status, body.errorCode, body.message]).toEqual([404, 'WORD_LINK_NOT_FOUND', unknown.body.message]);

    const file = WordFile.open(REPORT);
    file.addCustomXml(`<axiome:link xmlns:axiome="urn:axiome:word-link:1" id="${link.id}"/>`);
    const word = await openWord(browser, file, study.outsider);
    await expect(word.pane.getByRole('alert')).toContainText('belongs to a report that you cannot open');
    await expect(word.pane.getByLabel('Project')).toHaveCount(0);
  });

  test('AC8 EC6 FR15 — a second document of a report is a question to the writer, and an unused link can be undone', async ({ browser }) => {
    await createReport(study, 'CSR five');
    const first = await openWord(browser, WordFile.open(REPORT), study.writer);
    await first.tieTo(study, 'CSR five');
    await expect(first.pane.getByText(isTiedTo('CSR five'))).toBeVisible();
    const second = await openWord(browser, WordFile.open(REPORT), study.writer);
    await second.tieTo(study, 'CSR five');
    await expect(second.pane.getByRole('alert')).toContainText('CSR five already has its Word document.');
    expect(second.file.customXml()).toHaveLength(0);

    await second.pane.getByRole('button', { name: 'Yes, this file continues that report' }).click();
    await expect(second.pane.getByText(isTiedTo('CSR five'))).toBeVisible();
    expect(second.file.customXml()).toEqual(first.file.customXml());

    await first.pane.getByRole('button', { name: /Untie the document/ }).click();
    await expect(first.pane.getByLabel('Project')).toBeVisible();
    expect(first.file.customXml()).toHaveLength(0);
    const stale = await openWord(browser, second.file.copy(), study.writer);
    await expect(stale.pane.getByLabel('Project')).toBeVisible();
  });

  test('FR15 EC6 — a document that was never used gives way to the new one, and one that was checked does not', async ({ browser }) => {
    test.setTimeout(90_000);
    const root = await createReport(study, 'CSR six');
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-1.zip'));
    const unused = await openWord(browser, WordFile.open(REPORT), study.writer);
    await unused.tieTo(study, 'CSR six');
    await expect(unused.pane.getByText(isTiedTo('CSR six'))).toBeVisible();
    const second = await openWord(browser, WordFile.open(REPORT), study.writer);
    await second.tieTo(study, 'CSR six');
    const replace = 'That document was never used: replace it with this one';

    await second.pane.getByRole('button', { name: replace }).click();

    await expect(second.pane.getByText(isTiedTo('CSR six'))).toBeVisible();
    expect(second.file.customXml()).not.toEqual(unused.file.customXml());
    await second.verify();
    const third = await openWord(browser, WordFile.open(REPORT), study.writer);
    await third.tieTo(study, 'CSR six');
    await expect(third.pane.getByRole('button', { name: 'Yes, this file continues that report' })).toBeVisible();
    await expect(third.pane.getByRole('button', { name: replace })).toHaveCount(0);
  });
});
