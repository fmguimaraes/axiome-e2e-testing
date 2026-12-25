import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { NO_STACK, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import { claimsIn, downloadOf, ReportSpace, signatory, type Named, type Run } from '../AXI-3013/harness/reports';
import { unzip } from '../AXI-3013/harness/zip';
import { acknowledgeAll, confirmNumbers, countsOf, identityOf, signOnPage, typeIdentity, type Counts } from './harness/signing';

/** AXI-3325 (FR24, FR33): what is signed says how many numbers a person confirmed, and how many only the rules found. */
interface Section { sectionAnchor: string; path: string[]; contentHash: string; counts: Counts | null; state: string; signoff: { counts: Counts | null } | null }
interface Certificate { content: { schemaVersion: string; counts: Counts & { found: number }; coverage: object; sectionSignoffs: Array<{ counts: Counts | null }> } }

const HEADING = '5 Study Patients';
const SENTENCE = 'In the placebo arm, 97 of 120 patients';
const signedText = ({ confirmed, unconfirmed, open }: Counts) => `When signed: ${confirmed} verified, ${unconfirmed} not confirmed, ${open} open`;
const flat = (text: string) => text.replace(/\s+/g, ' ');

test.describe('Signing with numbers nobody has confirmed', { tag: ['@SI-088', '@SI-010', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let person: Person;
  test.beforeAll(async () => {
    if (PASSWORD) person = await signatory();
  });
  test.afterAll(async () => { await person?.api.dispose(); });

  async function checked(title: string): Promise<{ space: ReportSpace; report: Named; run: Run }> {
    const space = await ReportSpace.open(person, title);
    const [report, tables] = [await space.addReport('report-draft-1.docx'), await space.addTables('tables-delivery-1.zip')];
    return { space, report, run: await space.verify(report.id, tables.id) };
  }
  const overview = (space: ReportSpace) => space.get<{ signableRunId: string; sections: Section[] }>('/section-signoffs');
  const section = async (space: ReportSpace) => (await overview(space)).sections.find(({ path }) => path.at(-1) === HEADING)!;
  const found = async (space: ReportSpace, report: Named, run: Run) => (await claimsIn(space, report.id, run.id, SENTENCE)).filter(({ status }) => status === 'verified');

  test('AC13 — the counts are shown before a section is signed, have to be acknowledged, and stay as they were', async ({ page }) => {
    const { space, report, run } = await checked('Counts of a section');
    const numbers = await found(space, report, run);
    await confirmNumbers(space, run.id, numbers);
    const { counts } = await section(space);
    expect(counts).toMatchObject({ confirmed: numbers.length, open: 1 });
    expect(counts!.unconfirmed).toBeGreaterThan(0);

    await space.open(page, 'scientist', '?tab=signoff');
    await page.getByRole('button', { name: `Sign ${HEADING}` }).click();
    const dialog = page.getByRole('dialog', { name: 'Sign off a section' });
    await expect(dialog.getByTestId('signing-counts')).toContainText(new RegExp(`Verified by a person\\s*${counts!.confirmed}\\D`));
    await expect(dialog.getByTestId('signing-counts')).toContainText(new RegExp(`Only found by the rules, not confirmed\\s*${counts!.unconfirmed}\\D`));
    await dialog.getByRole('radio', { name: 'Reviewer' }).check();
    await typeIdentity(page, identityOf(person));
    const button = dialog.getByRole('button', { name: 'Sign this section' });
    await expect(button, 'nobody acknowledged them yet').toBeDisabled();
    await dialog.getByTestId('acknowledge-unconfirmed').check();
    await button.click();
    await expect(dialog).toHaveCount(0);
    const row = page.getByTestId('signoff-row').filter({ hasText: HEADING });
    await expect(row.getByTestId('signed-counts')).toHaveText(signedText(counts!));

    // Confirming more afterwards does not change what was signed.
    const others = (await claimsIn(space, report.id, run.id, '108 of 124 patients')).filter(({ status }) => status === 'verified');
    await confirmNumbers(space, run.id, others);
    const now = await section(space);
    expect(now).toMatchObject({ state: 'signed', signoff: { counts } });
    expect(now.counts!.confirmed).toBe(counts!.confirmed + others.length);
    await page.reload();
    await expect(row.getByTestId('signed-counts')).toHaveText(signedText(counts!));
  });

  test('FR24 — a number confirmed while the dialog is open refuses the signature, and the new counts are shown', async ({ page }) => {
    const { space, report, run } = await checked('Changed meanwhile');
    await space.open(page, 'scientist', '?tab=signoff');
    await page.getByRole('button', { name: `Sign ${HEADING}` }).click();
    const dialog = page.getByRole('dialog', { name: 'Sign off a section' });
    await expect(dialog.getByTestId('signing-counts')).toBeVisible();
    await confirmNumbers(space, run.id, await found(space, report, run));
    await dialog.getByRole('radio', { name: 'Reviewer' }).check();
    await typeIdentity(page, identityOf(person));
    await dialog.getByTestId('acknowledge-unconfirmed').check();
    await dialog.getByRole('button', { name: 'Sign this section' }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    const { counts, state } = await section(space);
    expect(state).toBe('unsigned');
    await expect(dialog.getByTestId('signing-counts')).toContainText(new RegExp(`Verified by a person\\s*${counts!.confirmed}\\D`));
    await expect(dialog.getByTestId('acknowledge-unconfirmed'), 'the new counts were not acknowledged').not.toBeChecked();
  });

  test('FR24 — a program that does not know the counts signs and certifies nothing, and is told the counts', async () => {
    const { space, run } = await checked('Older program');
    const { sectionAnchor, contentHash, counts } = await section(space);
    const post = (rest: string, data: object) => person.api.post(space.path(rest), { data: { runId: run.id, ...data, ...identityOf(person) } });
    const openClaimIds = (await space.claims(run.id, '?status=mismatch')).map(({ id }) => id);
    const answers = [
      [await post('/section-signoffs', { sectionAnchor, contentHash, meaning: 'reviewer' }), counts],
      [await post('/certificates', { openClaimIds }), await countsOf(space, run.id)],
    ] as const;
    for (const [answer, expected] of answers) {
      expect(answer.status()).toBe(409);
      const body = await answer.text();
      expect(body).toContain('REPORT_COUNTS_NOT_ACKNOWLEDGED');
      expect(body).toContain(`"unconfirmed":${expected!.unconfirmed}`);
    }
    expect((await section(space)).state).toBe('unsigned');
    expect(await space.get<object[]>('/certificates')).toEqual([]);
  });

  test('AC13 FR33 — the certificate holds the counts on the page, in the PDF and in the JSON', async ({ page }, info) => {
    const { space, report, run } = await checked('Counts of a certificate');
    await confirmNumbers(space, run.id, await found(space, report, run));
    const [counts, ofSection] = [await countsOf(space, run.id), (await section(space)).counts!];
    await space.open(page, 'scientist', '?tab=signoff');
    await signOnPage(page, HEADING, identityOf(person));
    await space.open(page, 'scientist', '/certificates/new');
    await acknowledgeAll(page, (await space.claims(run.id, '?status=mismatch')).length);
    await typeIdentity(page, identityOf(person));
    await page.getByRole('button', { name: 'Issue the certificate' }).click();
    const shown = page.getByTestId('certificate-page');
    await expect(shown).toBeVisible({ timeout: 60_000 });
    await expect(shown).toContainText(`${counts.confirmed} of ${run.coverage.inScope} verified by a person`);
    await expect(shown.getByTestId('signed-counts')).toHaveText(signedText(ofSection));
    await expect(shown).not.toContainText(/proven/i);

    const [{ id }] = await space.get<Named[]>('/certificates');
    const { content } = await space.get<Certificate>(`/certificates/${id}`);
    expect(content).toMatchObject({ schemaVersion: '2', counts: { ...counts, found: counts.confirmed + counts.unconfirmed }, sectionSignoffs: [{ counts: ofSection }] });

    const pdf = await downloadOf(page, () => page.getByRole('button', { name: /Download PDF/i }).click());
    const json = await downloadOf(page, () => page.getByRole('button', { name: /Download JSON/i }).click());
    writeFileSync(info.outputPath('certificate.pdf'), pdf.data);
    const text = flat(execFileSync('pdftotext', ['-layout', info.outputPath('certificate.pdf'), '-']).toString());
    for (const count of [counts.confirmed, counts.unconfirmed]) expect(text).toMatch(new RegExp(`\\b${count}\\b`));
    expect(text).toMatch(/not confirmed/i);
    expect(text).not.toMatch(/proven/i);
    expect(json.data.toString()).toMatch(new RegExp(`"unconfirmed":\\s*${counts.unconfirmed}\\b`));
  });

  test('FR33 — the annotated copy begins with the counts, with one comment for each sentence nobody confirmed; the QC report lists the numbers', async ({ page }, info) => {
    const { space, report, run } = await checked('Counts in the exports');
    await confirmNumbers(space, run.id, await found(space, report, run));
    const counts = await countsOf(space, run.id);
    await space.open(page, 'scientist', `/proof-map/${run.id}`);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export this verification' });
    const copy = await downloadOf(page, () => dialog.getByRole('button', { name: 'Word (.docx)' }).click());
    const comments = [...unzip(copy.data)['word/comments.xml'].toString().matchAll(/<w:comment .*?<\/w:comment>/gs)].map(([xml]) => xml.replace(/<[^>]*>/g, ' ').replace(/&quot;/g, '"'));
    for (const said of [`Verified by a person: ${counts.confirmed}`, `not confirmed by a person: ${counts.unconfirmed}`]) expect(flat(comments[0])).toContain(said);
    const open = comments.filter((comment) => comment.includes('Not confirmed by a person:'));
    const ofSentence = open.filter((comment) => /"108".*"124"|"124".*"108"/.test(comment));
    expect(ofSentence.length, 'one comment holds all numbers of its sentence').toBeGreaterThan(0);
    expect(open.length).toBeLessThan(counts.unconfirmed);
    expect(open.filter((comment) => /"97".*"120".*"80\.8"/.test(comment)), 'nothing on what was confirmed').toEqual([]);

    const pdf = await downloadOf(page, () => dialog.getByRole('button', { name: /PDF/ }).first().click());
    const sheet = await downloadOf(page, () => dialog.getByRole('button', { name: /Excel|xlsx|Spreadsheet/i }).first().click());
    writeFileSync(info.outputPath('qc.pdf'), pdf.data);
    expect(flat(execFileSync('pdftotext', ['-layout', info.outputPath('qc.pdf'), '-']).toString())).toMatch(/not confirmed/i);
    expect(unzip(sheet.data)['xl/workbook.xml'].toString()).toContain('Not confirmed');
  });
});
