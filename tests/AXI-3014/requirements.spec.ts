import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { API, claimsIn, downloadOf, fixture, read, ReportSpace, signatory, type Claim, type Named } from '../AXI-3013/harness/reports';
import { eventsOf } from '../AXI-3013/harness/events';
import { longReport } from '../AXI-3013/harness/long-report';
import { manyTables, packageOf } from '../AXI-3013/harness/tables';
import { unzip, zipOf } from '../AXI-3013/harness/zip';

/** AXI-3107 (AC10): the requirements of epic AXI-3014 that no scenario of `number-verifier.spec.ts` reaches. */
const DOCUMENT = 'word/document.xml';
type Judged = Claim & { reason: string | null; ambiguous: boolean };
interface LikelySource {
  agreement: string; unexplained: string[]; beside: string[]; cells: Array<{ value: string; agreement: string; number: string | null }>;
}
type Likely = Claim & { likelySource?: LikelySource | null };

/** The first draft with some of its text worded differently. */
function reportWith(...changes: Array<[before: string, after: string]>): Buffer {
  const files = unzip(fixture('report-draft-1.docx'));
  const text = changes.reduce((given, [before, after]) => {
    expect(given).toContain(before);
    return given.replace(before, after);
  }, files[DOCUMENT].toString());
  return zipOf({ ...files, [DOCUMENT]: Buffer.from(text) });
}

/** The first delivery with one table changed, or a changed copy of it added. */
function tablesWith(file: string, change: (rtf: string) => string, into = file): Buffer {
  const files = unzip(fixture('tables-delivery-1.zip'));
  return zipOf({ ...files, [into]: Buffer.from(change(files[file].toString('latin1')), 'latin1') });
}

test.describe('What the check must also hold to', { tag: ['@SI-088', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 420_000 });
  let person: Person;
  test.beforeAll(async () => {
    test.skip(!PASSWORD, NO_STACK);
    person = await signatory();
  });

  /** The numbers of one sentence, by their text. */
  async function judged(space: ReportSpace, report: Buffer, tables: string | Buffer, sentence: string) {
    const { id } = await space.addReport(report);
    const run = await space.verify(id, (await space.addTables(tables)).id);
    const claims = await claimsIn(space, id, run.id, sentence) as Judged[];
    return (text: string) => claims.find((claim) => claim.text === text);
  }

  test('AXI-3056 — a number in words is one number, and a report written with another tool is checked just the same', async () => {
    const space = await ReportSpace.open(person, 'Any report');
    const { id: deliveryId } = await space.addTables('tables-delivery-1.zip');
    const { id } = await space.addReport(reportWith(['12 patients (10.1%) in the placebo arm', 'twelve patients (10.1%) in the placebo arm']));
    const run = await space.verify(id, deliveryId);
    const inWords = (await claimsIn(space, id, run.id, 'twelve patients')).filter(({ text }) => /twelve|^12$/.test(text));
    expect(inWords).toEqual([expect.objectContaining({ text: 'twelve', status: 'verified', source: expect.objectContaining({ raw: '12 (10.1)' }) })]);

    const judgements = async (file: string) => {
      const document = await space.addReport(file);
      const { id: runId } = await space.verify(document.id, deliveryId);
      return (await space.claims(runId)).map(({ text, status, mismatchType, expectedValues, sentenceAnchor }) => ({ text, status, mismatchType, expectedValues, sentenceAnchor }));
    };
    const fromWord = await judgements('report-draft-1.docx');
    expect(fromWord.length).toBeGreaterThan(100);
    expect(await judgements('report-draft-1-other-tool.docx')).toEqual(fromWord);
  });

  test('AXI-3062 — right numbers that cite the wrong table are wrong, and the page says where they stand', async ({ page }) => {
    const space = await ReportSpace.open(person, 'Wrong table');
    const { id } = await space.addReport(reportWith(['(Table 14.3.2)', '(Table 14.3.1)']));
    const run = await space.verify(id, (await space.addTables('tables-delivery-1.zip')).id);
    const claims = (await claimsIn(space, id, run.id, 'Nasopharyngitis was reported in')) as Array<Judged & { foundIn: Array<{ number: string; raw: string }> }>;
    for (const [text, raw] of [['17', '17 (13.8)'], ['13.8', '17 (13.8)'], ['12', '12 (10.1)'], ['10.1', '12 (10.1)']])
      expect(claims.find((claim) => claim.text === text), text).toMatchObject({ status: 'mismatch', mismatchType: 'value', reason: 'wrong_table_cited', foundIn: [{ number: '14.3.2', raw }] });
    await space.open(page, 'scientist', `/proof-map/${run.id}`);
    await page.getByTestId('proof-document').getByRole('button', { name: /^13\.8, Mismatch/ }).first().click();
    const pane = page.getByTestId('claim-pane');
    await expect(pane).toContainText('The value stands in another table than the one cited.');
    await expect(pane).toContainText('The same value stands in:');
    await expect(pane.getByRole('listitem')).toContainText('14.3.2');
  });

  test('AXI-3086 AXI-3099 — accepting, moving and exporting are counted, and the QC report names who decided', async ({ page }, info) => {
    const space = await ReportSpace.open(person, 'Decisions');
    const report = await space.addReport('report-draft-1.docx');
    const run = await space.verify(report.id, (await space.addTables('tables-delivery-1.zip')).id);
    const sent = await eventsOf(page);
    await space.open(page, 'scientist', `/proof-map/${run.id}`);
    const claim = (name: RegExp) => page.getByTestId('proof-document').getByRole('button', { name }).first();
    await claim(/^63\.1, Mismatch/).click();
    await page.getByRole('button', { name: 'Accept…' }).click();
    await page.getByLabel('Why is this difference acceptable?').fill('Interim figure, agreed.');
    await page.getByRole('button', { name: 'Accept finding' }).click();
    await expect(page.getByTestId('claim-decision')).toContainText('Interim figure, agreed.');
    await claim(/^10\.9, Mismatch/).click();
    await page.getByRole('button', { name: /Pick another cell/ }).click();
    const picker = page.getByRole('dialog', { name: 'Pick another cell' });
    await picker.getByLabel('Find a table').fill('14.3.2');
    await picker.getByRole('list', { name: 'Tables of the package' }).getByRole('button').click();
    await picker.getByRole('button', { name: /^11 \(8\.9\), Headache/ }).click();
    await picker.getByRole('button', { name: 'Check against this cell' }).click();
    await expect(picker).toHaveCount(0);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export this verification' });
    const pdf = await downloadOf(page, () => dialog.getByRole('button', { name: /PDF/ }).first().click());
    const sheet = await downloadOf(page, () => dialog.getByRole('button', { name: /Excel|xlsx|Spreadsheet/i }).first().click());

    const ids = { report_document_id: report.id, verification_run_id: run.id };
    const uuid = expect.stringMatching(/^[0-9a-f-]{36}$/);
    await expect.poll(() => sent('qc_report_exported')).toHaveLength(2);
    const propsOf = (name: string) => (sent(name) as Array<{ props: object }>).map(({ props }) => props);
    expect(propsOf('qc_report_exported')).toEqual([{ ...ids, format: 'pdf' }, { ...ids, format: 'xlsx' }]);
    expect(propsOf('finding_accepted')).toEqual([{ ...ids, claim_id: uuid }]);
    expect(propsOf('finding_reassigned')).toEqual([{ ...ids, claim_id: uuid }]);

    const me = await read<{ id: string; firstName: string; lastName: string }>(person.api.get(`${API}/auth/me`));
    const path = info.outputPath('qc.pdf');
    writeFileSync(path, pdf.data);
    const text = execFileSync('pdftotext', ['-layout', path, '-']).toString();
    const cells = Object.entries(unzip(sheet.data)).filter(([name]) => /sharedStrings|sheet\d+\.xml$/.test(name)).map(([, data]) => data.toString()).join('');
    for (const content of [text, cells]) for (const said of ['Decided by', me.firstName, me.lastName]) expect(content).toContain(said);
    expect(cells).toContain(me.id);
  });

  test('AXI-3308 — an open number asks about its likely cell, the differing one first, and still counts as open', async ({ page }) => {
    const space = await ReportSpace.open(person, 'Likely source');
    const { id } = await space.addReport(reportWith(['Nasopharyngitis was reported in 17 patients', 'Among smokers, nasopharyngitis was reported in 19 patients']));
    const run = await space.verify(id, (await space.addTables('tables-delivery-1.zip')).id);
    const claims = await claimsIn(space, id, run.id, 'Among smokers, nasopharyngitis') as Likely[];
    const likelyOf = (text: string) => claims.find((claim) => claim.text === text);
    expect(likelyOf('19'), 'open, never called wrong').toMatchObject({ status: 'unmatched', source: null, expectedValues: [],
      likelySource: { agreement: 'differs', cells: [{ value: '17', agreement: 'differs', number: '14.3.2' }] } });
    expect(likelyOf('19')!.likelySource!.unexplained).toContain('smokers');
    expect(likelyOf('13.8'), 'the right value is not confirmed either').toMatchObject({ status: 'unmatched', likelySource: { agreement: 'agrees' } });

    const all = await space.claims(run.id) as Likely[];
    const open = all.filter(({ status }) => status === 'unmatched');
    expect(all.filter(({ status, likelySource }) => likelySource && status !== 'unmatched'), 'only open numbers carry one').toEqual([]);
    expect(run.counts.unmatched).toBe(open.length);
    expect(run.coverage.verified).toBe(all.filter(({ status }) => status === 'verified').length);

    await space.open(page, 'scientist', `/proof-map/${run.id}`);
    await page.getByRole('button', { name: /^Likely sources/ }).click();
    const asked = page.getByTestId('likely-item');
    await expect(asked.first()).toContainText('Table 14.3.2 says 17. Is this the cell you mean?');
    await expect(asked.first()).toContainText('19');
    await asked.first().getByRole('button', { name: 'See the likely source of 19' }).click();
    const pane = page.getByTestId('claim-pane');
    await expect(pane.getByTestId('likely-source')).toContainText('this is a suggestion of the rules, not a check');
    await expect(pane.getByTestId('likely-unexplained')).toContainText('"smokers"');
    await expect(pane.getByTestId('likely-cell')).toHaveCount(1);
    expect(((await space.claims(run.id)) as Likely[]).filter(({ status }) => status === 'unmatched'), 'looking changes nothing').toHaveLength(open.length);

    await pane.getByRole('button', { name: 'Yes, check against this cell' }).click();
    await expect(page.getByTestId('claim-decision')).toBeVisible();
    const answered = (await claimsIn(space, id, run.id, 'Among smokers, nasopharyngitis')).find(({ text }) => text === '19');
    expect(answered?.decision?.kind, 'the person decided, not the rules').toBe('reassign');
  });

  test('FR8 — a number that two tables give differently is flagged as ambiguous, and no table is picked', async () => {
    const space = await ReportSpace.open(person, 'Ambiguous');
    const second = tablesWith('t_14_1_2_demographics.rtf', (rtf) => rtf.replace(/14\.1\.2/g, '14.1.9').replace('54.6 (11.8)', '53.9 (11.8)'), 't_14_1_9_demographics.rtf');
    const age = await judged(space, reportWith([' (Table 14.1.2)', '']), second, 'The mean (SD) age was 54.6');
    expect(age('54.6')).toMatchObject({ status: 'unmatched', ambiguous: true });
    expect(age('54.6')!.expectedValues.sort()).toEqual(['53.9', '54.6']);
  });

  test('FR19 — a number whose only cell could not be read is not called wrong, and says why', async () => {
    const space = await ReportSpace.open(person, 'Unread cell');
    const damaged = tablesWith('t_14_3_3_laboratory.rtf', (rtf) => {
      expect(rtf).toContain('6 (4.9)');
      return rtf.replace('6 (4.9)', '6?(4.9');
    });
    const cases = await judged(space, reportWith(), damaged, 'Neutropenia was reported in 6 patients');
    expect(cases('6')).toMatchObject({ status: 'unmatched', reason: 'unread_cell' });
  });

  test('EC3, EC4, EC5 — a computed difference, a coarser synopsis and a threshold p-value are read as the study means them', async () => {
    const space = await ReportSpace.open(person, 'Readings');
    await space.put('/conventions', {
      conventions: {
        roundingMethod: 'half_up', decimals: { percentage: 1 }, sectionOverrides: [{ sectionPattern: 'Synopsis', decimals: { percentage: 0 } }],
        decimalSeparator: null, populations: [], arms: [], labels: [],
      },
    });
    const { id } = await space.addReport(reportWith(
      ['TEAEs were reported in 64.2% of patients', 'TEAEs were reported in 64% of patients'],
      ['In the placebo arm, 97 of 120 patients (80.8%)', 'In the placebo arm, 97 of 120 patients (81%)'],
      ['Overall, 189 of 244 patients (77.5%) were female.', 'The difference between the arms in mean age was 0.7 years.'],
    ));
    const run = await space.verify(id, (await space.addTables('tables-delivery-1.zip')).id);
    const find = async (sentence: string, text: string) => (await claimsIn(space, id, run.id, sentence)).find((claim) => claim.text === text);
    expect(await find('TEAEs were reported in 64%', '64'), 'the synopsis may round').toMatchObject({ status: 'verified' });
    expect(await find('97 of 120 patients (81%)', '81'), 'the body may not').toMatchObject({ status: 'mismatch', mismatchType: 'rounding' });
    expect(await find('mean age was 0.7 years', '0.7')).toMatchObject({ status: 'unmatched', reason: 'derived' });
    expect(await find('The difference in ACR20 response was 26.3%', '0.001')).toMatchObject({ status: 'verified' });
  });

  test('FR22 — the steps of a verification are counted, with ids and counts only', async ({ page }) => {
    const space = await ReportSpace.open(person, 'Events');
    const report = await space.addReport('report-draft-1.docx');
    await space.verify(report.id, (await space.addTables('tables-delivery-1.zip')).id);
    const sent = await eventsOf(page);
    await space.open(page, 'scientist', '?tab=verification');
    await page.getByRole('button', { name: 'Verify', exact: true }).click();
    await expect.poll(() => sent('report_verification_started')).toHaveLength(1);
    const { id } = (await space.get<Named[]>('/verification-runs'))[0];
    await space.untilVerified(id);
    await page.goto(page.url().replace(/\?.*$/, `/proof-map/${id}`));
    await page.getByTestId('proof-document').getByRole('button', { name: /^63\.1, Mismatch/ }).click();
    await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: /Mismatch/ }).click();
    for (const name of ['proof_map_opened', 'claim_source_opened', 'proof_map_filtered']) await expect.poll(() => sent(name), name).not.toHaveLength(0);
    const all = JSON.stringify(['report_verification_started', 'proof_map_opened', 'claim_source_opened', 'proof_map_filtered'].flatMap(sent));
    expect(all).not.toMatch(/63\.1|ACR20|Axiomab|report-draft/);
  });

  test('NFR1, NFR4 — a 300-page report is checked in under five minutes, and its Proof Map answers at once', async ({ page }, info) => {
    const space = await ReportSpace.open(person, 'Long report');
    const report = await space.addReport(longReport());
    const delivery = await space.addTables('tables-delivery-1.zip');
    const start = Date.now();
    const run = await space.verify(report.id, delivery.id);
    const seconds = (Date.now() - start) / 1000;
    expect(seconds).toBeLessThan(300);

    await space.open(page, 'scientist', `/proof-map/${run.id}`);
    await expect(page.getByTestId('proof-document').getByRole('button', { name: /^63\.1, Mismatch/ }).first()).toBeVisible({ timeout: 60_000 });
    const filter = await answersIn(page, /Mismatch/);
    const back = await answersIn(page, /Mismatch/);
    const scroll = await slowestFrame(page);
    info.annotations.push({ type: 'measured', description: JSON.stringify({ seconds, filter, back, scroll, numbers: run.coverage.inScope }) });
    console.log({ seconds, filter, back, scroll, numbers: run.coverage.inScope });
    expect(Math.max(filter, back, scroll)).toBeLessThan(200);
  });

  test('NFR1, AXI-3077 — a 300-page report is checked against 300 tables in under five minutes', async ({}, info) => {
    test.setTimeout(700_000);
    const space = await ReportSpace.open(person, 'Long report, large package');
    const tables = unzip(fixture('tables-delivery-1.zip'));
    const own = Object.keys(tables).filter((name) => name.startsWith('t_')).length;
    const { id: deliveryId } = await space.addTables(zipOf({ ...tables, ...unzip(packageOf(manyTables(300 - own))) }));
    expect(await space.tables(deliveryId)).toHaveLength(300);
    const report = await space.addReport(longReport());
    const start = Date.now();
    const run = await space.verify(report.id, deliveryId, 300_000);
    const seconds = (Date.now() - start) / 1000;
    info.annotations.push({ type: 'measured', description: `${seconds} s for ${run.coverage.inScope} numbers against 300 tables` });
    console.log({ seconds, numbers: run.coverage.inScope });
    expect(seconds).toBeLessThan(300);
    // The 291 other tables take nothing away from what the nine say.
    const small = await ReportSpace.open(person, 'Long report, its own package');
    const alone = await small.verify((await small.addReport(longReport())).id, (await small.addTables('tables-delivery-1.zip')).id);
    expect(run.counts).toEqual(alone.counts);
  });
});

/** Milliseconds from a press on a status filter to the frame that shows its answer. */
const answersIn = (page: Page, status: RegExp) => page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: status })
  .evaluate((button: HTMLElement) => new Promise<number>((done) => {
    const start = performance.now();
    button.click();
    requestAnimationFrame(() => setTimeout(() => done(performance.now() - start)));
  }));

/** The longest wait between two frames while the document is scrolled through. */
const slowestFrame = (page: Page) => page.getByTestId('proof-document').evaluate((document_: HTMLElement) => new Promise<number>((done) => {
  let box: HTMLElement | null = document_;
  while (box && !(box.scrollHeight > box.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  const scroller = box ?? (document.scrollingElement as HTMLElement);
  let last = performance.now();
  let slowest = 0;
  let step = 0;
  const next = () => {
    const now = performance.now();
    if (step > 0) slowest = Math.max(slowest, now - last);
    last = now;
    if (step === 40) { done(slowest); return; }
    step += 1;
    scroller.scrollTop = (scroller.scrollHeight * step) / 40;
    requestAnimationFrame(next);
  };
  requestAnimationFrame(next);
}));
