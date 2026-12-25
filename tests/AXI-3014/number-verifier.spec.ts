import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { claimsIn, countOf, downloadOf, fixture, isPdf, ReportSpace, signatory, type Claim, type Named, type Run } from '../AXI-3013/harness/reports';
import { unzip, zipOf } from '../AXI-3013/harness/zip';

/** Epic AXI-3014 (number verifier and Proof Map). The planted errors are listed in `tests/AXI-3013/files/PLANTED-ERRORS.txt`. */
const WRONG_SHARE = 'achieved by 63.1% of patients';
const WRONG_COUNT = 'In the Axiomab 100 mg arm, 108 of 124 patients';
const HEADACHE = 'Headache was reported in 13 patients';
const NO_TABLE = 'mean DAS28-CRP at Week 52 was 2.91';
const PLANTED: Array<[text: string, value: string, type: string, expected: string]> = [
  [WRONG_SHARE, '63.1', 'value', '61.3'],
  [WRONG_COUNT, '88.1', 'percentage_vs_n_over_n', '87.1'],
  ['Mean body weight was 77 kg', '77', 'rounding', '76.42'],
  ['increased by an LS mean of 0.31', '0.31', 'direction', '-0.31'],
  ['95% CI -1.22 to -0.86', '-0.86', 'value', '-0.68'],
  ['79 of 124 patients (64.2%)', '124', 'denominator', '123'],
  [HEADACHE, '13', 'value', '11'],
  [HEADACHE, '10.9', 'value', '8.9'],
];
const conventions = {
  roundingMethod: 'half_up', decimals: {}, sectionOverrides: [], decimalSeparator: null, populations: [], arms: [], labels: [],
};
const mark = (page: Page, name: RegExp | string) => page.getByTestId('proof-document').getByRole('button', { name }).first();

/** The first draft with one sentence worded differently. */
function reportWith(before: string, after: string): Buffer {
  const files = unzip(fixture('report-draft-1.docx'));
  const text = files['word/document.xml'].toString();
  expect(text).toContain(before);
  return zipOf({ ...files, 'word/document.xml': Buffer.from(text.replace(before, after)) });
}

test.describe('Checking the numbers of a report', { tag: ['@SI-087', '@SI-091', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 240_000 });
  let person: Person;
  let space: ReportSpace;
  let draft: Named;
  let tables: Named;
  let run: Run;

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    if (!PASSWORD) return;
    person = await signatory();
    space = await ReportSpace.open(person, 'Checking');
    [draft, tables] = [await space.addReport('report-draft-1.docx'), await space.addTables('tables-delivery-1.zip')];
    run = await space.verify(draft.id, tables.id);
  });
  test.afterAll(async () => {
    await person?.api.dispose();
  });

  const claimsOf = (text: string, at = run) => claimsIn(space, draft.id, at.id, text);
  const decide = (claim: Claim, body: object, status?: number) =>
    space.post<Claim>(`/verification-runs/${run.id}/claims/${claim.id}/decisions`, body, status);

  test('AXI-3056 — every number of the report is a claim with its place, or is left out for a stated reason', async () => {
    const { paragraphs } = await space.outline(draft.id);
    const claims = await space.claims(run.id);
    const digits = (text: string) => text.match(/\d+(?:\.\d+)?/g) ?? [];
    for (const { anchor, text } of paragraphs.flatMap(({ sentences }) => sentences)) {
      const found = claims.filter(({ sentenceAnchor }) => sentenceAnchor === anchor).map((claim) => claim.text).join(' ');
      for (const number of digits(text)) expect(found, `“${number}” in “${text}”`).toContain(number.split('.')[0]);
    }
    const interval = await claimsOf('95% CI 14.2 to 38.4');
    expect(interval.filter(({ text }) => ['14.2', '38.4'].includes(text)).map(({ source }) => source?.cellId)).toEqual([expect.any(String), expect.any(String)]);
    expect(claims.filter(({ sentenceAnchor }) => sentenceAnchor === null).length, 'the in-text table is read too').toBeGreaterThan(30);
  });

  test('AXI-3062 — each planted error is found with its type and the value of the tables, and nothing else is called wrong', async () => {
    for (const [text, value, type, expected] of PLANTED) {
      const claim = (await claimsOf(text)).find((each) => each.text === value);
      expect(claim, `${value} in “${text}”`).toMatchObject({ status: 'mismatch', mismatchType: type, expectedValues: [expected] });
    }
    const claims = await space.claims(run.id);
    expect(countOf(claims, 'mismatch')).toBe(PLANTED.length);
    expect((await claimsOf(NO_TABLE)).find(({ text }) => text === '2.91')).toMatchObject({ status: 'unmatched', source: null });
    expect(claims.filter(({ status }) => status === 'unmatched')).toHaveLength(1);
    expect(countOf(claims, 'verified')).toBe(run.coverage.verified);
  });

  test('AXI-3077 — the same report and tables give the same result file, with the rule of each number', async () => {
    const again = await space.verify(draft.id, tables.id);
    expect(again.id).not.toBe(run.id);
    expect(again.resultHash).toBe(run.resultHash);
    for (const claim of await space.claims(run.id)) expect(claim).toMatchObject({ ruleId: expect.stringMatching(/^rule\./), ruleVersion: expect.any(String) });
    run = again; // the later tests decide on findings, which only the newest check takes
  });

  test('AXI-3081 — Verify pins its inputs, Prove it answers for any sentence, and a stranger is refused', async () => {
    expect(run).toMatchObject({ documentId: draft.id, deliveryId: tables.id, resultHash: expect.stringMatching(/^[0-9a-f]{64}$/), verifierVersion: expect.any(String), isStale: false });
    const [claim] = await claimsOf(WRONG_SHARE);
    const prove = (anchor: string) => space.get<{ sourceFound: boolean; claims: Claim[] }>(`/verification-runs/${run.id}/prove?sentenceAnchor=${encodeURIComponent(anchor)}`);
    const proof = await prove(claim.sentenceAnchor!);
    expect(proof.sourceFound).toBe(true);
    expect(proof.claims.map(({ text }) => text)).toEqual(expect.arrayContaining(['63.1', '35.0']));
    const [without] = await claimsOf(NO_TABLE);
    expect((await prove(without.sentenceAnchor!)).sourceFound).toBe(false);

    const stranger = await Person.outsider();
    for (const rest of ['', '/claims', '/consistency', '/qc-report?format=pdf'])
      expect([403, 404]).toContain((await stranger.api.get(space.path(`/verification-runs/${run.id}${rest}`))).status());
    await stranger.api.dispose();
  });

  test('AXI-3067 — a convention declared once is applied by the next run, which records it', async ({ page }) => {
    const study = await ReportSpace.open(person, 'Conventions');
    const report = await study.addReport(reportWith('Mean body weight was 77 kg', 'Mean body weight was 76 kg'));
    const delivery = await study.addTables('tables-delivery-1.zip');
    const before = await study.verify(report.id, delivery.id);
    await study.open(page, 'scientist', '?tab=verification');
    await page.getByRole('button', { name: 'Conventions' }).click();
    const dialog = page.getByRole('dialog', { name: 'Study conventions' });
    await dialog.getByRole('button', { name: 'Add a statistic' }).first().click();
    await dialog.getByLabel('Statistic').first().selectOption('mean');
    await dialog.getByLabel(/^Decimals for/).first().fill('1');
    await dialog.getByRole('button', { name: 'Save conventions' }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await study.get<{ conventions: { decimals: object } }>('/conventions')).conventions.decimals).toEqual({ mean: 1 });

    await page.getByRole('button', { name: 'Verify', exact: true }).click();
    const latest = async () => (await study.get<Run[] | { data: Run[] }>('/verification-runs'));
    const runs = async () => { const answer = await latest(); return Array.isArray(answer) ? answer : answer.data; };
    await expect.poll(async () => (await runs())[0].id, { timeout: 60_000 }).not.toBe(before.id);
    const after = await study.untilVerified((await runs())[0].id);
    expect(after.conventionsHash).not.toBe(before.conventionsHash);
    expect(after.resultHash).not.toBe(before.resultHash);
    const weight = async (at: Run) => (await claimsIn(study, report.id, at.id, 'Mean body weight was 76 kg')).find(({ text }) => text === '76');
    expect(await weight(before)).toMatchObject({ status: 'verified' });
    expect(await weight(after), 'a mean needs one decimal now').toMatchObject({ status: 'mismatch', mismatchType: 'rounding' });
  });

  test('AXI-3072 — a result quoted with two values is listed with every place', async ({ page }) => {
    interface Difference { values: string[]; locations: Array<{ documentId: string }> }
    const own = await space.get<Difference[]>(`/verification-runs/${run.id}/consistency`);
    expect(own.map(({ values }) => [...values].sort())).toContainEqual(['76.42', '77']);

    await space.open(page, 'scientist', `/proof-map/${run.id}`);
    await page.getByRole('button', { name: /Quoted with different values/ }).click();
    await expect(page.getByTestId('inconsistency').filter({ hasText: '76.42' })).toContainText('77');
  });

  test('AXI-3090 — the Proof Map shows each number by its status, the coverage, and filters', async ({ page }) => {
    await space.open(page, 'scientist', `/proof-map/${run.id}`);
    await expect(page.getByTestId('coverage-found')).toContainText(`${run.coverage.verified} of ${run.coverage.inScope} numbers found in a table`);
    await expect(mark(page, /^63\.1, Mismatch/)).toBeVisible();
    await expect(mark(page, /^244, Same number found/)).toBeVisible();
    await expect(mark(page, /^63\.1/).locator('svg'), 'readable without the colour').toBeVisible();
    const byStatus = page.getByRole('group', { name: 'Filter by status' });
    await expect(byStatus.getByRole('button', { name: /Mismatch/ })).toContainText(String(PLANTED.length));
    await byStatus.getByRole('button', { name: /Mismatch/ }).click();
    await expect(mark(page, /^244, Same number found/)).toHaveCount(0);
    await expect(mark(page, /^63\.1, Mismatch/)).toBeVisible();
    await page.getByRole('button', { name: 'Show all' }).click();
    await expect(mark(page, /^244, Same number found/)).toBeVisible();
  });

  test('AXI-3095 — a number is shown beside its cell in the table, and Prove it answers for the whole sentence', async ({ page }) => {
    await space.open(page, 'scientist', `/proof-map/${run.id}`);
    await mark(page, /^63\.1, Mismatch/).click();
    const pane = page.getByTestId('claim-pane');
    await expect(pane).toContainText(WRONG_SHARE);
    await expect(pane).toContainText('ACR Response at Week 24');
    await expect(pane.getByTestId('source-table')).toContainText('76 (61.3)');
    await page.getByRole('button', { name: /^Prove it: ACR20 response at Week 24 was achieved by 63\.1%/ }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('prove-pane')).toContainText('35.0');
    await expect(page.getByTestId('prove-pane')).toContainText('76 (61.3)');
    await page.getByRole('button', { name: /^Prove it: Synthetic data: no real study/ }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('no-source')).toContainText('No source found');
  });

  test('AXI-3086 — a finding is accepted with a reason only, a match can be corrected, and a new draft keeps what still holds', async ({ page }) => {
    const [headache] = (await claimsOf(HEADACHE)).filter(({ text }) => text === '13');
    await decide(headache, { kind: 'accept' }, 400);
    await space.open(page, 'scientist', `/proof-map/${run.id}`);
    await mark(page, /^63\.1, Mismatch/).click();
    await page.getByRole('button', { name: 'Accept…' }).click();
    await page.getByRole('button', { name: 'Accept finding' }).click();
    await expect(page.getByRole('alert').first()).toBeVisible();
    await page.getByLabel('Why is this difference acceptable?').fill('Taken from the interim analysis.');
    await page.getByRole('button', { name: 'Accept finding' }).click();
    await expect(page.getByTestId('claim-decision')).toContainText('Taken from the interim analysis.');
    await expect(page.getByTestId('claim-decision')).toContainText(/^Accepted by /);

    // The rules check the number again against the cell a person names.
    const placebo = (await claimsOf('Injection site reaction')).find(({ text }) => text === '13')!;
    const moved = await decide(headache, { kind: 'reassign', tableRowId: placebo.source!.tableRowId, cellId: placebo.source!.cellId });
    expect(moved.decision?.kind).toBe('reassign');
    expect(moved.source?.cellId).toBe(placebo.source!.cellId);

    const [count] = (await claimsOf(WRONG_COUNT)).filter(({ text }) => text === '88.1');
    await decide(count, { kind: 'accept', justification: 'To be corrected.' });
    const next = await space.addReport('report-draft-2.docx');
    const second = await space.verify(next.id, tables.id);
    const kept = (await claimsIn(space, next.id, second.id, WRONG_SHARE)).find(({ text }) => text === '63.1')!;
    expect(kept.decision).toMatchObject({ kind: 'accept', justification: 'Taken from the interim analysis.', carriedFromRunId: run.id });
    const changed = (await claimsIn(space, next.id, second.id, '108 of 124 patients (87.1%)')).find(({ text }) => text === '87.1')!;
    expect(changed).toMatchObject({ status: 'verified', decision: null });
    // The check that a newer one replaced takes no more decisions.
    await decide(count, { kind: 'mark_fixed' }, 409);
  });

  test('AXI-3099 — the QC report lists every finding, as PDF and as a spreadsheet', async ({ page }, info) => {
    const study = await ReportSpace.open(person, 'Quality control');
    const document = await study.addReport('report-draft-1.docx');
    const check = await study.verify(document.id, (await study.addTables('tables-delivery-1.zip')).id);
    const finding = (await claimsIn(study, document.id, check.id, '95% CI -1.22 to -0.86')).find(({ text }) => text === '-0.86')!;
    await study.post(`/verification-runs/${check.id}/claims/${finding.id}/decisions`, { kind: 'accept', justification: 'Typing error, known.' });
    await study.open(page, 'scientist', `/proof-map/${check.id}`);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export this verification' });
    const pdf = await downloadOf(page, () => dialog.getByRole('button', { name: /PDF/ }).first().click());
    expect(isPdf(pdf.data)).toBe(true);
    const path = info.outputPath('qc.pdf');
    writeFileSync(path, pdf.data);
    const text = execFileSync('pdftotext', ['-layout', path, '-']).toString();
    const sheet = await downloadOf(page, () => dialog.getByRole('button', { name: /Excel|xlsx|Spreadsheet/i }).first().click());
    const cells = Object.entries(unzip(sheet.data)).filter(([name]) => /sharedStrings|sheet\d+\.xml$/.test(name)).map(([, data]) => data.toString()).join('');
    for (const [, value] of PLANTED) {
      expect(text).toContain(value);
      expect(cells).toContain(value);
    }
    for (const content of [text, cells]) expect(content).toContain('Typing error, known.');
  });
});
