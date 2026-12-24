import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import {
  approveDecisions,
  citeInstead,
  citeResult,
  compareCorrected,
  compareGroups,
  compareSlice,
  compareTheOtherWay,
  draftDecisionOn,
  publishAnalysis,
  unpublishAnalysis,
  type CitedDecision,
  type ComparisonRun,
} from './harness/publishedDecision';
import { createReport, createStudy, deliverTables, type Study } from './harness/study';
import { WordFile } from './harness/wordFile';
import { WordWindow } from './harness/wordWindow';

/**
 * AXI-3210, AXI-3208 and AXI-3209 (epic AXI-3016, EC11) — Axiome gives every run of one test the same
 * title. The pane tells such results apart, and an update never takes one for the other. Set-up: as
 * `AXI-3208-published-decisions.spec.ts`. Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
const [REPORT, CRP] = [join(FIXTURES, 'report-draft-1.docx'), join(FIXTURES, 'crp.csv')];
const SENTENCE = 'A total of 244 patients were randomised, 124 to the Axiomab 100 mg arm and 120 to the placebo arm.';
const TYPED = ' The arms differed on CRP, p-value ';
const TITLE = 'Statistical result: stats.mann_whitney_u';
/** One patient of the file with another value: the p-value of each file is its own. */
const withValue = (subject: string, value: string) => (csv: string) =>
  csv.replace(new RegExp(`^(${subject},\\w+),.*$`, 'm'), `$1,${value}`);
const pOf = (run: ComparisonRun) => String(run.storedRows[0]!.pValue);
/** So many that the p-value of each run reads differently in the document. */
const DECIMALS = 8;
const asInserted = (run: ComparisonRun) => Number(pOf(run)).toFixed(DECIMALS);

test.describe('AXI-3210 — results with the same title', { tag: ['@SI-010', '@SI-090', '@SI-091', '@SI-093'] }, () => {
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

  const openReport = async (browser: Parameters<typeof WordWindow.open>[0], report: string) => {
    const root = await createReport(study, report);
    await deliverTables(study, root, join(FIXTURES, 'tables-delivery-1.zip'));
    const word = await WordWindow.open(browser, WordFile.open(REPORT), study.writer);
    windows.push(word);
    await word.tieTo(study, report);
    word.file.type(SENTENCE, TYPED);
    word.file.putCursorAfter(TYPED);
    return { word, pane: word.pane, quoted: word.pane.getByRole('region', { name: 'Values from Axiome in this document' }) };
  };
  /** The results behind the one decision these words find. */
  const showResults = async ({ pane }: WordWindow, words: string) => {
    const clear = pane.getByRole('button', { name: 'Clear the results' });
    if (await clear.isVisible()) await clear.click();
    await pane.getByRole('searchbox', { name: 'Find something to quote' }).fill(words);
    await pane.getByRole('button', { name: 'Search' }).click();
    await pane.getByRole('button', { name: 'Show the results behind it' }).click();
    return pane.getByRole('region', { name: TITLE });
  };
  const insertPValue = async (word: WordWindow, words: string, run: ComparisonRun) => {
    const result = await showResults(word, words);
    await expect(result).toHaveCount(1);
    await result.getByRole('button', { name: pOf(run), exact: true }).first().click();
    await word.pane.getByLabel('Decimals').selectOption(`${DECIMALS}`);
    await word.pane.getByRole('button', { name: `Insert ${pOf(run)}, decimals: ${DECIMALS}`, exact: true }).click();
    await expect(word.pane.getByText(/^Inserted in the document/)).toBeVisible();
    return word.file.controls()[0]!.text;
  };

  test('EC11 FR22 — the same evidence published again offers its new value, also beside a namesake', async ({ browser }) => {
    test.setTimeout(240_000);
    const isMeasured = [{ column: 'crp_mg_l', operator: 'gte', value: 1 }];
    const run = await compareSlice(study, await compareGroups(study, CRP, 'CRP at week 4'), isMeasured);
    const first = await citeResult(study, run, 'Week 4');
    const corrected = await compareCorrected(study, run, withValue('S010', '4.12')(readFileSync(CRP, 'utf8')), isMeasured);
    expect(pOf(corrected)).not.toBe(pOf(run));
    const second = await citeInstead(study, first, corrected);
    const week8 = await compareGroups(study, CRP, 'CRP at week 8', withValue('S002', '8.31'));
    const cited = [first, second, await citeResult(study, week8, 'Week 8')];
    const [old, next, namesake] = await draftDecisionOn(study, cited, { label: 'CRP fell early', description: 'At week 4.' });
    await approveDecisions(study, [old!]);
    await publishAnalysis(study, run, [old!]);
    const { word, quoted } = await openReport(browser, 'CSR republished');
    expect(await insertPValue(word, 'fell early', run)).toBe(asInserted(run));
    await word.verify();
    await expect(quoted.getByText('Up to date: 1')).toBeVisible();

    await publishAnalysis(study, week8, [namesake!]);
    await publishAnalysis(study, run, [next!]);
    await word.verify();

    await expect(quoted.getByText('The source changed', { exact: true })).toBeVisible();
    await expect(quoted.getByText(/^Its source is now a later publication: CRP at week 4, published v2, \w+ \d+, \d{4}$/)).toBeVisible();
    await quoted.getByRole('button', { name: /^Update to/ }).click();
    await expect(quoted.getByText('Updated in the document. Re-check to confirm.')).toBeVisible();
    expect(new Set([run, corrected, week8].map(asInserted)).size).toBe(3);
    expect(word.file.controls().map(({ text }) => text)).toEqual([asInserted(corrected)]);
    await word.verify();
    await expect(quoted.getByText('Up to date: 1')).toBeVisible();
  });

  test('EC11 FR22 — the same evidence published again for other rows is no source', async ({ browser }) => {
    test.setTimeout(240_000);
    const run = await compareGroups(study, CRP, 'CRP at week 52', withValue('S005', '6.66'));
    const first = await citeResult(study, run, 'Week 52');
    const moved = await compareSlice(study, run, [{ column: 'crp_mg_l', operator: 'gte', value: 4 }]);
    expect(pOf(moved)).not.toBe(pOf(run));
    const second = await citeInstead(study, first, moved);
    const [old, next] = await draftDecisionOn(study, [first, second], { label: 'CRP held on', description: 'At week 52.' });
    await approveDecisions(study, [old!]);
    await publishAnalysis(study, run, [old!]);
    const { word, quoted } = await openReport(browser, 'CSR moved');
    const inserted = await insertPValue(word, 'held on', run);

    await publishAnalysis(study, run, [next!]);
    await word.verify();

    await expect(quoted.getByText('The source is no longer available')).toBeVisible();
    await expect(quoted.getByRole('button', { name: /^Update/ })).toHaveCount(0);
    expect(word.file.controls().map(({ text }) => text)).toEqual([inserted]);
  });

  test('EC11 FR18 FR19 — a namesake is told apart in the pane, and never takes the place of a result that is gone', async ({ browser }) => {
    test.setTimeout(240_000);
    const week12 = await compareGroups(study, CRP, 'CRP at week 12', withValue('S001', '7.01'));
    const week24 = await compareGroups(study, CRP, 'CRP at week 24', withValue('S018', '9.14'));
    expect(pOf(week24)).not.toBe(pOf(week12));
    const citations = [await citeResult(study, week12, 'Primary'), await citeResult(study, week24, 'Sensitivity')];
    const [own, namesake] = (await draftDecisionOn(study, citations, {
      ...{ label: 'CRP stayed lower', description: 'At both visits.' },
    })) as [CitedDecision, CitedDecision];
    await approveDecisions(study, [own]);
    await publishAnalysis(study, week12, [own]);
    const { word, pane, quoted } = await openReport(browser, 'CSR namesake');
    const inserted = await insertPValue(word, 'stayed lower', week12);

    await publishAnalysis(study, week24, [namesake]);

    const results = await showResults(word, 'stayed lower');
    await expect(results).toHaveCount(2);
    const names = { own: 'Evidence: Primary · CRP at week 12, published v1', other: 'Evidence: Sensitivity · CRP at week 24, published v1' };
    await expect(pane.getByRole('region', { name: names.own })).toContainText(pOf(week12));
    await expect(pane.getByRole('region', { name: names.other })).toContainText(pOf(week24));
    await expect(pane.getByText(/^Another result of this decision reads the same/)).toHaveCount(0);
    word.file.putCursorIn(word.file.controls()[0]!.tag);
    await pane.getByRole('button', { name: 'Where does the value at the cursor come from?' }).click();
    await expect(pane.getByRole('region', { name: 'Source of the value at the cursor' })).toContainText(names.own);
    await word.verify();
    await expect(quoted.getByText('Up to date: 1')).toBeVisible();

    await unpublishAnalysis(study, week12);
    await word.verify();

    await expect(quoted.getByText('The source is no longer available')).toBeVisible();
    await expect(quoted.getByRole('listitem')).toContainText(names.own);
    await expect(quoted.getByRole('button', { name: /^Update/ })).toHaveCount(0);
    expect(word.file.controls().map(({ text }) => text)).toEqual([inserted]);
  });

  test('EC11 FR18 — the pane says it when nothing tells two results of one title apart', async ({ browser }) => {
    test.setTimeout(240_000);
    const run = await compareGroups(study, CRP, 'CRP at week 36', withValue('S003', '9.91'));
    const reversed = await compareTheOtherWay(study, run);
    const citations = [await citeResult(study, run, 'Week 36'), await citeResult(study, reversed, 'Week 36')];
    const cited = await draftDecisionOn(study, citations, { label: 'CRP was lower late', description: 'At week 36.' });
    await approveDecisions(study, cited.slice(0, 1));
    await publishAnalysis(study, run, cited);
    const { word, pane } = await openReport(browser, 'CSR alike');

    const results = await showResults(word, 'lower late');

    await expect(results).toHaveCount(2);
    await expect(pane.getByText(/^Another result of this decision reads the same: same title, evidence, analysis and publication/)).toHaveCount(2);
  });
});
