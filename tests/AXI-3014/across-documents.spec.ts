import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { fixture, FILES, ReportSpace, signatory, type Named, type Run } from '../AXI-3013/harness/reports';
import { Units } from '../AXI-3013/harness/units';
import { zipOf } from '../AXI-3013/harness/zip';
import { countsOf, identityOf, type Counts } from '../AXI-3015/harness/signing';

/**
 * AXI-3072 — the same result quoted differently in two documents: asked of the running verifier unit itself, over HTTP,
 * and then as a person does it on the pages. The synopsis says 9 patients (7.3%) where the tables say 6 (4.9%).
 */
const UNITS = process.env.UNIT_HOST_URL ?? '';
const KEY = process.env.UNIT_HOST_KEY ?? '';

test.describe('One result in two documents', { tag: ['@SI-088'] }, () => {
  test.skip(!UNITS, 'set UNIT_HOST_URL and UNIT_HOST_KEY to a running unit host');

  test('AXI-3072 — a synopsis and a report that disagree are reported together, with both places', async ({ playwright }) => {
    const units = await Units.at(playwright, UNITS, KEY);
    const documents = [await units.readDocument('report-draft-1.docx'), await units.readDocument('synopsis.docx')];
    const { consistency } = await units.verify<{ consistency: object[] }>(documents, await units.readTables('tables-delivery-1.zip'));
    const serious = consistency.map((finding) => JSON.stringify(finding)).filter((finding) => finding.includes('"7.3"'));
    expect(serious).toHaveLength(1);
    for (const { key } of documents) expect(serious[0]).toContain(key);
    await units.close();
  });
});

test.describe('A report and the other documents of its study', { tag: ['@SI-088', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let person: Person;

  test.beforeAll(async () => { if (PASSWORD) person = await signatory(); });
  test.afterAll(async () => { await person?.api.dispose(); });

  interface Section { sectionAnchor: string; path: string[]; contentHash: string; counts: Counts | null; state: string; signoff: object | null }
  const signoffs = (space: ReportSpace) => space.get<{ signableRunId: string; sections: Section[] }>('/section-signoffs');
  const comparisonOf = (space: ReportSpace, run: Named) => space.path(`/verification-runs/${run.id}/document-comparison`);

  test('AXI-3072 — a synopsis is compared with the report on the pages, and the report, its sign-off and its certificate stay as they were', async ({ page }) => {
    const space = await ReportSpace.open(person, 'Report and synopsis');
    const [report, delivery] = [await space.addReport('report-draft-1.docx'), await space.addTables('tables-delivery-1.zip')];
    const alone = await space.verify(report.id, delivery.id);

    const { signableRunId, sections } = await signoffs(space);
    const { sectionAnchor, contentHash, counts } = sections.find(({ path }) => path.at(-1) === '8 Extent of Exposure')!;
    await space.post('/section-signoffs', { runId: signableRunId, sectionAnchor, contentHash, acknowledgedCounts: counts, meaning: 'approver', ...identityOf(person) }, 201);
    const openClaimIds = (await space.claims(alone.id, '?status=mismatch')).map(({ id }) => id);
    await space.post('/certificates', { runId: alone.id, openClaimIds, acknowledgedCounts: await countsOf(space, alone.id), ...identityOf(person) }, 201);
    const [{ id: certificateId }] = await space.get<Named[]>('/certificates');
    const ofTheReport = async () => ({
      drafts: await space.get<unknown[]>('/documents'),
      sections: (await signoffs(space)).sections,
      certificate: await space.get<{ isValid: boolean }>(`/certificates/${certificateId}`),
    });
    const before = await ofTheReport();
    expect(before.certificate.isValid).toBe(true);
    expect(before.sections.filter(({ signoff }) => signoff)).toHaveLength(1);

    await space.open(page, 'scientist', `/proof-map/${alone.id}`);
    await page.getByRole('button', { name: /Quoted with different values/ }).click();
    await expect(page.getByTestId('inconsistency').first()).toBeVisible();
    await expect(page.getByTestId('other-documents'), 'a report on its own shows nothing new').toHaveCount(0);

    await space.open(page, 'scientist');
    await page.getByTestId('study-document-toggle').click();
    await page.getByTestId('study-document-upload').locator('input[type="file"]').setInputFiles(join(FILES, 'synopsis.docx'));
    await expect(page.getByTestId('study-documents-table')).toContainText('synopsis.docx');
    const others = () => space.get<Array<Named & { ingestionStatus: string; version: number }>>('/documents?kind=study_document');
    await expect.poll(async () => (await others()).map(({ ingestionStatus }) => ingestionStatus), { timeout: 120_000 }).toEqual(['ingested']);
    expect(await ofTheReport(), 'after the upload').toEqual(before);

    const [synopsis] = await others();
    const refused = await person.api.post(space.path('/verification-runs'), { data: { documentId: synopsis.id, deliveryId: delivery.id } });
    expect(refused.status(), 'a study document is never the one that is verified').toBe(409);
    expect(await refused.text()).toContain('REPORT_DOCUMENT_NOT_A_REPORT');

    await space.open(page, 'scientist', '?tab=verification');
    await page.getByRole('button', { name: 'Verify', exact: true }).click();
    const newest = async () => (await space.get<Run[]>('/verification-runs'))[0];
    await expect.poll(async () => (await newest()).id, { timeout: 60_000 }).not.toBe(alone.id);
    const run = await space.untilVerified((await newest()).id);
    expect(run, 'the result of the report itself').toMatchObject({ resultHash: alone.resultHash, counts: alone.counts, coverage: alone.coverage });

    await space.open(page, 'scientist', `/proof-map/${run.id}`);
    await page.getByRole('button', { name: /Quoted with different values/ }).click();
    const compared = page.getByTestId('other-documents');
    await expect(compared).toContainText('Compared with the report: synopsis.docx (version 1).');
    const serious = compared.getByTestId('document-disagreement').filter({ has: page.getByRole('heading', { name: 'Quoted as 4.9 and 7.3', exact: true }) });
    await expect(serious).toHaveCount(1);
    await expect(serious, 'the value of the report').toContainText('4.9%');
    await expect(serious.getByTestId('place-elsewhere').first()).toContainText('synopsis.docx (version 1)');
    await expect(serious.getByTestId('place-elsewhere').first()).toContainText('7.3%');
    await serious.getByRole('link', { name: 'Open synopsis.docx (version 1)' }).first().click();
    await expect(page.getByTestId('study-documents').getByTestId('document-outline')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`document=${synopsis.id}`));

    expect(await ofTheReport(), 'after the comparison').toEqual(before);

    const stranger = await Person.outsider();
    expect([403, 404]).toContain((await stranger.api.get(comparisonOf(space, run))).status());
    expect([403, 404]).toContain((await stranger.api.get(space.path('/documents?kind=study_document'))).status());
    await stranger.api.dispose();
  });

  test('AXI-3072 — a study document that could not be read is named with the reason, alone and beside one that was compared', async ({ page }) => {
    const space = await ReportSpace.open(person, 'Unread plan');
    const [report, delivery] = [await space.addReport('report-draft-1.docx'), await space.addTables('tables-delivery-1.zip')];
    const others = () => space.get<Array<Named & { ingestionStatus: string }>>('/documents?kind=study_document');
    const states = async () => (await others()).map(({ ingestionStatus }) => ingestionStatus).sort();
    const damaged = zipOf({ '[Content_Types].xml': Buffer.from('<Types'), 'word/document.xml': Buffer.from('<w:document') });
    expect((await space.send('/documents?kind=study_document', damaged, 'plan.docx')).ok()).toBe(true);
    await expect.poll(states, { timeout: 120_000 }).toEqual(['failed']);

    const shown = async (run: Run) => {
      await space.open(page, 'scientist', `/proof-map/${run.id}`);
      await page.getByRole('button', { name: 'Other documents not compared' }).click();
      const left = page.getByTestId('documents-not-compared');
      await expect(left).toContainText('plan.docx (version 1)');
      await expect(left).toContainText('It could not be read.');
      return page.getByTestId('other-documents');
    };
    const alone = await shown(await space.verify(report.id, delivery.id));
    await expect(alone.getByRole('alert')).toContainText('was not compared with any other document');

    expect((await space.send('/documents?kind=study_document', fixture('synopsis.docx'), 'synopsis.docx')).ok()).toBe(true);
    await expect.poll(states, { timeout: 120_000 }).toEqual(['failed', 'ingested']);
    const beside = await shown(await space.verify(report.id, delivery.id));
    await expect(beside).toContainText('Compared with the report: synopsis.docx (version 1).');
    await expect(beside.getByTestId('document-disagreement').first()).toBeVisible();
    await expect(beside.getByRole('alert')).toHaveCount(0);
  });

  test('AXI-3072 — a second synopsis is a version of the first, and leaves the numbering of the report alone', async ({ page }) => {
    const space = await ReportSpace.open(person, 'Two synopses');
    const report = await space.addReport('report-draft-1.docx');
    await space.open(page, 'scientist');
    interface Stored extends Named { reportId: string; version: number }
    const others = () => space.get<Stored[]>('/documents?kind=study_document');
    await page.getByTestId('study-document-toggle').click();
    await page.getByTestId('study-document-upload').locator('input[type="file"]').setInputFiles(join(FILES, 'synopsis.docx'));
    await expect.poll(async () => (await others()).length).toBe(1);
    const [first] = await others();
    await page.reload();
    await page.getByTestId('study-document-toggle').click();
    await page.getByTestId('study-document-target').selectOption({ label: 'the next version of synopsis.docx' });
    await page.getByTestId('study-document-upload').locator('input[type="file"]').setInputFiles(join(FILES, 'report-draft-2.docx'));
    await expect.poll(async () => (await others()).map(({ reportId, version }) => ({ reportId, version }))).toEqual([
      { reportId: first.reportId, version: 2 }, { reportId: first.reportId, version: 1 },
    ]);
    expect((await space.get<Named[]>('/documents')).map(({ id }) => id)).toEqual([report.id]);
    expect((await space.addReport('report-draft-2.docx')).version).toBe(2);
    const wrongKind = await space.send(`/documents?kind=nonsense`, Buffer.from('PK'), 'synopsis.docx');
    expect(wrongKind.status()).toBe(400);
  });
});
