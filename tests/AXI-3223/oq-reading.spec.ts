import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { HOME, inside, newWord, NO_STACK, PASSWORD, Person, signIn } from '../AXI-3009/harness/agents-local';
import { MAY_STOP, NO_DOCKER, reach, start } from '../AXI-3006/harness/runs';
import { API, fixture, type Named, read, ReportSpace, signatory } from '../AXI-3013/harness/reports';
import { unzip } from '../AXI-3013/harness/zip';
import { contentOfRun } from './harness/agent-store';
import { check, NO_CONVENTIONS, packageHash, sha256, TABLES, tableOf, tablesWith, weeklyTable } from './harness/planted';

/** AXI-3223: what the operational cases on reading reports and tables did not show yet (Report-Document-Ingestion). */
interface StoredFile { id: string; path: string; sha256: string; isListing: boolean }
interface Delivery extends Named { version: number; packageSha256: string; uploadedBy: string; uploadedAt: string; files: StoredFile[] }

const LISTING = 'l_16_2_1_discontinued.rtf';
const VIEWER = '00000000-0000-0000-0000-000000000100';
const READING_RIGHTS = ['organization:read', 'workspace:read', 'project:read', 'sap:read'];

test.describe('Operational cases: reading reports and tables', () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let person: Person;

  test.beforeAll(async () => {
    if (PASSWORD) person = await signatory();
  });
  test.afterAll(() => person?.api.dispose());

  /** Somebody who has the role Viewer in the workspace, and may only read in the organisation. */
  async function viewer(): Promise<Person> {
    const { organizationId, workspaceId } = person.place;
    const platform = await signIn('platform', inside(organizationId, workspaceId));
    const name = `viewer-${randomUUID()}`;
    const user = await read<Named>(platform.post(`${API}/users`, { data: { email: `${name}@agents.local`, password: PASSWORD, organizationId } }));
    const role = await read<Named>(platform.post(`${API}/roles`, { data: { name, description: 'Reads only.', scope: 'ORGANIZATION', permissions: READING_RIGHTS } }));
    await read(platform.post(`${API}/workspaces/${workspaceId}/members`, { data: { userId: user.id, organizationId, roleId: VIEWER } }));
    const given = await platform.post(`${API}/users/${user.id}/roles`, { data: { roleId: role.id, organizationId } });
    expect(given.ok(), `${given.status()} ${await given.text()}`).toBe(true);
    await platform.dispose();
    return Person.at(name, HOME);
  }

  test('FR11, OQ-01 — a delivery is registered with its version, the hash of the package and of each file, the person and the date', async () => {
    const { id: userId } = await read<Named>(person.api.get(`${API}/auth/me`));
    const space = await ReportSpace.open(person, 'Registration');
    for (const [at, name] of [TABLES, 'tables-delivery-2.zip'].entries()) {
      const before = Date.now();
      const { id } = await space.addTables(name);
      const delivery = await space.get<Delivery>(`/deliveries/${id}`);
      expect(delivery).toMatchObject({ version: at + 1, packageSha256: packageHash(fixture(name)), uploadedBy: userId });
      const uploaded = Date.parse(delivery.uploadedAt);
      expect(uploaded).toBeGreaterThan(before - 5_000);
      expect(uploaded).toBeLessThan(Date.now() + 5_000);
      const hashes = Object.fromEntries(delivery.files.map((file) => [file.path, file.sha256]));
      expect(hashes).toEqual(Object.fromEntries(Object.entries(unzip(fixture(name))).map(([path, data]) => [path, sha256(data)])));
    }
  });

  test('FR16, OQ-01, OQ-08 — a Viewer reads the space, and every way to write in it is refused', async () => {
    const checked = await check(await ReportSpace.open(person, 'Viewer'));
    const { report, tables, run } = checked;
    await checked.space.put('/conventions', { conventions: NO_CONVENTIONS });
    const reader = await viewer();
    const space = checked.space.as(reader);
    const readable = ['', '/documents', `/documents/${report.id}/outline`, `/deliveries/${tables.id}/tables`, `/verification-runs/${run.id}/claims`, '/conventions'];
    for (const rest of readable) await space.get(rest, 200);

    const state = async () => Promise.all(['/documents', `/deliveries/${tables.id}`, '/verification-runs', '/conventions'].map((rest) => checked.space.get(rest)));
    const before = await state();
    const { files } = await space.get<Delivery>(`/deliveries/${tables.id}`);
    const [finding] = await space.claims(run.id, '?status=mismatch');
    const { conventions } = await space.get<{ conventions: object }>('/conventions');
    const table = await tableOf(space, tables.id, '14.1.3');
    const mapping = { headerRowCount: 1, rowLabelColumns: [0], columns: [{ column: 1, labelPath: ['Other'], statistics: [] }] };
    const refused = {
      report: await space.send('/documents', fixture('report-draft-2.docx'), 'draft-2.docx'),
      tables: await space.send('/deliveries', fixture('tables-delivery-2.zip'), 'tables-2.zip'),
      'reading the report again': await reader.api.post(space.path(`/documents/${report.id}/ingest`)),
      'reading the tables again': await reader.api.post(space.path(`/deliveries/${tables.id}/ingest`)),
      listing: await reader.api.patch(space.path(`/deliveries/${tables.id}/files/${files[0].id}`), { data: { listingConfirmed: true } }),
      mapping: await reader.api.post(space.path(`/deliveries/${tables.id}/tables/${table.id}/mapping`), { data: mapping }),
      conventions: await reader.api.put(space.path('/conventions'), { data: { conventions } }),
      verification: await reader.api.post(space.path('/verification-runs'), { data: { documentId: report.id, deliveryId: tables.id } }),
      decision: await reader.api.post(space.path(`/verification-runs/${run.id}/claims/${finding.id}/decisions`), { data: { kind: 'accept', justification: 'No.' } }),
    };
    const answers = Object.fromEntries(Object.entries(refused).map(([what, answer]) => [what, answer.status()]));
    expect(answers).toEqual(Object.fromEntries(Object.keys(refused).map((what) => [what, 403])));
    expect(await state(), 'nothing changed').toEqual(before);
    await reader.api.dispose();
  });

  test('FR6, OQ-05 — a cell carries its unit, its footnote and its position in the file', async () => {
    const space = await ReportSpace.open(person, 'Cells');
    const demographics = await tableOf(space, (await space.addTables(TABLES)).id, '14.1.2');
    const age = demographics.cells.find(({ raw }) => raw === '54.6 (11.8)')!;
    expect(age.components).toEqual([expect.objectContaining({ statistic: 'mean', value: '54.6', unit: 'years' }), expect.objectContaining({ statistic: 'sd', value: '11.8', unit: 'years' })]);
    // `sourceRow` counts from 0 with the header: n is in row 2, and the mean one row below it.
    expect(age.position).toEqual({ page: 1, sourceRow: 3, sourceColumn: 1 });

    const weekly = await tableOf(space, (await space.addTables(weeklyTable(`Statistic ${Date.now()}`))).id, '14.4.5');
    const noted = weekly.cells.filter(({ footnoteRefs }) => footnoteRefs.length > 0);
    expect(noted.map(({ raw, footnoteRefs }) => [raw, footnoteRefs])).toEqual([['71.8 (8.80)[a]', ['a']]]);
    expect(weekly.footnotes).toEqual(['[a] Two patients without a value at Week 24.']);
  });

  test('FR9, OQ-06 — a person says that a column holds row labels, and its numbers are names of rows from then on', async ({ page }) => {
    const space = await ReportSpace.open(person, 'Row labels');
    const { id } = await space.addTables(weeklyTable(`Statistic ${Date.now()}`));
    const pathsOf = async (raw: string) => (await tableOf(space, id, '14.4.5')).cells.filter((cell) => cell.raw.startsWith(raw)).map(({ rowPath }) => rowPath);
    expect(await pathsOf('71.8'), 'the week is not known as a label').toEqual([['Mean (SD)']]);
    expect(await pathsOf('24')).toHaveLength(2);

    await space.open(page, 'scientist', '?tab=deliveries');
    await page.getByTestId(`delivery-row-${id}`).getByRole('button').first().click();
    await page.getByTestId(`table-correct-${(await tableOf(space, id, '14.4.5')).id}`).click();
    await expect(page.getByTestId('source-grid')).toContainText('71.8 (8.80)');
    await page.getByLabel('Column B holds').selectOption('label');
    await page.getByLabel('Save as layout profile').uncheck();
    await page.getByTestId('mapping-save').click();
    await expect(page.getByTestId('mapping-result')).toBeVisible({ timeout: 60_000 });

    expect(await tableOf(space, id, '14.4.5')).toMatchObject({ rowLabelColumns: [0, 1] });
    expect((await pathsOf('71.8')).map((path) => [...path].sort())).toEqual([['24', 'Mean (SD)']]);
    expect(await pathsOf('24'), 'a week is no result any more').toEqual([]);
  });

  test('FR15, OQ-07 — the words of a listing are not in the search index, and no model is given them', async () => {
    test.skip(!MAY_STOP, NO_DOCKER);
    const secret = newWord();
    const space = await ReportSpace.open(person, 'Listing');
    const { id } = await space.addTables(tablesWith(LISTING, LISTING, ['SYN-0001', secret]));
    const listing = (await space.get<Delivery>(`/deliveries/${id}`)).files.find(({ path }) => path === LISTING)!;
    await read(person.api.patch(space.path(`/deliveries/${id}/files/${listing.id}`), { data: { listingConfirmed: true } }));

    // The note is written after the listing: once it is found, the index has caught up.
    const known = newWord();
    const note = await person.addNote(`A note that holds ${known}`);
    const excerpts = async (word: string) => (await person.hits(word)).map(({ excerpt }) => excerpt).join('\n');
    await expect.poll(() => excerpts(known), { timeout: 60_000 }).toContain(known);
    expect(await excerpts(secret)).not.toContain(secret);
    await person.deleteNote(note);

    const { id: runId } = await start(person, 'do_it', 'draft-results-section', 'Draft the study patients section');
    expect((await reach(person, runId, ['awaiting_approval'])).state).toBe('awaiting_approval');
    await read(person.api.post(`${API}/agent-runs/${runId}/accept-plan`));
    expect((await reach(person, runId)).state).toBe('completed');
    const given = contentOfRun(runId);
    expect(given, 'the run did read this space').toContain(space.id);
    for (const word of [secret, 'SYN-000', 'Lack of efficacy', 'Patients Discontinued from the Study']) expect(given).not.toContain(word);
  });
});
