import { expect, test, type Browser } from '@playwright/test';
import { FrenchWord, fixture, SENTENCE } from './harness/frenchReport';
import { HAS_OBJECT_STORE, OBJECT_STORE_SKIP_REASON, storedFiles } from './harness/objectStore';
import {
  addReader,
  administrator,
  createReport,
  createSecondProject,
  createStudy,
  type Person,
  type Study,
} from './harness/study';
import { WordFile } from './harness/wordFile';

/**
 * AXI-3016 — NFR4, second part: what the pane says in French when there is nothing to choose, no
 * access, a report that has its document already, or nothing found. Every situation is a real one,
 * answered by the real server, and every text is compared with the add-in's own catalogue.
 *
 * Set-up: as `AXI-3206-document-link.spec.ts`, plus the file store for the deliveries that cannot be
 * read. Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
test.describe('AXI-3016 — French texts of link and search', { tag: ['@SI-010', '@SI-091', '@SI-093'] }, () => {
  test.describe.configure({ mode: 'default' });
  let study: Study;
  const windows: FrenchWord[] = [];

  test.beforeAll(async () => {
    study = await createStudy();
  });
  test.afterEach(async () => {
    for (const { word } of windows.splice(0)) await word.close();
  });

  const open = async (browser: Browser, person: Person, file?: WordFile) => {
    const opened = await FrenchWord.open(browser, person, file);
    windows.push(opened);
    return opened;
  };
  const openTied = async (...args: Parameters<typeof FrenchWord.tied>) => {
    const tied = await FrenchWord.tied(...args);
    windows.push(tied.opened);
    return tied;
  };

  test('NFR4 — no project, no report space, no delivery and nothing to search are said in French', async ({ browser }) => {
    const nobody = await open(browser, study.outsider);
    await nobody.shows('picker.project.empty');

    const empty = await createSecondProject(study);
    const writer = await open(browser, study.writer);
    await writer.select('picker.project').selectOption({ label: empty.projectName });
    await writer.shows('picker.study.empty');

    const { opened } = await openTied(browser, study, 'CSR sans tables', []);
    await opened.shows('picker.delivery.empty');
    await opened.search('acr50 axiomab');
    await opened.shows('search.noDelivery', 'search.noDecision');
  });

  test('NFR4 NFR5 — a project that is gone, a write that is not allowed and a report of others are refused in French', async ({ browser }) => {
    const gone = await createSecondProject(study, `Gone ${study.projectName}`);
    const writer = await open(browser, study.writer);
    await expect(writer.select('picker.project').getByRole('option', { name: gone.projectName })).toBeAttached();
    await (await administrator(study)).expectOk('DELETE', `/projects/${gone.projectId}`);
    await writer.select('picker.project').selectOption({ label: gone.projectName });
    await writer.shows('error.not-found');

    const root = await createReport(study, 'CSR lecture');
    const reader = await open(browser, await addReader(study));
    await reader.word.tieTo(study, 'CSR lecture');
    await reader.shows('error.forbidden');
    expect(reader.word.file.customXml()).toEqual([]);

    const { id } = await study.api.expectOk<{ id: string }>('POST', `${root}/word-link`);
    const file = WordFile.open(fixture('report-draft-1.docx'));
    file.addCustomXml(`<axiome:link xmlns:axiome="urn:axiome:word-link:1" id="${id}"/>`);
    const outsider = await open(browser, study.outsider, file);
    await outsider.shows('link.unavailable');
  });

  test('NFR4 AC8 EC6 — a report that has its document, and a link that is in use, are explained in French', async ({ browser }) => {
    const { opened: first, root } = await openTied(browser, study, 'CSR pris', []);
    const second = await open(browser, study.writer);
    await second.word.tieTo(study, 'CSR pris');
    await second.shows(['link.taken', { study: 'CSR pris' }], 'link.otherwise');

    // Meanwhile the first document is received: neither pane knows yet.
    await study.api.expectOk('POST', `${root}/documents`, first.word.file.bytes(), { 'x-file-name': 'report.docx', 'x-report-origin': 'word' });
    await second.button('link.replaceUnused').click();
    await second.shows('problem.other-link-in-use');
    await first.button('link.undo').click();
    await first.shows('problem.link-in-use');
    expect(first.word.file.customXml()).toHaveLength(1);
  });

  test('NFR4 FR17 FR23 — a search without words, with too many or without a result, and no tag, are said in French', async ({ browser }) => {
    const { opened } = await openTied(browser, study, 'CSR recherche');
    await opened.search('!!!');
    await opened.shows('problem.no-search-word');
    await opened.search('a b c d e f g h i j k l m n o');
    await opened.shows('problem.too-many-search-words');
    await opened.search('acr50 licorne');
    await opened.shows(['search.nothing', { version: 1 }], 'search.noDecision');

    // The state is made up on its way to the pane: the real one lasts for a few moments only.
    const isList = /\/deliveries(\?.*)?$/;
    await opened.pane.context().route(isList, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replaceAll('"ingested"', '"ingesting"') });
    });
    await opened.reopen(study.writer);
    await opened.shows('delivery.status.ingesting');
    await opened.pane.context().unroute(isList);
    await opened.reopen(study.writer);

    await opened.button('tags.list').click();
    await opened.shows('tags.none');
    opened.word.file.putCursorAfter(SENTENCE);
    await opened.button('origin.show').click();
    await opened.shows('origin.none');
  });

  test('NFR4 EC7 — a delivery that is being read, or cannot be, is named in French, also when it is checked', async ({ browser }) => {
    test.skip(!HAS_OBJECT_STORE, OBJECT_STORE_SKIP_REASON);
    test.setTimeout(180_000);
    const { opened, root, deliveryIds } = await openTied(browser, study, 'CSR illisible', ['tables-delivery-1.zip', 'tables-delivery-2.zip']);
    const newest = deliveryIds.at(-1)!;
    const files = await storedFiles(study.workspaceId, (key) => key.includes(`/deliveries/${newest}/files/`));
    const readAgain = async (status: string) => {
      await study.api.expectOk('POST', `${root}/deliveries/${newest}/ingest`);
      const now = async () => (await study.api.expectOk<{ ingestionStatus: string }>('GET', `${root}/deliveries/${newest}`)).ingestionStatus;
      await expect.poll(now, { timeout: 30_000 }).toBe(status);
    };
    const choose = () => opened.select('picker.delivery').selectOption({ index: 1 });
    await choose();

    // Its files are missing: Axiome tries again later, and the pane still believes that it was read.
    await files.remove();
    await readAgain('registered');
    await opened.button('verify.action').click();
    await opened.shows('problem.not-read');
    await opened.search('acr50 axiomab');
    await opened.shows(['search.skipped.being_read', { version: 2 }]);
    await opened.reopen(study.writer);
    await opened.shows('delivery.status.registered');

    await files.alter();
    await readAgain('failed');
    await opened.search('acr50 axiomab');
    await opened.shows(['search.skipped.failed', { version: 2 }]);
    await opened.reopen(study.writer);
    await opened.shows('delivery.status.failed');
    await choose();
    await opened.button('verify.action').click();
    await opened.shows('problem.delivery-unread');
  });
});
