import { expect, test } from '@playwright/test';
import { FrenchWord, fixture, NEW, OLD, SENTENCE } from './harness/frenchReport';
import { HAS_OBJECT_STORE, OBJECT_STORE_SKIP_REASON } from './harness/objectStore';
import {
  approveDecision,
  citeResult,
  compareGroups,
  draftDecision,
  draftDecisionOn,
  publishAnalysis,
  resultFiles,
  unpublishAnalysis,
  type ComparisonRun,
} from './harness/publishedDecision';
import { createStudy, deliverTables, type Study } from './harness/study';

/**
 * AXI-3016 — NFR4, third part: what the pane says in French when a value or a decision cannot be put
 * in the document. Word is the fake one of `harness/fakeOffice.ts`, so a refusal of Word is made
 * there; the server and its refusals are real, unless a comment says otherwise. Every text is
 * compared with the add-in's own catalogue.
 *
 * Set-up: as `AXI-3208-published-decisions.spec.ts`.
 * Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const TAG = '[[acr50 axiomab]]';
const DECISION = { label: 'CRP sous axiomab', description: 'La CRP médiane était plus basse sous axiomab.' };
const BARE = { label: 'Avis sans tableau', description: 'Cette décision ne cite aucun tableau de résultats.' };

test.describe('AXI-3016 — French texts of insertion', { tag: ['@SI-010', '@SI-016', '@SI-091', '@SI-093'] }, () => {
  test.describe.configure({ mode: 'default' });
  let study: Study;
  let run: ComparisonRun;
  const windows: FrenchWord[] = [];

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    study = await createStudy();
    run = await compareGroups(study, fixture('crp.csv'), 'CRP semaine 12');
    const decision = await draftDecision(study, run, DECISION);
    await approveDecision(study, decision);
    await publishAnalysis(study, run, [decision]);
  });
  test.afterEach(async () => {
    for (const { word } of windows.splice(0)) await word.close();
  });

  const openTied = async (...args: Parameters<typeof FrenchWord.tied>) => {
    const tied = await FrenchWord.tied(...args);
    windows.push(tied.opened);
    return tied;
  };

  test('NFR4 EC2 EC9 — a value that Word refuses, cannot mark, or that another value holds is explained in French', async ({ browser }) => {
    const { opened } = await openTied(browser, study, 'CSR refus');
    const { word, pane } = opened;
    await opened.search('acr50 axiomab');
    word.file.putCursorAfter(SENTENCE);
    const insert = opened.button('quote.insert', { value: OLD });

    word.file.isProtected = true;
    await insert.click();
    await opened.shows('problem.insert.refused');
    word.file.isProtected = false;

    word.stopsAt = 'insertControl';
    await insert.click();
    await opened.shows('problem.insert.left-unmarked');
    word.recover();
    expect(word.file.controls()).toEqual([]);

    // The connection is lost for the one request that tells Axiome that the value is in the document.
    await pane.context().route(/\/inserted$/, (route) => route.abort('connectionreset'));
    await insert.click();
    await opened.shows(['quote.inserted', { text: OLD }], ['quote.unconfirmed', { count: 1 }]);
    await pane.context().unroute(/\/inserted$/);

    word.file.putCursorIn(word.file.controls()[0]!.tag);
    await insert.click();
    await opened.shows('problem.insert.inside-another');
    expect(word.file.controls().map(({ text }) => text)).toEqual([OLD]);
  });

  test('NFR4 EC10 NFR5 — a source that changed meanwhile, and a value of another report, are explained in French', async ({ browser }) => {
    const first = await openTied(browser, study, 'CSR origine');
    const foreign = await first.opened.insertValue();
    const { opened, root } = await openTied(browser, study, 'CSR copie');
    opened.word.file.putCursorAfter(SENTENCE);
    opened.word.file.insertControl(foreign, 'copy', OLD);
    opened.word.file.putCursorIn(foreign);
    await opened.button('origin.show').click();
    await opened.shows('problem.quote-unknown');

    await opened.search('acr50 axiomab');
    await expect(opened.button('quote.insert', { value: OLD })).toBeVisible();
    await deliverTables(study, root, fixture('tables-delivery-2.zip'));
    opened.word.file.putCursorAfter(SENTENCE);
    await opened.button('quote.insert', { value: OLD }).click();
    await opened.shows('problem.source-changed');
    expect(opened.word.file.controls()).toHaveLength(1);
  });

  test('NFR4 AC14 FR23 — a tag that changed, or that stands inside a value, is explained in French', async ({ browser }) => {
    const { opened } = await openTied(browser, study, 'CSR balises');
    const { word } = opened;
    const tag = await opened.insertValue();
    word.file.type('1 Synopsis', ` ${TAG}`);
    const aim = async () => {
      await opened.button('tags.list').click();
      await opened.button('tags.find', { tag: TAG }).click();
      await opened.shows(['tags.target', { tag: TAG }]);
    };

    await aim();
    word.file.type('1 Synopsis', ' (final)');
    await opened.button('quote.insert', { value: OLD }).click();
    await opened.shows('problem.insert.tag-changed');

    word.file.edit(` ${TAG}`, '');
    word.file.replaceInControl(tag, 1, `${OLD} ${TAG}`);
    await aim();
    await opened.button('quote.insert', { value: OLD }).click();
    await opened.shows('problem.insert.tag-inside-another');
    expect(word.file.controls().map(({ text }) => text)).toEqual([`${OLD} ${TAG}`]);
  });

  test('NFR4 EC8 — results that cannot be read or shown, and a value that is none, are explained in French', async ({ browser }) => {
    test.skip(!HAS_OBJECT_STORE, OBJECT_STORE_SKIP_REASON);
    test.setTimeout(180_000);
    const { opened } = await openTied(browser, study, 'CSR résultats');
    const { pane, word } = opened;
    const stored = String(run.storedRows[0]!.pValue);
    const files = await resultFiles(study, run);
    await opened.search('crp axiomab');
    const show = opened.button('decision.showResults');
    await files.remove();
    try {
      await show.click();
      await opened.shows(['decision.unreadable', { count: 1 }]);
    } finally {
      await files.putBack();
    }

    await opened.search('axiomab crp');
    await show.click();
    await pane.getByRole('button', { name: stored, exact: true }).first().click();
    await opened.select('quote.decimals').selectOption('0');
    await opened.shows('quote.onlyZeros');
    word.file.putCursorAfter(SENTENCE);
    // The pane offers no empty cell, so the request is pointed at one on its way. The refusal is the server's.
    await pane.context().route(/\/quoted-items$/, (route) => {
      const asked = route.request().postDataJSON() as object;
      return route.continue({ postData: JSON.stringify({ ...asked, column: 'reason' }) });
    });
    await opened.button('quote.insertRounded', { value: stored, decimals: 0 }).click();
    await opened.shows('problem.not-quotable');
    await pane.context().unroute(/\/quoted-items$/);
    expect(word.file.controls()).toEqual([]);

    // A refusal closes the form.
    await pane.getByRole('button', { name: stored, exact: true }).first().click();
    await opened.select('quote.decimals').selectOption('3');
    await opened.button('quote.insertRounded', { value: stored, decimals: 3 }).click();
    await expect.poll(() => word.file.controls().length).toBe(1);
    await files.remove();
    try {
      await word.verify();
      await opened.shows('quotes.status.not_checked');
    } finally {
      await files.putBack();
    }
  });

  test('NFR4 — a decision whose evidence holds no table, and one that is not published any more, are explained in French', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    // One more patient: Axiome refuses the same file twice in one workspace.
    const other = await compareGroups(study, fixture('crp.csv'), 'Avis semaine 12', (csv) => `${csv.trimEnd()}\nS900,axiomab,4.1\n`);
    // A snapshot of the data alone: what evidence cites when no method was run.
    const { id: resultSnapshotId } = await study.api.expectOk<{ id: string }>('POST', '/view-analyses/snapshots', {
      viewAnalysisId: other.analysisId,
      filters: [],
    });
    const [bare] = await draftDecisionOn(study, [await citeResult(study, { ...other, resultSnapshotId }, 'Données')], BARE);
    await approveDecision(study, bare!);
    await publishAnalysis(study, other, [bare!]);

    const { opened } = await openTied(browser, study, 'CSR avis');
    // The name is taken out on its way to the pane: the server has none only when its list of people does not answer.
    const isSearch = /\/decisions(\?.*)?$/;
    await opened.pane.context().route(isSearch, async (route) => {
      if (route.request().method() === 'OPTIONS') return route.continue();
      const response = await route.fetch();
      const found = (await response.json()) as { decisions: object[] };
      await route.fulfill({ response, json: { ...found, decisions: found.decisions.map((each) => ({ ...each, approvedBy: null })) } });
    });
    await opened.search('avis tableau');
    await opened.shows('decision.unknownPerson');
    await opened.pane.context().unroute(isSearch);
    await opened.search('avis');
    await opened.button('decision.showResults').click();
    await opened.shows('decision.noResults');

    await unpublishAnalysis(study, other);
    opened.word.file.putCursorAfter(SENTENCE);
    await opened.button('quote.insertDecision').click();
    await opened.shows('problem.decision-gone');
    expect(opened.word.file.controls()).toEqual([]);
  });

  test('NFR4 AC12 FR21 — every state of a quoted value that needs a look is named in French', async ({ browser }) => {
    test.setTimeout(150_000);
    const foreign = await (await openTied(browser, study, 'CSR ailleurs')).opened.insertValue();
    const { opened, root } = await openTied(browser, study, 'CSR états');
    const { word, pane } = opened;
    const tag = await opened.insertValue();
    for (const [its, text] of [[tag, '47 (36.3)'], [foreign, OLD]] as const) {
      word.file.type('1 Synopsis', ' Copy: ');
      word.file.putCursorAfter(' Copy: ');
      word.file.insertControl(its, 'copy', text);
    }
    await word.verify();
    await opened.shows('quotes.status.text_edited', 'quotes.status.not_from_document', ['quotes.upToDate', { count: 1 }]);
    const upToDate = pane.locator('details').getByText(opened.french.of('quotes.status.up_to_date'), { exact: true });
    await expect(upToDate).toBeHidden();
    await pane.locator('summary').filter({ hasText: opened.french.of('quotes.upToDate', { count: 1 }) }).click();
    await expect(upToDate).toBeVisible();
    await opened.shows('quotes.status.up_to_date');

    // The source changes while the results are on screen: coming back to Word is what tells the pane.
    await deliverTables(study, root, fixture('tables-delivery-2.zip'));
    await pane.evaluate(() => window.dispatchEvent(new Event('focus')));
    await opened.shows('quotes.outdated');

    // The check itself goes through, and the connection is lost for the one answer about the values.
    await pane.context().route(/\/quote-check$/, (route) => route.abort('connectionreset'));
    await opened.button('verify.again').first().click();
    await opened.shows('quotes.unread');
    await pane.context().unroute(/\/quote-check$/);

    await opened.reopen(study.writer);
    await word.verify();
    await opened.shows('quotes.status.source_changed', ['quotes.now', { text: NEW }]);
  });
});
