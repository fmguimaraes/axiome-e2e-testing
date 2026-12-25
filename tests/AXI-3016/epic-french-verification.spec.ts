import { readFileSync } from 'node:fs';
import { expect, test, type Locator } from '@playwright/test';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { FrenchWord, fixture, NEW, OLD, SENTENCE } from './harness/frenchReport';
import type { WordVersion } from './harness/fakeOffice';
import { addApprover, createReport, createStudy, deliverTables, type Study } from './harness/study';
import { WordFile } from './harness/wordFile';

/**
 * AXI-3016 — NFR4, last part: what the pane says in French when a check, a decision on a finding or
 * an update does not go through. Word is the fake one of `harness/fakeOffice.ts`; the server and its
 * refusals are real, unless a comment says that an answer is made up. Every text is compared with
 * the add-in's own catalogue.
 *
 * Set-up: as `AXI-3206-document-link.spec.ts`.
 * Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const REPORT = fixture('report-draft-1.docx');
const FROM_WORD = { 'x-file-name': 'report.docx', 'x-report-origin': 'word' };
/** The first delivery without one of its tables. */
const withoutTable = (name: string) =>
  zipSync(Object.fromEntries(Object.entries(unzipSync(readFileSync(fixture('tables-delivery-1.zip')))).filter(([path]) => !path.includes(name))));

/** A third delivery, where the value changed once more: a delivery of the same tables would be no new one. */
function thirdTables(): Uint8Array {
  const files = unzipSync(readFileSync(fixture('tables-delivery-2.zip')));
  const change = (bytes: Uint8Array) => Buffer.from(Buffer.from(bytes).toString('latin1').replace(NEW, '47 (37.9)'), 'latin1');
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, path.includes('t_14_2_1') ? change(bytes) : bytes])));
}

/** What Word writes for a document with a password: an OLE file with the encrypted package in it. */
const encrypted = () => Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(504), Buffer.from('EncryptedPackage', 'utf16le')]);

/** A .docx whose first part says that it unpacks to 4 GB, as a zip bomb does. */
function expanding(docx: Uint8Array): Uint8Array {
  const bytes = Buffer.from(docx);
  const entry = bytes.indexOf(Buffer.from('504b0102', 'hex'));
  bytes.writeUInt32LE(0xfffffff0, entry + 24);
  return bytes;
}

/** The report with every digit of its text taken out, but for those of one sentence. */
function withoutNumbers(kept?: string): WordFile {
  const parts = unzipSync(readFileSync(REPORT));
  const xml = Buffer.from(parts['word/document.xml']!).toString('utf8');
  const text = xml.replace(/(<w:t(?: [^>]*)?>)([^<]*)/g, (_, open: string, words: string) => open + (words === kept ? words : words.replace(/\d/g, '')));
  return WordFile.of(zipSync({ ...parts, 'word/document.xml': strToU8(text) }));
}

test.describe('AXI-3016 — French texts of the check', { tag: ['@SI-010', '@SI-091', '@SI-093'] }, () => {
  test.describe.configure({ mode: 'default' });
  let study: Study;
  const windows: FrenchWord[] = [];

  test.beforeAll(async () => {
    study = await createStudy();
  });
  test.afterEach(async () => {
    for (const { word } of windows.splice(0)) await word.close();
  });

  const openTied = async (...args: Parameters<typeof FrenchWord.tied>) => {
    const tied = await FrenchWord.tied(...args);
    windows.push(tied.opened);
    await tied.opened.select('picker.delivery').selectOption({ index: 1 });
    return tied;
  };
  const verify = (opened: FrenchWord) => opened.button('verify.action').click();

  test('NFR4 EC4 — a document that Word does not give, or that Axiome cannot read, is explained in French', async ({ browser }) => {
    const { opened, root } = await openTied(browser, study, 'CSR fichier');
    const { word } = opened;

    word.stopsAt = 'file';
    await verify(opened);
    await opened.shows('problem.document-not-given');
    word.recover();

    for (const [handsOver, key] of [
      [encrypted(), 'problem.document-encrypted'],
      [Buffer.from('This is no Word document.'), 'problem.document-unread'],
      [expanding(word.file.bytes()), 'problem.document-too-large'],
    ] as const) {
      word.handsOver = handsOver;
      await verify(opened);
      await opened.shows(key);
    }
    expect(await study.api.expectOk<unknown[]>('GET', `${root}/documents`)).toEqual([]);
  });

  test('NFR4 AC8 FR16 — a document that belongs to another report by now, or to none, is refused in French', async ({ browser }) => {
    const { opened, root } = await openTied(browser, study, 'CSR lien');
    const { file } = opened.word;
    const [own] = file.customXml();
    const other = await study.api.expectOk<{ id: string }>('POST', `${await createReport(study, 'CSR voisin')}/word-link`);

    file.deleteCustomXml(own!);
    await verify(opened);
    await opened.shows('problem.not-linked');

    file.addCustomXml(`<axiome:link xmlns:axiome="urn:axiome:word-link:1" id="${other.id}"/>`);
    await verify(opened);
    await opened.shows('problem.other-report');
    expect(await study.api.expectOk<unknown[]>('GET', `${root}/documents`)).toEqual([]);
  });

  test('NFR4 — a check that is not set up, not answered, not finished or too long is explained in French', async ({ browser }) => {
    test.setTimeout(240_000);
    const { opened } = await openTied(browser, study, 'CSR arrêts');
    const { pane } = opened;
    const context = pane.context();
    const isStart = /\/verification-runs$/;
    const isRun = /\/verification-runs\/[^/]+$/;
    // Made-up answers: the stack under test has a working checker, and other tests use it.
    for (const [errorCode, key] of [
      ['REPORT_VERIFIER_NOT_CONFIGURED', 'problem.not-configured'],
      ['REPORT_VERIFIER_UNAVAILABLE', 'problem.verifier-unavailable'],
    ] as const) {
      await context.route(isStart, (route) =>
        route.request().method() === 'POST' ? route.fulfill({ status: 503, json: { statusCode: 503, errorCode, message: errorCode } }) : route.continue(),
      );
      await verify(opened);
      await opened.shows(key);
      await context.unroute(isStart);
    }

    // A real run, whose state is made up on its way to the pane: it failed, and then it never ends.
    let state: object = { status: 'failed', failureCode: null };
    const alter = async (route: Parameters<Parameters<typeof context.route>[1]>[0]) => {
      if (route.request().method() === 'OPTIONS') return route.continue();
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...((await response.json()) as object), ...state } });
    };
    await context.route(isStart, alter);
    await context.route(isRun, alter);
    await verify(opened);
    await opened.shows('problem.run-failed');

    state = { status: 'running' };
    await pane.clock.install();
    await verify(opened);
    await opened.shows('verify.step.checking');
    const tooLong = pane.getByText(opened.french.of('problem.too-long'));
    // The pane gives up after 20 minutes of its own clock.
    await expect(async () => {
      for (let turn = 0; turn < 10; turn += 1) await pane.clock.runFor(5_000);
      expect(await tooLong.isVisible()).toBe(true);
    }).toPass({ timeout: 150_000, intervals: [0] });
    await opened.shows('problem.too-long');
  });

  test('NFR4 NFR2 — being offline, before a check and with its results, is said in French', async ({ browser }) => {
    test.setTimeout(150_000);
    const { opened } = await openTied(browser, study, 'CSR hors ligne');
    const { pane, word } = opened;
    await pane.context().setOffline(true);
    await opened.shows('verify.offline');
    await opened.search('acr50 axiomab');
    await opened.shows('error.network');
    await pane.context().setOffline(false);
    await word.verify();
    await pane.context().setOffline(true);
    await opened.shows('verify.offlineResults');
  });

  test('NFR4 AC5 EC3 — a finding that is not found in Word, and an acceptance without a reason, are explained in French', async ({ browser }) => {
    test.setTimeout(150_000);
    const { opened } = await openTied(browser, study, 'CSR constats');
    const { pane, word } = opened;
    await word.verify();
    const findings = pane.getByRole('region', { name: opened.french.of('findings.title'), exact: true });
    const [finding] = await openFindings(findings);
    await finding!.click();
    await pane.getByRole('button', { name: opened.french.of('accept.action'), exact: true }).click();
    await opened.shows('accept.required');

    word.stopsAt = 'paragraphs';
    await opened.button('jump.again').click();
    await opened.shows('jump.failed');
    word.recover();
    const text = word.file.paragraphs();
    for (const paragraph of text) if (/\d/.test(paragraph)) word.file.removeParagraph(paragraph);
    await opened.button('jump.again').click();
    await opened.shows('jump.not-found');

    const { opened: blind } = await openTied(browser, study, 'CSR phrase', undefined, { findsNothing: true });
    await blind.word.verify();
    await blind.pane.locator('button[aria-expanded]').filter({ hasText: '63.1' }).click();
    await blind.shows('jump.paragraph');
  });

  test('NFR4 — a number whose table is missing, or cannot be read, is explained in French', async ({ browser }) => {
    test.setTimeout(150_000);
    const root = await createReport(study, 'CSR table absente');
    await deliverTables(study, root, withoutTable('t_14_1_1'));
    const opened = await FrenchWord.open(browser, study.writer);
    windows.push(opened);
    await opened.word.tieTo(study, 'CSR table absente');
    await opened.word.verify();
    // "Of the 244 randomised patients, 205 (84.0%) completed the study … (Table 14.1.1)."
    const row = () => opened.pane.locator('button[aria-expanded]').filter({ hasText: '205' });
    await row().click();
    await opened.shows('finding.noSource', 'reason.cited_table_missing');

    // The reason is made up on its way to the pane: every cell of the tables under test can be read.
    const isClaims = /\/claims(\?.*)?$/;
    for (const reason of ['unread_cell', 'unparsed_table', 'in_text_cell_unread']) {
      await opened.pane.context().route(isClaims, async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replaceAll('"cited_table_missing"', `"${reason}"`) });
      });
      await opened.word.verify();
      if ((await row().getAttribute('aria-expanded')) === 'false') await row().click();
      await opened.shows(`reason.${reason}`);
      await opened.pane.context().unroute(isClaims);
    }
  });

  test('NFR4 AC6 — a finding decided by someone else, tables read again and an older check are explained in French', async ({ browser }) => {
    test.setTimeout(240_000);
    const approver = await addApprover(study);
    const { opened, root, deliveryIds } = await openTied(browser, study, 'CSR décisions');
    const { pane, word } = opened;
    await word.verify();
    const accept = async (number: string) => {
      const findings = pane.getByRole('region', { name: opened.french.of('findings.title'), exact: true });
      await findings.locator('button[aria-expanded]').filter({ hasText: number }).click();
      await pane.getByLabel(opened.french.of('accept.label')).fill('Écart connu.');
      await opened.button('accept.action').click();
    };
    const isDecision = /\/decisions$/;

    // Meanwhile somebody else points the number at the cell that does hold it, so it is no finding any more.
    const { values } = await study.api.expectOk<{ values: { tableId: string; cellId: string; text: string }[] }>(
      'POST',
      `/word-documents/${linkOf(word.file)}/table-values`,
      { words: 'headache' },
    );
    const cell = values.find(({ text }) => text === '13 (10.9)')!;
    const decide = { kind: 'reassign', tableRowId: cell.tableId, cellId: cell.cellId };
    let reassigned: { status?: string } | null = null;
    await pane.context().route(isDecision, async (route) => {
      if (route.request().method() === 'POST') {
        const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
        reassigned = await approver.expectOk<{ status?: string }>('POST', path, decide);
      }
      await route.continue();
    });
    await accept('10.9');
    await opened.shows('problem.decided-elsewhere');
    expect(reassigned).toMatchObject({ status: 'verified' });
    await pane.context().unroute(isDecision);

    // A made-up answer: the server gives it only to a reassignment, which the pane does not offer.
    await pane.context().route(isDecision, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 409, json: { statusCode: 409, errorCode: 'REPORT_DELIVERY_CHANGED', message: 'Read again' } })
        : route.continue(),
    );
    await accept('63.1');
    await opened.shows('problem.delivery-changed');
    await pane.context().unroute(isDecision);

    word.file.type('1 Synopsis', ' (revised)');
    const sent = await study.api.expectOk<{ id?: string; document?: { id: string } }>('POST', `${root}/documents`, word.file.bytes(), FROM_WORD);
    const documentId = sent.document?.id ?? sent.id!;
    const read = async () => (await study.api.expectOk<{ ingestionStatus: string }>('GET', `${root}/documents/${documentId}`)).ingestionStatus;
    await expect.poll(read, { timeout: 60_000 }).toBe('ingested');
    const newer = await study.api.expectOk<{ id: string }>('POST', `${root}/verification-runs`, { documentId, deliveryId: deliveryIds[0] });
    const state = async () => (await study.api.expectOk<{ status: string }>('GET', `${root}/verification-runs/${newer.id}`)).status;
    await expect.poll(state, { timeout: 90_000 }).toBe('completed');
    await accept('88.1');
    await opened.shows('problem.superseded');
  });

  test('NFR4 — a report without any number, or without a finding, and filters that leave none are said in French', async ({ browser }) => {
    test.setTimeout(180_000);
    const root = await createReport(study, 'CSR sans nombre');
    await deliverTables(study, root, fixture('tables-delivery-1.zip'));
    const opened = await FrenchWord.open(browser, study.writer, withoutNumbers());
    windows.push(opened);
    await opened.word.tieTo(study, 'CSR sans nombre');
    await opened.word.verify();
    await opened.shows('results.nothing');

    const sound = await createReport(study, 'CSR sans constat');
    await deliverTables(study, sound, fixture('tables-delivery-1.zip'));
    const agreeing = await FrenchWord.open(browser, study.writer, withoutNumbers(SENTENCE));
    windows.push(agreeing);
    await agreeing.word.tieTo(study, 'CSR sans constat');
    await agreeing.word.verify();
    await agreeing.shows('findings.none');

    const { opened: usual } = await openTied(browser, study, 'CSR filtres');
    await usual.word.verify();
    const status = usual.select('filter.status');
    const total = async () => usual.pane.getByRole('region', { name: usual.french.of('findings.title'), exact: true }).locator('button[aria-expanded]').count();
    // The report has one number without a source: once it is accepted, hiding what is settled leaves none.
    await status.selectOption('unmatched');
    await expect.poll(total).toBe(1);
    await usual.pane.locator('button[aria-expanded]').filter({ hasText: '2.91' }).click();
    await usual.pane.getByLabel(usual.french.of('accept.label')).fill('Écart connu.');
    await usual.button('accept.action').click();
    await usual.shows('decision.accept');
    await usual.pane.getByRole('checkbox', { name: usual.french.of('filter.hidesSettled') }).check();
    await usual.shows('findings.noneShown');
  });

  test.describe('update of a quoted value', () => {
    /** A quoted value that the second delivery changed, checked and ready to be updated. */
    const openChanged = async (browser: Parameters<typeof FrenchWord.tied>[0], name: string, version: Partial<WordVersion> = {}, edit?: (opened: FrenchWord, tag: string) => void) => {
      const { opened, root } = await openTied(browser, study, name, ['tables-delivery-1.zip'], version);
      const tag = await opened.insertValue();
      edit?.(opened, tag);
      await deliverTables(study, root, fixture('tables-delivery-2.zip'));
      await opened.reopen(study.writer);
      await opened.word.verify();
      return { opened, root, tag, update: opened.button('quotes.update', { text: NEW }) };
    };

    test('NFR4 AC12 FR22 EC2 EC3 — an update that Word refuses, breaks off or cannot place is explained in French', async ({ browser }) => {
      test.setTimeout(180_000);
      const { opened, tag, update } = await openChanged(browser, 'CSR mise à jour');
      const { word } = opened;
      word.file.isProtected = true;
      await update.click();
      await opened.shows('problem.insert.update-refused');
      word.file.isProtected = false;

      word.stopsAt = 'replaceInControl';
      await update.click();
      await opened.shows('problem.insert.left-partly');
      word.recover();

      word.file.replaceInControl(tag, 1, '45 (36%)');
      await update.click();
      await opened.shows('problem.insert.text-changed');

      word.file.replaceInControl(tag, 1, OLD);
      word.file.type('1 Synopsis', ' Copy: ');
      word.file.putCursorAfter(' Copy: ');
      word.file.insertControl(tag, 'copy', OLD);
      word.file.removeControl(tag, 2);
      await update.click();
      await opened.shows('problem.insert.copy-unknown');
      await opened.button('quotes.nextCopy').click();
      await opened.shows(['quotes.copyShown', { copy: 1, copies: 1 }]);
      word.file.removeControl(tag, 1);
      await opened.button('quotes.nextCopy').click();
      await opened.shows('quotes.noCopy');
    });

    test('NFR4 FR22 EC1 — a Word that counts other copies than the check is explained in French', async ({ browser }) => {
      test.setTimeout(150_000);
      const { opened, update } = await openChanged(browser, 'CSR suivi', { wordApi: 3 }, ({ word }, tag) =>
        word.file.replaceTracked(tag, 1, '99 (9.9)', OLD),
      );
      await update.click();
      await opened.shows('problem.insert.copy-uncounted');
    });

    test('NFR4 EC10 EC11 — a source that changed again, or is gone, is explained in French', async ({ browser }) => {
      test.setTimeout(180_000);
      const { opened, root, update } = await openChanged(browser, 'CSR source');
      await deliverTables(study, root, thirdTables());
      await update.click();
      await opened.shows('problem.source-changed-again');

      await deliverTables(study, root, withoutTable('t_14_2_1'));
      await update.click();
      await opened.shows('problem.source-unavailable');
      expect(opened.word.file.controls().map(({ text }) => text)).toEqual([OLD]);
      await opened.reopen(study.writer);
      await opened.word.verify();
      await opened.shows('quotes.status.source_unavailable');
    });
  });
});

/** The link that the document carries. */
const linkOf = (file: WordFile): string => /id="([^"]+)"/.exec(file.customXml()[0]!)![1]!;

/** The findings nobody decided on yet, closed, in the order of the pane. */
async function openFindings(findings: Locator) {
  const rows = findings.locator('button[aria-expanded]');
  await expect(rows.nth(2)).toBeVisible();
  return rows.all();
}
