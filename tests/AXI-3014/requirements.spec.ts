import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { claimsIn, fixture, ReportSpace, signatory, type Claim, type Named } from '../AXI-3013/harness/reports';
import { eventsOf } from '../AXI-3013/harness/events';
import { unzip, zipOf } from '../AXI-3013/harness/zip';

/** AXI-3107 (AC10): the requirements of epic AXI-3014 that no scenario of `number-verifier.spec.ts` reaches. */
const DOCUMENT = 'word/document.xml';
/** 795 words each: 120 copies are more than 95,000 words, or 300 pages of 300 words. */
const COPIES = 120;
type Judged = Claim & { reason: string | null; ambiguous: boolean };

/** The first draft with some of its text worded differently. */
function reportWith(...changes: Array<[before: string, after: string]>): Buffer {
  const files = unzip(fixture('report-draft-1.docx'));
  const text = changes.reduce((given, [before, after]) => {
    expect(given).toContain(before);
    return given.replace(before, after);
  }, files[DOCUMENT].toString());
  return zipOf({ ...files, [DOCUMENT]: Buffer.from(text) });
}

/** The first draft over and over, as one long report. */
function longReport(): Buffer {
  const files = unzip(fixture('report-draft-1.docx'));
  const [, head, body, tail] = files[DOCUMENT].toString().match(/^([\s\S]*?<w:body>)([\s\S]*?)((?:<w:sectPr[\s\S]*)?<\/w:body>[\s\S]*)$/)!;
  return zipOf({ ...files, [DOCUMENT]: Buffer.from(head + body.repeat(COPIES) + tail) });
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
