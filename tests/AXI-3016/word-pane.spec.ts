import { expect, test, type Page } from '@playwright/test';
import type { ChildProcess } from 'node:child_process';
import { ELSEWHERE, HOME, NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { eventsOf } from '../AXI-3013/harness/events';
import { COPIES, longReport } from '../AXI-3013/harness/long-report';
import { downloadOf, fixture, ReportSpace, signatory, type Claim, type Named, type Run } from '../AXI-3013/harness/reports';
import { unzip } from '../AXI-3013/harness/zip';
import { ADDIN_SRC, NO_ADDIN, Pane, PANE, servePane, TENANT } from './harness/pane';
import { DOCUMENT, edited, paragraphsOf, protectedCopy, trackedChange } from './harness/word-file';
import { lookedUp } from '../AXI-3014/harness/proof-map';

/** Epic AXI-3016 (Word add-in). The planted errors are listed in `tests/AXI-3013/files/PLANTED-ERRORS.txt`. */
const DRAFT = fixture('report-draft-1.docx');
const PLANTED = ['63.1', '88.1', '77', '0.31', '-0.86', '124', '13', '10.9'];

test.describe('Checking a report from Word', { tag: ['@SI-091', '@SI-093', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!ADDIN_SRC, NO_ADDIN);
  test.describe.configure({ timeout: 240_000 });
  let person: Person;
  let server: ChildProcess;

  test.beforeAll(async () => {
    if (!PASSWORD || !ADDIN_SRC) return;
    [person, server] = [await signatory(), await servePane()];
  });
  test.afterAll(async () => {
    server?.kill();
    await person?.api.dispose();
  });

  /** A study with tables only: the report comes from Word. */
  async function study(title: string): Promise<{ space: ReportSpace; tables: Named }> {
    const space = await ReportSpace.open(person, title);
    return { space, tables: await space.addTables('tables-delivery-1.zip') };
  }

  async function ready(page: Page, space: ReportSpace, document = DRAFT): Promise<Pane> {
    const pane = await Pane.open(page, document);
    await pane.signIn('scientist');
    await expect(page.getByText('Signed in as scientist@agents.local')).toBeVisible();
    await pane.choose('Project', HOME.project);
    await pane.choose('Study report space', space.name);
    await pane.choose('Table delivery', /^v1/);
    return pane;
  }

  /** The two figures of the Proof Map, never one for both (FR12, AC3), and what is open. */
  async function expectFigures(pane: Pane, { coverage: { verified: found, inScope }, counts }: Run, confirmed = 0): Promise<void> {
    const shown = (value: number) => value.toLocaleString('en-US');
    await expect(pane.results()).toContainText(`${shown(found)} of ${shown(inScope)} numbers found in a table`);
    await expect(pane.results()).toContainText(`${shown(confirmed)} of ${shown(inScope)} verified by a person`);
    await expect(pane.results().locator('dd')).toHaveText(['mismatch', 'unmatched', 'outOfScope'].map((name) => shown(counts[name])));
  }

  const newestRun = async (space: ReportSpace) => {
    const answer = await space.get<Run[] | { data: Run[] }>('/verification-runs');
    return (Array.isArray(answer) ? answer : answer.data)[0];
  };

  test('AXI-3060 — a writer signs in, picks the study and its tables, and nothing is asked of any other address', async ({ page }) => {
    const { space } = await study('Signing in');
    const pane = await Pane.open(page, DRAFT);
    await expect(page.getByText(`only ever be sent to ${new URL(TENANT).host}`)).toBeVisible();
    const dialog = await pane.signIn('scientist', 'not-the-password');
    await expect(dialog.getByText('Email or password not recognised.')).toBeVisible();
    await dialog.getByLabel('Password').fill(PASSWORD);
    await Promise.all([dialog.waitForEvent('close'), dialog.getByRole('button', { name: 'Sign in' }).click()]);
    await expect(page.getByText('Signed in as scientist@agents.local')).toBeVisible();

    await pane.choose('Project', HOME.project);
    await pane.choose('Study report space', space.name);
    await pane.choose('Table delivery', /^v1/);
    await expect(page.getByText(`This document will be checked against ${space.name}, delivery v1.`)).toBeVisible();
    await pane.verify();
    expect([...new Set(pane.asked.map((url) => new URL(url).origin))].filter((origin) => !origin.includes('officeapis')).sort()).toEqual([TENANT, PANE].sort());
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
  });

  test('AXI-3060 — somebody of another company sees nothing of this study, and its ids are unknown to them', async ({ page }) => {
    const { space, tables } = await study('Not theirs');
    const pane = await Pane.open(page, DRAFT);
    await pane.signIn('outsider');
    await expect(page.getByLabel('Project').locator('option').filter({ hasText: ELSEWHERE.project })).toHaveCount(1);
    await expect(page.getByLabel('Project').locator('option').filter({ hasText: HOME.project })).toHaveCount(0);
    const stranger = await Person.outsider();
    const refusals = [];
    for (const rest of ['', `/deliveries/${tables.id}`]) refusals.push((await stranger.api.get(space.path(rest))).status());
    const madeUp = await stranger.api.get(space.path().replace(space.id, '00000000-0000-4000-8000-000000000000'));
    expect(refusals).toEqual([madeUp.status(), madeUp.status()]);
    expect(madeUp.status()).toBe(404);
    await stranger.api.dispose();
  });

  test('AXI-3065 — Verify checks the open document, with the coverage and counts of the web Proof Map', async ({ page, browser }) => {
    const { space } = await study('Verify');
    const pane = await ready(page, space);
    await pane.verify();
    const run = await newestRun(space);
    await expectFigures(pane, run);
    await expect(pane.results()).not.toContainText('tracked changes');

    const web = await (await browser.newContext()).newPage();
    await space.open(web, 'scientist', `/proof-map/${run.id}`);
    for (const figure of ['coverage-found', 'coverage-verified'])
      await expect(pane.results()).toContainText((await web.getByTestId(figure).innerText({ timeout: 60_000 })).match(/^[\d,]+ of [\d,]+ [a-z ]+/)![0].trim());
    const filter = web.getByRole('group', { name: 'Filter by status' });
    for (const [name, label] of [['mismatch', 'Mismatch'], ['unmatched', 'Unmatched']] as const)
      await expect(filter.getByRole('button', { name: new RegExp(label) })).toContainText(String(run.counts[name]), { timeout: 60_000 });
    await web.context().close();
  });

  test('AXI-3065 — a document with tracked changes is checked as if they were accepted, and the pane says so', async ({ page }) => {
    const { space } = await study('Tracked');
    const document = edited(DRAFT, ['achieved by 63.1%', `achieved by ${trackedChange('63.1', '61.3')}%`]);
    const pane = await ready(page, space, document);
    await pane.verify();
    await expect(pane.results()).toContainText('It was checked as if they were all accepted.');
    await expect(pane.finding('88.1')).toBeVisible();
    await expect(pane.finding('63.1')).toHaveCount(0);
  });

  test('AXI-3070 — each finding selects its own sentence in Word and shows its cell, type and rule, and Word is not changed', async ({ page }) => {
    const { space } = await study('Findings');
    const sent = await eventsOf(page);
    const pane = await ready(page, space);
    await pane.verify();
    const before = await pane.inWord();
    await expect(pane.findings()).toHaveCount(PLANTED.length + 1);
    for (const number of PLANTED) {
      const finding = pane.finding(number);
      const selected = await pane.click(finding);
      expect(selected, number).toContain(number.replace('-', ''));
      for (const fact of ['In the report', 'Source table', 'Cell', 'Rule']) await expect(finding.getByText(fact, { exact: true }), `${fact} of ${number}`).toBeVisible();
      await finding.locator('button[aria-expanded]').click();
    }
    const wrong = pane.finding('63.1');
    expect(await pane.click(wrong)).toMatch(/^ACR20 response at Week 24 was achieved by 63\.1% of patients.*\.$/);
    for (const text of ['Mismatch: value', '61.3', 'Table 14.2.1']) await expect(wrong).toContainText(text);
    expect((await pane.inWord()).paragraphs).toEqual(before.paragraphs);

    for (const name of ['word_addin_opened', 'word_signed_in', 'word_verification_started', 'word_finding_selected']) await expect.poll(() => sent(name), name).not.toHaveLength(0);
    expect(JSON.stringify(['word_verification_started', 'word_finding_selected'].flatMap(sent))).not.toMatch(/63\.1|ACR20|Axiomab|docx/);
  });

  test('AXI-3070 — an accepted difference keeps its reason, for the web too', async ({ page }) => {
    const { space } = await study('Accepting');
    const pane = await ready(page, space);
    await pane.verify();
    const finding = pane.finding('77');
    await pane.click(finding);
    await finding.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(finding).toContainText('Write a justification to accept a finding.');
    await finding.getByLabel('Justification').fill('Rounded up on purpose.');
    await finding.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(finding).toContainText(/Accepted on/);
    const claims = await space.claims((await newestRun(space)).id);
    expect(claims.filter(({ decision }) => decision).map(({ text, decision }) => [text, decision!.kind, decision!.justification])).toEqual([['77', 'accept', 'Rounded up on purpose.']]);
  });

  test('AXI-3326 — a statement confirmed in the pane is verified on the web, with the same name and date, and Word is not changed', async ({ page, browser }) => {
    const { space, tables } = await study('Confirming in Word');
    const sent = await eventsOf(page);
    const pane = await ready(page, space);
    await pane.verify();
    const before = await pane.inWord();
    const run = await newestRun(space);
    const statement = pane.statements().filter({ hasText: '97, 120, 80.8' });
    expect(await pane.click(statement)).toContain('In the placebo arm, 97 of 120 patients (80.8%)');
    for (const shown of ['Does the sentence say what the table says?', 'Table 14.1.1', '97 (80.8)']) await expect(statement).toContainText(shown);
    await statement.getByRole('button', { name: /^Confirm all 3 and go to the next$/ }).click();
    await expectFigures(pane, run, 3);
    await expect(page.getByRole('status').filter({ hasText: 'Stored.' })).toContainText(`Stored. 3 of ${run.coverage.inScope} verified by a person.`);
    await expect(statement, 'confirmed ones no longer wait').toHaveCount(0);
    await expect(page.getByText('Selected in the document.'), 'the next one is open').toBeVisible();

    const confirmed = ((await space.claims(run.id)) as Array<Claim & { confirmed: boolean; decision: { decidedAt: string } | null }>).filter((claim) => claim.confirmed);
    expect(confirmed.map(({ text }) => text).sort()).toEqual(['120', '80.8', '97']);
    const [report] = await space.get<Named[]>('/documents');
    const target = { study_id: space.id, delivery_id: tables.id, document_id: report.id };
    await expect.poll(() => (sent('word_statement_confirmed') as Array<{ props: object }>).map(({ props }) => props), 'how many and where, never which')
      .toEqual([{ ...target, number_count: 3, place: 'sentence' }]);
    const web = await (await browser.newContext()).newPage();
    await space.open(web, 'scientist', `/proof-map/${run.id}`);
    await expect(web.getByTestId('coverage-verified')).toContainText(`3 of ${run.coverage.inScope} verified by a person`);
    await (await lookedUp(web, web.locator(`[data-claim-id="${confirmed[0].id}"]`))).click();
    await expect(web.getByTestId('claim-decision')).toContainText('Confirmed by Sofia Scientist');
    await expect(web.getByTestId('claim-decision')).toContainText(String(new Date(confirmed[0].decision!.decidedAt).getFullYear()));
    await web.context().close();
    expect((await pane.inWord()).paragraphs).toEqual(before.paragraphs);
  });

  test('AXI-3076 — after an edit, Re-check closes the corrected finding and keeps the accepted one', async ({ page }) => {
    const { space } = await study('Re-check');
    const pane = await ready(page, space);
    await pane.verify();
    const accepted = pane.finding('77');
    await pane.click(accepted);
    await accepted.getByLabel('Justification').fill('Rounded up on purpose.');
    await accepted.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(accepted).toContainText(/Accepted on/);

    await pane.write(edited(DRAFT, ['achieved by 63.1%', 'achieved by 61.3%']));
    const stale = pane.finding('63.1');
    await stale.locator('button[aria-expanded]').click();
    await expect(stale).toContainText('Not found in the document. The text may have changed since the check.');
    await pane.verify('Re-check');
    await expect(pane.results()).toContainText('report version 2 against delivery version 1');
    await expect(pane.finding('63.1')).toHaveCount(0);
    await expect(pane.findings()).toHaveCount(PLANTED.length);
    await pane.click(accepted);
    await expect(accepted).toContainText('Rounded up on purpose.');
    await expect(accepted).toContainText('Kept from an earlier version of the report.');
  });

  test('AXI-3076 — without a connection the last results stay, to read only and without their numbers', async ({ page }) => {
    const { space } = await study('Offline');
    const pane = await ready(page, space);
    await pane.verify();
    await page.context().setOffline(true);
    await expect(page.getByText(/You are offline\. Results as of .*read-only/)).toBeVisible();
    await expect(pane.findings()).toHaveCount(PLANTED.length + 1);
    await expect(page.getByRole('button', { name: 'Re-check', exact: true }).first()).toBeDisabled();
    await expect(pane.findings().getByText('63.1', { exact: true })).toHaveCount(0);
    await pane.findings().first().locator('button[aria-expanded]').click();
    await expect(pane.findings().first().getByRole('button', { name: 'Accept', exact: true })).toBeDisabled();
    await page.context().setOffline(false);
    await page.getByRole('button', { name: 'Try to reconnect' }).click();
    await expect(pane.finding('63.1')).toBeVisible();
  });

  test('AXI-3065, NFR3 — a 300-page report is checked from Word, and a finding of its last pages is selected there', async ({ page }, info) => {
    test.setTimeout(600_000);
    const { space } = await study('300 pages');
    const document = longReport();
    const pane = await ready(page, space, document);
    const start = Date.now();
    await pane.verify('Verify', 400_000);
    info.annotations.push({ type: 'measured', description: `${(Date.now() - start) / 1000} s from Verify to the results` });
    const run = await newestRun(space);
    await expectFigures(pane, run);

    const last = pane.findings().filter({ has: page.getByText('63.1', { exact: true }) }).last();
    expect(await pane.click(last)).toMatch(/^ACR20 response at Week 24 was achieved by 63\.1% of patients/);
    const total = paragraphsOf(document).length;
    expect(await pane.selectedParagraph(), 'the same sentence stands in every copy: this is the last').toBeGreaterThan(((COPIES - 1) / COPIES) * total);
  });

  test('AXI-3070, EC2 — a protected document is checked and its findings are selected, and the pane changes nothing in it', async ({ page }) => {
    const { space } = await study('Protected');
    const pane = await ready(page, space, protectedCopy(DRAFT));
    const before = await pane.inWord();
    await pane.verify();
    await expect(pane.findings()).toHaveCount(PLANTED.length + 1);
    for (const number of ['63.1', '124']) expect(await pane.click(pane.finding(number)), number).toContain(number);
    const accepted = pane.finding('77');
    await pane.click(accepted);
    await accepted.getByLabel('Justification').fill('Rounded up on purpose.');
    await accepted.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(accepted).toContainText(/Accepted on/);
    expect((await pane.inWord()).paragraphs).toEqual(before.paragraphs);
    expect(await pane.refused(), 'nothing was even tried').toEqual([]);
  });

  test('AXI-3070 AXI-3076 — selecting, accepting and checking again are counted, with ids only', async ({ page }) => {
    const { space, tables } = await study('Axiomab counted');
    const sent = await eventsOf(page);
    const pane = await ready(page, space);
    await pane.verify();
    const { id: runId } = await newestRun(space);
    const [report] = await space.get<Named[]>('/documents');
    const target = { study_id: space.id, delivery_id: tables.id, document_id: report.id };
    const claim = (await space.claims(runId)).find(({ text, status }) => text === '77' && status === 'mismatch')!;
    const finding = pane.finding('77');
    await pane.click(finding);
    await finding.getByLabel('Justification').fill('Rounded up on purpose.');
    await finding.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(finding).toContainText(/Accepted on/);
    await pane.write(edited(DRAFT, ['achieved by 63.1%', 'achieved by 61.3%']));
    await pane.verify('Re-check');
    const expected = { word_finding_selected: { ...target, finding_id: claim.id }, word_finding_accepted: { ...target, finding_id: claim.id }, word_recheck_started: target };
    for (const [event, props] of Object.entries(expected)) {
      await expect.poll(() => sent(event), event).toHaveLength(1);
      expect((sent(event)[0] as { props?: object }).props, event).toEqual(props);
    }
    expect(JSON.stringify(Object.keys(expected).flatMap(sent))).not.toMatch(/axiomab|rounded up|report-draft|63\.1|@agents/i);
  });
});

test.describe('The annotated copy, where Word takes no add-in', { tag: ['@SI-018', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 240_000 });

  test('AXI-3080 — the copy holds the counts and one comment for each finding, on its own sentence, and the text of the original', async ({ page }) => {
    const person = await signatory();
    const space = await ReportSpace.open(person, 'Annotated');
    const report = await space.addReport('report-draft-1.docx');
    const run = await space.verify(report.id, (await space.addTables('tables-delivery-1.zip')).id);
    const sent = await eventsOf(page);
    await space.open(page, 'scientist', `/proof-map/${run.id}`);
    await page.getByRole('button', { name: /^Export/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Export this verification' });
    const copy = await downloadOf(page, () => dialog.getByRole('button', { name: 'Word (.docx)' }).click());
    expect(copy.name).toMatch(/annotated.*\.docx$/);
    await expect(dialog.getByTestId('annotation-outcome')).toBeVisible();

    const files = unzip(copy.data);
    const all = [...files['word/comments.xml'].toString().matchAll(/<w:comment [^>]*w:id="(\d+)".*?<\/w:comment>/gs)];
    expect(all[0][0].replace(/<[^>]*>/g, ' ')).toContain(`Verified by a person: 0`);
    // The numbers nobody confirmed have comments of their own (AXI-3325): `unconfirmed-numbers.spec.ts` of AXI-3015.
    const comments = all.slice(1).filter(([xml]) => !xml.replace(/<[^>]*>/g, ' ').includes('Not confirmed by a person:'));
    expect(comments).toHaveLength(run.counts.mismatch + run.counts.unmatched);
    const sentenceOf = (id: string) => files[DOCUMENT].toString().match(new RegExp(`<w:commentRangeStart w:id="${id}"/>(.*?)<w:commentRangeEnd w:id="${id}"/>`, 's'))![1].replace(/<[^>]*>/g, '');
    const { paragraphs } = await space.outline(report.id);
    const sentences = paragraphs.flatMap(({ sentences: own }) => own);
    const findings = (await space.claims(run.id)).filter(({ status }) => ['mismatch', 'unmatched'].includes(status));
    const wanted = findings.flatMap(({ sentenceAnchor }) => sentences.filter(({ anchor }) => anchor === sentenceAnchor).map(({ text }) => text));
    // A number of a table stands in no sentence: its comment is on its cell, or on the heading of its column.
    const inTables = findings.filter(({ sentenceAnchor }) => sentenceAnchor === null);
    const marked = comments.map(([, id]) => sentenceOf(id).trim());
    const cells = marked.filter((text) => !wanted.includes(text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')));
    expect(cells).toHaveLength(inTables.length);
    for (const { text } of inTables) expect(cells.some((cell) => cell.includes(text)), `the cell or heading with ${text}`).toBe(true);
    expect(marked.filter((text) => !cells.includes(text)).sort()).toEqual(wanted.map((text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')).sort());
    expect(comments.find(([, id]) => sentenceOf(id).includes('63.1'))![0].replace(/<[^>]*>/g, '')).toContain('61.3');
    expect(paragraphsOf(copy.data)).toEqual(paragraphsOf(DRAFT));
    await expect.poll(() => sent('report_annotated_copy_exported')).toHaveLength(1);
    await person.api.dispose();
  });
});
