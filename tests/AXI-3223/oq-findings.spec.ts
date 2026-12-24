import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { NO_STACK, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import { API, fixture, type Named, read, ReportSpace, signatory } from '../AXI-3013/harness/reports';
import { check, type Checked, type Judged, numberIn, packageHash, readTablesAgain, REPORT, sha256, TABLES } from './harness/planted';
import { rowsOf } from './harness/sheet';
import { issueCertificate, signSection } from './harness/signing';

/** AXI-3223: what the operational cases on findings and certificates did not show yet (Number-Verifier-And-Proof-Map, Re-cut-Impact-Signoff-And-Certificate). */
interface History { state: string; text: string; entries: Array<{ kind: string; actor: string; at: string; justification: string | null }> }
interface Certificate extends Named {
  isValid: boolean; contentHash: string; issuedBy: string;
  invalidation: { reason: string; invalidatedAt: string; newerVersion: number } | null;
  content: Record<string, unknown> & { openFindings: Array<{ claimId: string; status: string }> };
}

const HEADACHE = 'Headache was reported in 13 patients';
const EXPOSURE = '8 Extent of Exposure';
const WHY = 'Counted by a medical reviewer.';
const SIGNER = 'Sofia Scientist';
/** A little slack for the clock of the stack. */
const isBetween = (moment: string, from: number) => Date.parse(moment) > from - 5_000 && Date.parse(moment) < Date.now() + 5_000;

/** The text of a PDF cell by cell, without its spaces, because a line can break anywhere. */
async function wordsOfPdf(space: ReportSpace, rest: string, path: string): Promise<string> {
  const pdf = await space.person.api.get(space.path(rest));
  expect(pdf.status()).toBe(200);
  writeFileSync(path, await pdf.body());
  return execFileSync('pdftotext', ['-raw', path, '-']).toString().replace(/\s+/g, '');
}

test.describe('Operational cases: findings and certificates', () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let person: Person;
  let userId: string;

  test.beforeAll(async () => {
    if (!PASSWORD) return;
    person = await signatory();
    userId = (await read<Named>(person.api.get(`${API}/auth/me`))).id;
  });
  test.afterAll(() => person?.api.dispose());

  const checked = async (title: string) => check(await ReportSpace.open(person, title));
  const decide = ({ space, run }: Checked, claim: Judged, body: object) => space.post<Judged>(`/verification-runs/${run.id}/claims/${claim.id}/decisions`, body);
  const certificateOf = (space: ReportSpace, id: string) => space.get<Certificate>(`/certificates/${id}`);

  test('FR15, OQ-16 — an accepted finding keeps who accepted it and when, and the page shows it', async ({ page }) => {
    const study = await checked('Acceptance');
    const from = Date.now();
    await decide(study, await numberIn(study, HEADACHE, '13'), { kind: 'accept', justification: WHY });
    const { decision } = await numberIn(study, HEADACHE, '13');
    expect(decision).toMatchObject({ kind: 'accept', justification: WHY, decidedBy: userId });
    expect(isBetween(decision!.decidedAt, from), decision!.decidedAt).toBe(true);

    await study.space.open(page, 'scientist', `/proof-map/${study.run.id}`);
    await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: /Mismatch/ }).click();
    const accepted = page.getByTestId('proof-document').getByRole('button', { name: '13, Mismatch, Value, Accepted' });
    await expect(async () => {
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(accepted, 'only what is on the screen is in the page').toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 60_000 });
    await accepted.click();
    const shown = page.getByTestId('claim-decision');
    const day = new Date(decision!.decidedAt);
    await expect(shown).toContainText(/^Accepted by Sofia/);
    await expect(shown).toContainText(new RegExp(`(?<!\\d)${day.getDate()}(?!\\d)[^\\d]*${day.getFullYear()}`));
  });

  test('FR16, OQ-16 — a number that is pointed to another cell is judged again against that cell', async () => {
    const study = await checked('Another cell');
    const headache = await numberIn(study, HEADACHE, '13');
    expect(headache).toMatchObject({ status: 'mismatch', expectedValues: ['11'] });
    const right = (await numberIn(study, 'Injection site reaction', '13')).source!;
    const wrong = (await numberIn(study, 'achieved by 76 patients', '76')).source!;
    const pointTo = ({ tableRowId, cellId }: typeof right) => decide(study, headache, { kind: 'reassign', tableRowId, cellId });

    await pointTo(wrong);
    expect(await numberIn(study, HEADACHE, '13')).toMatchObject({ status: 'mismatch', source: { cellId: wrong.cellId }, expectedValues: ['76'] });
    await pointTo(right);
    expect(await numberIn(study, HEADACHE, '13')).toMatchObject({ status: 'verified', mismatchType: null, source: { cellId: right.cellId }, decision: { kind: 'reassign', decidedBy: userId } });
  });

  test('FR18, OQ-17 — the QC report gives place, type, status, decision and person of every finding, in both files', async ({}, info) => {
    const study = await checked('QC report');
    await decide(study, await numberIn(study, HEADACHE, '13'), { kind: 'accept', justification: WHY });
    const { space, run } = study;
    const file = await person.api.get(space.path(`/verification-runs/${run.id}/qc-report?format=xlsx`));
    expect(file.status(), await file.text()).toBe(200);
    const rows = rowsOf(await file.body(), 'Findings');
    const mismatches = (await space.claims(run.id, '?status=mismatch')) as Judged[];
    expect(rows.map((row) => row.Number).sort()).toEqual(mismatches.map(({ text }) => text).sort());
    for (const row of rows) for (const column of ['Location', 'Sentence', 'Status', 'Mismatch type', 'Decision']) expect(row[column], `${column} of ${row.Number}`).toMatch(/\S/);

    const accepted = rows.find((row) => row.Number === '13' && row.Sentence.includes('Headache'))!;
    expect(accepted).toMatchObject({ 'Mismatch type': 'value', Expected: '11', Decision: 'Accepted', Justification: WHY, 'Decided by (id)': userId });
    expect(accepted.Status).toMatch(/^mismatch$/i);
    expect(accepted['Decided by']).toContain('Sofia');
    expect(accepted['Decided at']).toMatch(/^20\d\d-\d\d-\d\d \d\d:\d\d UTC$/);
    expect(rows.filter((row) => row.Decision === 'Open')).toHaveLength(mismatches.length - 1);

    const lost = rowsOf(await file.body(), 'Unmatched');
    const unmatched = await space.claims(run.id, '?status=unmatched');
    expect(unmatched.length, 'the draft has a number without a source').toBeGreaterThan(0);
    expect(lost.map((row) => row.Number).sort()).toEqual(unmatched.map(({ text }) => text).sort());
    for (const row of lost) {
      for (const column of ['Location', 'Sentence', 'Status', 'Reason']) expect(row[column], `${column} of ${row.Number}`).toMatch(/\S/);
      expect(row.Decision).toBe('Open');
    }

    // The PDF has one card for each finding, with a line for each column that is not empty.
    const text = await wordsOfPdf(space, `/verification-runs/${run.id}/qc-report?format=pdf`, info.outputPath('qc-report.pdf'));
    for (const row of [...rows, ...lost]) {
      const card = Object.entries(row).filter(([, value]) => value !== '').map(([column, value]) => column + value).join('');
      expect(text, `the card of ${row.Number}`).toContain(card.replace(/\s+/g, ''));
    }
  });

  test('FR18, OQ-17 — after the tables were read again the QC report is refused, until the report is checked again', async () => {
    const { space, report, tables, run } = await checked('Read again');
    const ask = (runId: string, format: string) => person.api.get(space.path(`/verification-runs/${runId}/qc-report?format=${format}`));
    expect((await ask(run.id, 'xlsx')).status()).toBe(200);
    await readTablesAgain(space, tables.id);
    for (const format of ['pdf', 'xlsx']) {
      const refused = await ask(run.id, format);
      expect(refused.status()).toBe(409);
      expect(await refused.text()).toContain('REPORT_RUN_STALE');
    }
    const again = await space.verify(report.id, tables.id);
    for (const format of ['pdf', 'xlsx']) expect((await ask(again.id, format)).status()).toBe(200);
  });

  test('FR9, OQ-23 — the history of a finding says that it was accepted, by whom, when and why', async () => {
    const study = await checked('Accepted in the history');
    const from = Date.now();
    await decide(study, await numberIn(study, HEADACHE, '13'), { kind: 'accept', justification: WHY });
    const found = (await study.space.get<History[]>('/finding-history')).filter(({ entries }) => entries.some(({ kind }) => kind === 'accepted'));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ state: 'accepted', text: '13' });
    expect(found[0].entries.map(({ kind }) => kind)).toEqual(['opened', 'accepted']);
    const accepted = found[0].entries[1];
    expect(accepted).toMatchObject({ actor: userId, justification: WHY });
    expect(isBetween(accepted.at, from), accepted.at).toBe(true);
  });

  test('FR11, OQ-24 — a certificate holds every part it must hold, and its PDF says the same', async ({}, info) => {
    const study = await checked('Parts of a certificate');
    const { space, report, tables, run } = study;
    await decide(study, await numberIn(study, HEADACHE, '13'), { kind: 'accept', justification: WHY });
    const signed = await signSection(space, EXPOSURE);
    const from = Date.now();
    const { id } = await issueCertificate(space, run.id);
    const { content, contentHash } = await certificateOf(space, id);
    const hashes = { report: sha256(fixture(REPORT)), tables: packageHash(fixture(TABLES)) };
    expect(content).toMatchObject({
      study: { studyRef: 'AXB-301', reportSpaceName: space.name, projectId: person.place.projectId },
      report: { documentId: report.id, version: 1, sha256: hashes.report },
      deliveries: [{ deliveryId: tables.id, version: 1, sha256: hashes.tables }],
      verification: { runId: run.id, verifierVersion: run.verifierVersion, conventionsHash: run.conventionsHash, resultHash: run.resultHash },
      coverage: run.coverage,
      counts: run.counts,
      acceptedFindings: [{ text: '13', justification: WHY, acceptedBy: userId }],
      sectionSignoffs: [{ sectionAnchor: signed.sectionAnchor, contentHash: signed.contentHash, signedBy: userId, printedName: SIGNER, meaning: 'approver', documentVersion: 1, deliveryVersion: 1 }],
      issuedBy: userId, issuerPrintedName: SIGNER, issuerMeaning: 'issued_by',
    });
    // Open are the numbers that differ, but for the accepted one, and those that no table explains.
    const { mismatch, unmatched } = run.counts;
    expect(content.openFindings.map(({ status }) => status).sort()).toEqual([...Array(mismatch - 1).fill('mismatch'), ...Array(unmatched).fill('unmatched')]);
    expect(isBetween(content.issuedAt as string, from)).toBe(true);

    const open = (await space.claims(run.id)).filter(({ status, decision }) => ['mismatch', 'unmatched'].includes(status) && decision === null);
    expect(content.openFindings.map(({ claimId }) => claimId).sort()).toEqual(open.map((claim) => claim.id).sort());

    const text = await wordsOfPdf(space, `/certificates/${id}/file?format=pdf`, info.outputPath('certificate.pdf'));
    const { verified, inScope } = run.coverage;
    const counted = `Verified${verified}Mismatch${mismatch}Nosourcefound${unmatched}Outofscope${run.counts.outOfScope}`;
    const findings = [`Openfindings(${open.length})`, 'Acceptedfindings(1)', WHY.replace(/\s+/g, '')];
    const issued = `Issuedby${SIGNER}(${userId}),${(content.issuedAt as string).replace(/^(\S+)T(\d\d:\d\d:\d\d)\.\d+Z$/, '$1$2UTC')}`.replace(/\s/g, '');
    const said = ['AXB-301', hashes.report, hashes.tables, run.verifierVersion, run.conventionsHash, run.resultHash, `${verified}of${inScope}`, 'ExtentofExposure', issued, contentHash, counted, ...findings];
    for (const part of said) expect(text).toContain(part);
  });

  test('FR13, OQ-24 — a new version of the report ends the certificate, and it says why', async () => {
    const { space, run } = await checked('New report version');
    const { id } = await issueCertificate(space, run.id);
    expect(await certificateOf(space, id)).toMatchObject({ isValid: true, invalidation: null });
    const from = Date.now();
    await space.addReport('report-draft-2.docx');
    const { isValid, invalidation } = await certificateOf(space, id);
    expect({ isValid, invalidation }).toMatchObject({ isValid: false, invalidation: { reason: 'newer_report_version', newerVersion: 2 } });
    expect(isBetween(invalidation!.invalidatedAt, from)).toBe(true);
  });

  test('FR13, OQ-24 — reading the same files again keeps the certificate; another reading of the tables ends it', async () => {
    const { space, report, tables, run } = await checked('New reading');
    const { id } = await issueCertificate(space, run.id);
    for (const rest of [`/documents/${report.id}`, `/deliveries/${tables.id}`]) {
      await read(person.api.post(space.path(`${rest}/ingest`)));
      await expect.poll(async () => (await space.get<{ ingestionStatus: string }>(rest)).ingestionStatus, { timeout: 120_000 }).toBe('ingested');
    }
    expect(await certificateOf(space, id), 'the reading is the same').toMatchObject({ isValid: true, invalidation: null });

    await readTablesAgain(space, tables.id);
    expect(await certificateOf(space, id)).toMatchObject({ isValid: false, invalidation: { reason: 'table_delivery_read_again', newerVersion: 1 } });
  });
});
