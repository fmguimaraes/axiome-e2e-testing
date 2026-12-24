import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import {
  approveDecision,
  compareGroups,
  draftDecision,
  publishAnalysis,
  type CitedDecision,
  type ComparisonRun,
} from './harness/publishedDecision';
import { ApiCaller, createReport, createStudy, type Study } from './harness/study';
import { WordFile } from './harness/wordFile';
import { WordWindow } from './harness/wordWindow';

/**
 * AXI-3208 (epic AXI-3016) — finding a published decision and its results, from Word. Set-up: as
 * `AXI-3206-document-link.spec.ts`, plus a running axiome-bio-compute: the analysis behind the
 * decision runs for real. Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
const LOWER = { label: 'CRP is lower with axiomab', description: 'Median CRP was lower with axiomab than with placebo.' };
const DRAFT = { label: 'CRP draft idea', description: 'Nobody approved this one.' };

interface FoundDecisions {
  decisions: { id: string; label: string }[];
}

test.describe('AXI-3208 — search of published decisions', { tag: ['@SI-010', '@SI-016', '@SI-091', '@SI-093'] }, () => {
  test.describe.configure({ mode: 'serial' });
  let study: Study;
  let run: ComparisonRun;
  let approved: CitedDecision;
  let linkId: string;
  const windows: WordWindow[] = [];

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    study = await createStudy();
    const root = await createReport(study, 'CSR link');
    await createReport(study, 'CSR decisions');
    linkId = (await study.api.expectOk<{ id: string }>('POST', `${root}/word-link`)).id;
    run = await compareGroups(study, join(FIXTURES, 'crp.csv'), 'CRP at week 12');
    approved = await draftDecision(study, run, LOWER);
    await draftDecision(study, run, DRAFT);
    await approveDecision(study, approved);
  });
  test.afterEach(async () => {
    for (const word of windows.splice(0)) await word.close();
  });

  const decisionsFor = async (words: string) =>
    (await study.api.expectOk<FoundDecisions>('POST', `/word-documents/${linkId}/decisions`, { words })).decisions;

  test('FR18 — an approved decision is not found before its analysis is published, and a draft never is', async () => {
    expect(await decisionsFor('crp')).toEqual([]);

    await publishAnalysis(study, run, [approved]);

    expect((await decisionsFor('crp')).map(({ label }) => label)).toEqual([LOWER.label]);
  });

  test('AC10 FR18 — the pane shows who approved the decision, its analysis, and the stored values in full', async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const word = await WordWindow.open(browser, WordFile.open(join(FIXTURES, 'report-draft-1.docx')), study.writer);
    windows.push(word);
    await word.tieTo(study, 'CSR decisions');
    const { pane } = word;
    await pane.getByRole('searchbox', { name: 'Find something to quote' }).fill('AXIOMAB crp');
    await pane.getByRole('button', { name: 'Search' }).click();
    const found = pane.getByRole('region', { name: 'Find something to quote' });
    const decision = found.getByRole('listitem');

    await expect(decision).toHaveCount(1);
    for (const text of [LOWER.label, LOWER.description, 'CRP at week 12, published v1']) await expect(decision).toContainText(text);
    await expect(decision).toContainText(/Approved by approver E2E, /);

    await decision.getByRole('button', { name: 'Show the results behind it' }).click();
    const [stored] = run.storedRows;
    await expect(decision.getByRole('columnheader', { name: 'pValue', exact: true })).toBeVisible();
    await expect(decision.getByRole('cell', { name: String(stored!.pValue), exact: true }).first()).toBeVisible();
  });

  test('AC8 NFR5 — a person who cannot open the project reads no decision and no result', async () => {
    const outsider = await ApiCaller.signIn(study.outsider);
    const root = `/word-documents/${linkId}/decisions`;
    const answers = [
      await outsider.send<{ errorCode: string }>('POST', root, { words: 'crp' }),
      await outsider.send<{ errorCode: string }>('GET', `${root}/${approved.decisionId}/results`),
    ];
    expect(answers.map(({ status, body }) => [status, body.errorCode])).toEqual([
      [404, 'WORD_LINK_NOT_FOUND'],
      [404, 'WORD_LINK_NOT_FOUND'],
    ]);
  });
});
