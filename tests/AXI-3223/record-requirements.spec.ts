import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import { MAY_STOP, NO_DOCKER } from '../AXI-3006/harness/runs';
import { eventsOf } from '../AXI-3013/harness/events';
import { API, claimsIn, fixture, type Named, read, ReportSpace, signatory } from '../AXI-3013/harness/reports';
import { unzip, zipOf } from '../AXI-3013/harness/zip';
import { wordsOfPdf } from './harness/pdf';
import { check, sha256, TABLES } from './harness/planted';
import { issueCertificate, signSection } from './harness/signing';
import { saidByDatabase } from './harness/stack';

/** AXI-3223: requirements on re-cuts, signatures and certificates (Recut-Impact-And-Verification-Certificate) that no end-to-end test showed. */
interface Certificate extends Named { validityToken: string; contentHash: string; content: { issuedBy: string } }
interface Signoff extends Named { signedBy: string; signedAt: string }
interface Section { state: string; signoff: Signoff | null }
interface Recut extends Named { status: string; toDeliveryId: string }
interface Counted { actor_role: string; props: object }
interface Compared { ordinal: number; change: string; new: { number: string | null } | null; cellCounts: Record<string, number> }

/** The three kinds of user that an event can name. */
const ROLE = expect.stringMatching(/^(analyst|client|admin)$/);
/** Real changes of what matters most: the content, its hash, and who did it. */
const CHANGES: Record<string, string[]> = {
  report_certificates: [`content = '{}'`, `content_hash = 'changed'`, `issued_by = 'changed'`],
  report_certificate_link_revocations: [`revoked_by = 'changed'`],
  report_section_signoffs: [`content_hash = 'changed'`, `signed_by = 'changed'`],
  report_signoff_withdrawals: [`withdrawn_by = 'changed'`],
};
const EXPOSURE = 't_14_1_3_exposure.rtf';

/** The rows of the table on exposure in another order: the mean comes before the count, with the same values. The fewest rows that explain the new order are the moved ones, here the mean, which the report quotes. */
function reordered(): Buffer {
  const files = unzip(fixture(TABLES));
  const rows = files[EXPOSURE].toString('latin1').split('{\\row}');
  const mean = rows.findIndex((row) => row.includes('Mean (SD)'));
  expect(rows[mean - 1], 'the row of the count').toContain('{123\\cell}');
  [rows[mean - 1], rows[mean]] = [rows[mean], rows[mean - 1]];
  return zipOf({ ...files, [EXPOSURE]: Buffer.from(rows.join('{\\row}'), 'latin1') });
}

/** The table on DAS28 under another number, so that a person has to confirm the pair. */
function renumbered(): Buffer {
  const files = unzip(fixture(TABLES));
  const name = 't_14_2_2_das28.rtf';
  return zipOf({ ...files, [name]: Buffer.from(files[name].toString('latin1').replaceAll('14.2.2', '14.2.7'), 'latin1') });
}

/** Every column, so that no part of a record is left out, such as its times. */
const columnsOf = (table: string): string[] =>
  [...saidByDatabase(`SELECT 'column: ' || column_name FROM information_schema.columns WHERE table_schema = 'organization_svc' AND table_name = '${table}'`).matchAll(/column: (\w+)/g)].map(([, name]) => name);

/** The hash of the content as it stands in the JSON file of a certificate: `{"content":…,"contentHash":"…"}`. */
async function hashOfContent(space: ReportSpace, id: string): Promise<string> {
  const file = await (await space.person.api.get(space.path(`/certificates/${id}/file?format=json`))).text();
  const content = /^\{"content":(.*),"contentHash":"[0-9a-f]{64}"\}$/s.exec(file)?.[1];
  expect(content, 'the content in the JSON file').toBeTruthy();
  return sha256(content!);
}

/** The comparison that starts by itself once a newer delivery has been read. */
async function comparedWith(space: ReportSpace, deliveryId: string): Promise<Recut> {
  const latest = async () => (await space.get<Recut[]>('/recuts')).find(({ toDeliveryId }) => toDeliveryId === deliveryId);
  await expect.poll(async () => (await latest())?.status, { timeout: 120_000 }).toBe('completed');
  return (await latest())!;
}

test.describe('Requirements on re-cuts, signatures and certificates', () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let person: Person;

  test.beforeAll(async () => {
    if (PASSWORD) person = await signatory();
  });
  test.afterAll(() => person?.api.dispose());

  test('FR1 EC2 — rows in another order with the same values are moved, and no sentence is affected', async () => {
    const { space, report, run } = await check(await ReportSpace.open(person, 'Moved rows'));
    const exposure = await claimsIn(space, report.id, run.id, '22.1');
    expect(exposure.map(({ source }) => source?.raw), 'a sentence of the report quotes a row that moves').toContain('22.1 (4.6)');
    const { id } = await space.addTables(reordered());
    const recut = await comparedWith(space, id);
    const table = (await space.get<Compared[]>(`/recuts/${recut.id}/tables`)).find((each) => each.new?.number === '14.1.3')!;
    const { cells } = await space.get<{ cells: Array<{ change: string; oldValue: string; newValue: string }> }>(`/recuts/${recut.id}/tables/${table.ordinal}`);
    expect(cells).toContainEqual(expect.objectContaining({ change: 'moved', oldValue: '22.1 (4.6)', newValue: '22.1 (4.6)' }));
    expect([...new Set(cells.map(({ change }) => change))]).toEqual(['moved']);
    expect(await space.get(`/recuts/${recut.id}/impact`)).toMatchObject({ isImpactComplete: true, sections: [] });
  });

  test('FR17 — copying the link of a certificate and opening it are counted, with ids and an outcome only', async ({ page, browser }) => {
    const { space, run } = await check(await ReportSpace.open(person, 'Counted link'));
    const { id } = await issueCertificate(space, run.id);
    const { validityToken } = await space.get<Certificate>(`/certificates/${id}`);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const sent = await eventsOf(page);
    await space.open(page, 'scientist', `/certificates/${id}`);
    await page.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toContain(`/certificate-validity/${validityToken}`);
    await expect.poll(() => sent('certificate_link_copied')).toHaveLength(1);
    const [copied] = sent('certificate_link_copied') as Counted[];
    expect(copied.actor_role).toEqual(ROLE);
    expect(copied.props).toEqual({ space_id: space.id, certificate_id: id });

    const guest = await (await browser.newContext()).newPage();
    const byGuest = await eventsOf(guest);
    await guest.goto(link);
    await expect(guest.getByTestId('certificate-validity')).toContainText('This certificate is valid');
    await expect.poll(() => byGuest('certificate_validity_checked')).toHaveLength(1);
    const [checked] = byGuest('certificate_validity_checked') as Counted[];
    expect(checked.actor_role).toEqual(ROLE);
    expect(checked.props).toEqual({ outcome: 'valid' });
    const all = JSON.stringify([...sent('certificate_link_copied'), ...byGuest('certificate_validity_checked')]);
    for (const secret of [validityToken, space.name, 'AXB-301', 'Axiomab']) expect(all).not.toContain(secret);
    await guest.context().close();
  });

  test('FR17 — opening an impact, confirming a pair of tables, signing and certifying are counted, with ids and counts only', async ({ page }) => {
    const { space } = await check(await ReportSpace.open(person, 'Counted steps'));
    const sent = await eventsOf(page);
    await space.open(page, 'scientist', '?tab=signoff');
    await page.getByRole('button', { name: 'Sign 8 Extent of Exposure' }).click();
    await page.getByRole('dialog', { name: 'Sign off a section' }).getByRole('button', { name: 'Sign this section' }).click();
    await expect.poll(() => sent('section_signed_off')).toHaveLength(1);

    await page.goto(space.page('/certificates/new'));
    const boxes = page.getByTestId('certificate-issue-page').getByRole('checkbox');
    await expect(boxes.first()).toBeVisible();
    for (const box of await boxes.all()) await box.check();
    await page.getByRole('button', { name: 'Issue the certificate' }).click();
    await expect.poll(() => sent('verification_certificate_issued'), { timeout: 60_000 }).toHaveLength(1);

    const recut = await comparedWith(space, (await space.addTables(renumbered())).id);
    await page.goto(space.page(`/recuts/${recut.id}`));
    await expect.poll(() => sent('recut_impact_opened').length).toBeGreaterThan(0);
    const pairing = page.getByTestId('pairing-panel');
    await pairing.getByRole('button', { name: /^Use the suggestion for/ }).click();
    await pairing.getByRole('button', { name: 'Confirm 1 table' }).click();
    await expect.poll(() => sent('table_pairing_confirmed')).toHaveLength(1);

    const own = { space_id: space.id };
    const id = expect.stringMatching(/^[0-9a-f-]{36}$/);
    const said = {
      section_signed_off: { ...own, signoff_id: id, verification_run_id: id },
      verification_certificate_issued: { ...own, certificate_id: id, verification_run_id: id, open_findings: expect.any(Number) },
      recut_impact_opened: { ...own, recut_id: recut.id, affected_claims: expect.any(Number), unpaired_tables: 1 },
      table_pairing_confirmed: { ...own, recut_id: recut.id, pair_count: 1 },
    };
    for (const [name, props] of Object.entries(said)) {
      const [event] = sent(name) as Counted[];
      expect(event.actor_role, name).toEqual(ROLE);
      expect(event.props, name).toEqual(props);
    }
  });

  test('NFR2 — a signature and a certificate name their person, and even the database refuses to change or remove them', async ({}, info) => {
    test.skip(!MAY_STOP, NO_DOCKER);
    const { id: userId } = await read<Named>(person.api.get(`${API}/auth/me`));
    const { space, run } = await check(await ReportSpace.open(person, 'Kept records'));
    const { id: signoffId } = await signSection(space, '7.1 Primary Endpoint');
    const signed = async () => (await space.get<{ sections: Section[] }>('/section-signoffs')).sections.find(({ signoff }) => signoff?.id === signoffId);
    expect((await signed())?.signoff).toMatchObject({ signedBy: userId, signedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) });
    const { id } = await issueCertificate(space, run.id);
    const words = (when: string) => wordsOfPdf(space, `/certificates/${id}/file?format=pdf`, info.outputPath(`${when}.pdf`));
    const before = await space.get<Certificate>(`/certificates/${id}`);
    const wordsBefore = await words('before');
    expect(before.content.issuedBy).toBe(userId);
    expect(wordsBefore).toContain(before.contentHash);
    expect(await hashOfContent(space, id), 'the hash is that of the content').toBe(before.contentHash);
    await space.post(`/certificates/${id}/link/revoke`, {});
    await space.addTables('tables-delivery-2.zip');
    await expect.poll(async () => (await signed())?.state, { timeout: 120_000 }).toBe('withdrawn');

    const which = { report_certificates: `id = '${id}'`, report_certificate_link_revocations: `certificate_id = '${id}'`, report_section_signoffs: `id = '${signoffId}'`, report_signoff_withdrawals: `signoff_id = '${signoffId}'` };
    for (const [table, row] of Object.entries(which)) {
      const at = `organization_svc.${table}`;
      expect(saidByDatabase(`SELECT 'rows: ' || count(*) FROM ${at} WHERE ${row}`)).toContain('rows: 1');
      const columns = columnsOf(table);
      expect(columns.length, `columns of ${table}`).toBeGreaterThan(2);
      const updates = [...columns.map((column) => `"${column}" = "${column}"`), ...CHANGES[table]].map((change) => ['UPDATE', `UPDATE ${at} SET ${change} WHERE ${row}`]);
      for (const [act, statement] of [...updates, ['DELETE', `DELETE FROM ${at} WHERE ${row}`], ['TRUNCATE', `TRUNCATE ${at} CASCADE`]]) {
        expect(saidByDatabase(statement), statement).toContain(`${table} is append-only: ${act} not allowed`);
      }
    }
    const { content, contentHash } = await space.get<Certificate>(`/certificates/${id}`);
    expect({ content, contentHash }).toEqual({ content: before.content, contentHash: before.contentHash });
    expect(await hashOfContent(space, id)).toBe(before.contentHash);
    expect(await words('after')).toBe(wordsBefore);
  });
});
