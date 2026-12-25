import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { NO_STACK, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import {
  API, claimsIn, colleague, downloadOf, fixture, isPdf, ReportSpace, signatory, type Claim, type Named, type Run,
} from '../AXI-3013/harness/reports';
import { unzip, zipOf } from '../AXI-3013/harness/zip';
import { agentOf, HAS_RUN_TOKENS, NO_RUN_TOKENS } from './harness/agent-run';
import { acknowledgeAll, countsOf, identityOf, signatureOf, signOnPage, typeIdentity, type Counts } from './harness/signing';

/** Epic AXI-3015 (re-cut impact, sign-off, certificate). What the second delivery changes: `PLANTED-ERRORS.txt`. */
interface TableRef { tableId: string; number: string | null }
interface Recut extends Named {
  status: string; toDeliveryId: string; isImpactComplete: boolean | null; isSuperseded: boolean; diffHash: string; reverificationRunId: string | null;
  unpairedOld: TableRef[]; unpairedNew: TableRef[]; proposals: Array<{ oldTableId: string; newTableId: string }>;
}
interface ComparedTable { ordinal: number; change: string; new: TableRef | null; cellCounts: Record<string, number>; footnotes: Array<{ change: string; text: string }> }
interface Cell { change: string; oldValue: string | null; newValue: string | null }
interface AffectedClaim { text: string; state: string; before: { status: string }; after: { status: string; expectedValues: string[] } | null }
interface Impact { isImpactComplete: boolean; sections: Array<{ path: string[]; sentences: Array<{ claims: AffectedClaim[] }> }> }
/** Who signed, as it was at that moment, and what the signature means (FR20, FR21). */
interface Mark { printedName: string; meaning: string; confirmationMethod: string; confirmedAt: string }
interface Signoff extends Mark { documentVersion: number; deliveryVersion: number; signedBy: string; signedAt: string; withdrawal: { reason: string } | null }
interface Section { sectionAnchor: string; path: string[]; contentHash: string; counts: Counts | null; state: string; hasContent: boolean; signoff: Signoff | null }
interface Overview { signableRunId: string | null; sections: Section[] }
interface Certificate extends Named {
  isValid: boolean; contentHash: string; validityToken: string | null; invalidation: { reason: string } | null;
  content: { openFindings: Array<{ text: string }>; acceptedFindings: Array<{ text: string; justification: string }>; sectionSignoffs: Array<Pick<Mark, 'printedName' | 'meaning'>>; issuerPrintedName: string; issuerMeaning: string; report: { sha256: string }; deliveries: unknown[]; verification: { resultHash: string } };
}

const ACR50 = 'ACR50 response at Week 24 was achieved by 45 patients';
const rewritten = (file: string, change: (name: string, text: string) => string): Buffer =>
  zipOf(Object.fromEntries(Object.entries(unzip(fixture(file))).map(([name, data]) => [name, Buffer.from(change(name, data.toString('latin1')), 'latin1')])));
/** The second delivery with one table under another number. */
const renumbered = () => rewritten('tables-delivery-2.zip', (name, text) => (name === 't_14_2_2_das28.rtf' ? text.replaceAll('14.2.2', '14.2.7') : text));
/** A delivery that says the same but is not the same file. */
const withNote = (file: string, note: string) => zipOf({ ...unzip(fixture(file)), 'logs/delivery.log': Buffer.from(note) });
const reworded = () => {
  const files = unzip(fixture('report-draft-1.docx'));
  const text = files['word/document.xml'].toString();
  const other = text.replace('The safety profile was consistent with the class.', 'The safety profile was in line with the class.');
  expect(other).not.toBe(text);
  return zipOf({ ...files, 'word/document.xml': Buffer.from(other) });
};

test.describe('A new delivery, sign-offs and certificates', { tag: ['@SI-088', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let person: Person;
  let member: Person;

  test.beforeAll(async () => {
    if (!PASSWORD) return;
    [person, member] = [await signatory(), await colleague()];
  });
  test.afterAll(async () => {
    await person?.api.dispose();
    await member?.api.dispose();
  });

  async function verifiedReport(title: string): Promise<{ space: ReportSpace; report: Named; first: Named; run: Run }> {
    const space = await ReportSpace.open(person, title);
    const [report, first] = [await space.addReport('report-draft-1.docx'), await space.addTables('tables-delivery-1.zip')];
    return { space, report, first, run: await space.verify(report.id, first.id) };
  }

  /** The comparison that starts by itself once a newer delivery has been read. */
  async function recutTo(space: ReportSpace, deliveryId: string): Promise<Recut> {
    const latest = async () => (await space.get<Recut[]>('/recuts')).find((recut) => recut.toDeliveryId === deliveryId && !recut.isSuperseded);
    await expect.poll(async () => (await latest())?.status, { timeout: 120_000 }).toBe('completed');
    const recut = (await latest())!;
    if (recut.reverificationRunId) await space.untilVerified(recut.reverificationRunId);
    return recut;
  }

  const overview = (space: ReportSpace) => space.get<Overview>('/section-signoffs');
  const section = async (space: ReportSpace, heading: string) => (await overview(space)).sections.find(({ path }) => path.at(-1) === heading)!;
  async function sign(space: ReportSpace, heading: string, status?: number): Promise<unknown> {
    const { signableRunId } = await overview(space);
    const { sectionAnchor, contentHash, counts } = await section(space, heading);
    return space.post('/section-signoffs', { runId: signableRunId, sectionAnchor, contentHash, acknowledgedCounts: counts, meaning: 'approver', ...identityOf(space.person) }, status);
  }
  const openMismatches = async (space: ReportSpace, runId: string) =>
    (await space.claims(runId, '?status=mismatch')).filter(({ decision }) => decision?.kind !== 'accept').map(({ id }) => id);

  test('AXI-3020 AXI-3021 — a second delivery is compared cell by cell, and the sentences it makes wrong are listed', async () => {
    const { space } = await verifiedReport('Second delivery');
    const second = await space.addTables('tables-delivery-2.zip');
    const recut = await recutTo(space, second.id);
    expect(recut).toMatchObject({ isImpactComplete: true, diffHash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    const tables = await space.get<ComparedTable[]>(`/recuts/${recut.id}/tables`);
    expect(tables.filter(({ change }) => change === 'changed').map((table) => table.new?.number).sort()).toEqual(['14.2.1', '14.3.1', '14.3.2']);
    expect(tables.filter(({ change }) => change === 'unchanged')).toHaveLength(6);
    const responders = tables.find((table) => table.new?.number === '14.2.1')!;
    const { cells } = await space.get<{ cells: Cell[] }>(`/recuts/${recut.id}/tables/${responders.ordinal}`);
    expect(cells).toContainEqual(expect.objectContaining({ change: 'changed', oldValue: '45 (36.3)', newValue: '46 (37.1)' }));

    const { sections } = await space.get<Impact>(`/recuts/${recut.id}/impact`);
    const wrong = sections.flatMap(({ path, sentences }) => sentences.flatMap(({ claims }) => claims
      .filter(({ after }) => after?.status === 'mismatch').map(({ text, before, after }) => [path.at(-1), text, before.status, after!.expectedValues[0]])));
    expect(wrong).toContainEqual(['7.1 Primary Endpoint', '45', 'verified', '46']);
    expect(wrong).toContainEqual(['9.1 Overview of Adverse Events', '6', 'verified', '7']);
    expect(wrong).toContainEqual(['9.2 Common Adverse Events', '17', 'verified', '18']);
    expect(sections.map(({ path }) => path.at(-1))).not.toContain('8 Extent of Exposure');
  });

  test('AXI-3020 AXI-3021 — a changed footnote is reported and touches no sentence', async () => {
    const { space } = await verifiedReport('Footnote');
    const note = String.raw`\pard\plain\f0\fs16 Note: Weeks are counted from the first dose.\par`;
    const changed = rewritten('tables-delivery-1.zip', (name, content) => (name === 't_14_1_3_exposure.rtf' ? content.replace(/\}\s*$/, () => `${note}\n}`) : content));
    const recut = await recutTo(space, (await space.addTables(changed)).id);
    const table = (await space.get<ComparedTable[]>(`/recuts/${recut.id}/tables`)).find((each) => each.new?.number === '14.1.3')!;
    expect(table).toMatchObject({ change: 'footnotes_only', footnotes: expect.arrayContaining([expect.objectContaining({ change: 'added' })]) });
    expect((await space.get<Impact>(`/recuts/${recut.id}/impact`)).sections).toEqual([]);
  });

  test('AXI-3022 AXI-3020 AXI-3021 — a renumbered table is never matched by itself; a person confirms it and the impact is computed again', async ({ page }) => {
    const { space } = await verifiedReport('Renumbered');
    const second = await space.addTables(renumbered());
    const recut = await recutTo(space, second.id);
    expect(recut.isImpactComplete).toBe(false);
    expect(recut.unpairedOld.map(({ number }) => number)).toEqual(['14.2.2']);
    expect(recut.proposals).toHaveLength(1);

    await space.open(page, 'scientist', `/recuts/${recut.id}`);
    await expect(page.getByTestId('impact-summary')).toContainText('The impact is not fully known yet');
    const table = page.getByRole('button', { name: /Table 14\.2\.1/ }).first();
    await table.click();
    await expect(page.getByTestId('changed-cell').filter({ hasText: '46 (37.1)' })).toContainText('45 (36.3)');
    await table.click();
    await expect(page.getByTestId('affected-sentence').filter({ hasText: ACR50 })).toContainText('46');

    const pairing = page.getByTestId('pairing-panel');
    await pairing.getByRole('button', { name: /^Use the suggestion for/ }).click();
    await pairing.getByRole('button', { name: 'Confirm 1 table' }).click();
    await expect(page.getByTestId('impact-summary')).toContainText(/are affected/, { timeout: 120_000 });
    await expect(page.getByTestId('pairing-panel')).toHaveCount(0);
    const again = await recutTo(space, second.id);
    expect(again.id).not.toBe(recut.id);
    expect(again).toMatchObject({ isImpactComplete: true, unpairedOld: [], unpairedNew: [] });
  });

  test('AC11 FR19 FR20 FR21 AXI-3270 AXI-3024 AXI-3029 — a section is signed on the page, and a later delivery withdraws only the signature it affects', async ({ page }) => {
    const { space } = await verifiedReport('Signatures');
    await space.open(page, 'scientist', '?tab=signoff');
    await signOnPage(page, '7.1 Primary Endpoint', identityOf(person), 'Reviewer');
    await signOnPage(page, '8 Extent of Exposure', identityOf(person), 'Author');
    const row = (heading: string) => page.getByTestId('signoff-row').filter({ hasText: heading });
    await expect(row('7.1 Primary Endpoint')).toHaveAttribute('data-state', 'signed');
    await expect(row('7.1 Primary Endpoint').getByTestId('signature-mark')).toHaveText(signatureOf('Sofia Scientist', 'Reviewer'));
    await expect(row('8 Extent of Exposure').getByTestId('signature-mark')).toHaveText(signatureOf('Sofia Scientist', 'Author'));
    expect((await section(space, '8 Extent of Exposure')).signoff).toMatchObject({
      documentVersion: 1, deliveryVersion: 1, signedBy: expect.any(String), signedAt: expect.any(String),
      printedName: 'Sofia Scientist', meaning: 'author', confirmationMethod: 'password', confirmedAt: expect.any(String),
    });

    await recutTo(space, (await space.addTables('tables-delivery-2.zip')).id);
    await expect.poll(async () => (await section(space, '7.1 Primary Endpoint')).state, { timeout: 60_000 }).toBe('withdrawn');
    expect((await section(space, '8 Extent of Exposure')).state).toBe('signed');
    await page.reload();
    await expect(row('7.1 Primary Endpoint')).toHaveAttribute('data-state', 'withdrawn');
    await page.getByRole('button', { name: 'History of 7.1 Primary Endpoint' }).click();
    await expect(page.getByTestId('signoff-entry')).toContainText('Withdrawn.');
    await expect(page.getByTestId('signoff-entry').getByTestId('signature-mark'), 'a withdrawn signature keeps its name and meaning').toHaveText(signatureOf('Sofia Scientist', 'Reviewer'));
    const { items } = (await (await person.api.get(`${API}/notifications?limit=20`)).json()) as { items: object[] };
    expect(JSON.stringify(items)).toContain('report_signoff_withdrawn');
  });

  test('AXI-3024 — new wording withdraws a signature even when no number changed', async () => {
    const { space, first } = await verifiedReport('New wording');
    for (const heading of ['10 Discussion and Conclusions', '8 Extent of Exposure']) await sign(space, heading);
    const next = await space.addReport(reworded());
    await space.verify(next.id, first.id);
    await expect.poll(async () => (await section(space, '10 Discussion and Conclusions')).state).toBe('withdrawn');
    expect((await section(space, '10 Discussion and Conclusions')).signoff?.withdrawal?.reason).toMatch(/text/);
    expect((await section(space, '8 Extent of Exposure')).state).toBe('signed');
  });

  test('AXI-3023 — without the right, or as an agent, nobody signs or certifies', async () => {
    const { space, run } = await verifiedReport('Rights');
    const other = space.as(member);
    const refusedSign = await sign(other, '8 Extent of Exposure', 403);
    const refusedIssue = await other.post('/certificates', { runId: run.id, openClaimIds: await openMismatches(space, run.id), acknowledgedCounts: await countsOf(space, run.id), ...identityOf(member) }, 403);
    expect(JSON.stringify([refusedSign, refusedIssue]), 'refused for the missing right, not for the password').not.toContain('SIGNING_');

    test.skip(!HAS_RUN_TOKENS, NO_RUN_TOKENS);
    const { api: agent } = await agentOf(person, randomUUID());
    expect((await agent.get(space.path('/documents'))).status()).toBe(200);
    const { sectionAnchor, contentHash } = await section(space, '8 Extent of Exposure');
    const identity = identityOf(person);
    expect((await agent.post(space.path('/section-signoffs'), { data: { runId: run.id, sectionAnchor, contentHash, meaning: 'approver', ...identity } })).status()).toBe(403);
    expect((await agent.post(space.path('/certificates'), { data: { runId: run.id, openClaimIds: await openMismatches(space, run.id), ...identity } })).status()).toBe(403);
    await agent.dispose();
    expect((await section(space, '8 Extent of Exposure')).state).toBe('unsigned');
  });

  test('AXI-3025 — a finding that is fixed by one delivery and comes back with the next keeps its whole history', async () => {
    const space = await ReportSpace.open(person, 'History');
    const report = await space.addReport('report-draft-1.docx');
    const states: string[] = [];
    let claim: Claim | undefined;
    for (const [file, note] of [['tables-delivery-2.zip', 'first'], ['tables-delivery-1.zip', 'second'], ['tables-delivery-2.zip', 'third']]) {
      const { id } = await space.addTables(withNote(file, note));
      const run = await space.verify(report.id, id);
      claim = (await claimsIn(space, report.id, run.id, ACR50)).find(({ text }) => text === '45');
      states.push(claim!.status);
    }
    expect(states).toEqual(['mismatch', 'verified', 'mismatch']);
    interface History { state: string; text: string; entries: Array<{ kind: string; actor: string; at: string; deliveryVersion: number }> }
    const found = (await space.get<History[]>('/finding-history')).filter(({ text, entries }) => text === '45' && entries.length > 1);
    expect(found).toHaveLength(1);
    const kinds = found[0].entries.map(({ kind, deliveryVersion }) => [kind, deliveryVersion]);
    expect(kinds).toEqual([['opened', 1], ['fixed', 2], ['reopened', 3]]);
    for (const { actor, at } of found[0].entries) expect({ actor, at }).toEqual({ actor: expect.any(String), at: expect.stringMatching(/^20/) });
  });

  test('AC11 FR21 AXI-3270 AXI-3026 AXI-3027 AXI-3029 — a certificate names what is open, can be checked by a link, and ends with a new delivery', async ({ page, browser }, info) => {
    const { space, report, run } = await verifiedReport('Certificate');
    const [headache] = (await claimsIn(space, report.id, run.id, 'Headache was reported in 13 patients')).filter(({ text }) => text === '13');
    await space.post(`/verification-runs/${run.id}/claims/${headache.id}/decisions`, { kind: 'accept', justification: 'Counted by a medical reviewer.' });
    const refused = await person.api.post(space.path('/certificates'), { data: { runId: run.id, openClaimIds: [], acknowledgedCounts: await countsOf(space, run.id), ...identityOf(person) } });
    expect([400, 409, 422]).toContain(refused.status());
    expect(await refused.text(), 'refused for what is open, not for who asks').not.toContain('SIGNING_');
    await sign(space, '8 Extent of Exposure');

    await space.open(page, 'scientist', '/certificates/new');
    const issue = page.getByRole('button', { name: 'Issue the certificate' });
    await expect(issue).toBeDisabled();
    await acknowledgeAll(page, 7);
    await expect(issue, 'nobody has said who issues it').toBeDisabled();
    await typeIdentity(page, identityOf(person));
    await issue.click();
    await expect(page.getByTestId('certificate-page')).toBeVisible({ timeout: 60_000 });

    const [{ id }] = await space.get<Named[]>('/certificates');
    const certificate = await space.get<Certificate>(`/certificates/${id}`);
    expect(certificate.content.openFindings.map(({ text }) => text)).toEqual(expect.arrayContaining(['63.1', '88.1', '77', '0.31', '-0.86', '124', '10.9']));
    expect(certificate.content.acceptedFindings).toEqual([expect.objectContaining({ text: '13', justification: 'Counted by a medical reviewer.' })]);
    expect(certificate.content.verification.resultHash).toBe(run.resultHash);
    expect(certificate.content).toMatchObject({
      issuerPrintedName: 'Sofia Scientist', issuerMeaning: 'issued_by', sectionSignoffs: [{ printedName: 'Sofia Scientist', meaning: 'approver' }],
    });
    const marks = page.getByTestId('certificate-page').getByTestId('signature-mark');
    await expect(marks).toHaveText([signatureOf('Sofia Scientist', 'Approver'), signatureOf('Sofia Scientist', 'Issued by')]);

    const pdf = await downloadOf(page, () => page.getByRole('button', { name: /Download PDF/i }).click());
    const json = await downloadOf(page, () => page.getByRole('button', { name: /Download JSON/i }).click());
    expect(isPdf(pdf.data)).toBe(true);
    writeFileSync(info.outputPath('certificate.pdf'), pdf.data);
    const text = execFileSync('pdftotext', ['-layout', info.outputPath('certificate.pdf'), '-']).toString();
    expect(text.replace(/\s/g, '')).toContain(certificate.contentHash);
    // The justification wraps inside its column of the page.
    for (const word of ['Counted by a', 'medical reviewer.']) expect(text).toContain(word);
    expect(text).toMatch(/Issued by Sofia Scientist/);
    expect(text.replace(/\s+/g, ' ')).toMatch(/Sofia Scientist.*approver/);
    expect(json.data.toString()).toContain(certificate.contentHash);
    expect(json.data.toString()).toMatch(/"issuerPrintedName":\s*"Sofia Scientist"/);
    expect((await person.api.put(space.path(`/certificates/${id}`), { data: {} })).status(), 'nobody can change it').toBe(404);

    // Without signing in: the state and the hash, and nothing of the study.
    const guest = await (await browser.newContext()).newPage();
    await guest.goto(`/certificate-validity/${certificate.validityToken}`);
    await expect(guest.getByTestId('certificate-validity')).toContainText('This certificate is valid');
    await expect(guest.locator('main')).toContainText(certificate.contentHash);
    for (const secret of ['AXB-301', space.name, 'Axiomab', 'Sofia']) await expect(guest.locator('main')).not.toContainText(secret);

    await space.addTables('tables-delivery-2.zip');
    await guest.reload();
    await expect(guest.getByTestId('certificate-validity')).toContainText('no longer valid');
    expect(await space.get<Certificate>(`/certificates/${id}`)).toMatchObject({ isValid: false, contentHash: certificate.contentHash, invalidation: { reason: expect.stringMatching(/deliver/) } });

    await page.reload();
    await page.getByRole('button', { name: 'Turn off', exact: true }).click();
    await page.getByRole('button', { name: 'Turn off the link' }).click();
    await expect.poll(async () => (await guest.request.get(`${API}/certificate-validity/${certificate.validityToken}`)).status()).toBe(404);
    await guest.reload();
    await expect(guest.getByTestId('validity-unknown')).toBeVisible();
    await guest.context().close();
  });
});
