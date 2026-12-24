import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { unzip, zipOf } from './harness/zip';
import { colleague, FILES, fixture, read, ReportSpace, signatory, type Table } from './harness/reports';

/** Epic AXI-3013 (report document ingestion). Scenarios: `tests/AXI-3013/SCENARIOS.md`. */
interface Cell { raw: string; status: string; rowPath: string[]; columnPath: string[]; components: Array<{ statistic: string; value: string }> }
interface FullTable extends Table { cells: Cell[]; headerRows: string[][]; rowLabelColumns: number[]; columnCount: number }
interface DeliveryFile { id: string; path: string; role: string; sha256: string; isListing: boolean; listingSuggested: boolean }

/** Two tables of one layout whose header names both arms alike. The layout is new in each run: a saved one stays in the project. */
function unclearTables(): Buffer {
  const files = unzip(fixture('formats.zip'));
  const mark = `Arm of run ${Date.now()}`;
  const names = ['t_14_4_1.rtf', 't_14_4_2.rtf'];
  return zipOf(Object.fromEntries(names.map((name) => [name, Buffer.from(files[name].toString('latin1').replaceAll('{Arm\\cell}', `{${mark}\\cell}`), 'latin1')])));
}

test.describe('Reading reports and tables', { tag: ['@SI-087', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 240_000 });
  let person: Person;
  let member: Person;
  let space: ReportSpace;
  let formats: { id: string };
  let tables: Table[];

  const table = (number: string) => tables.find((each) => each.number === number)!;
  const cellsOf = async (number: string) =>
    (await space.get<FullTable>(`/deliveries/${formats.id}/tables/${table(number).id}`)).cells;
  const plain = (cells: Cell[]) => cells.map(({ rowPath, columnPath, components }) => ({ rowPath, columnPath, components: components.map(({ statistic, value }) => [statistic, value]) }));

  test.beforeAll(async () => {
    if (!PASSWORD) return;
    person = await signatory();
    member = await colleague();
    space = await ReportSpace.open(person, 'Reading');
    formats = await space.addTables('formats.zip');
    tables = await space.tables(formats.id);
  });
  test.afterAll(async () => {
    await person?.api.dispose();
    await member?.api.dispose();
  });

  test('AXI-3136 AXI-3132 — a person makes a report space and uploads a draft and a table delivery', async ({ page }) => {
    await openAs(page, 'scientist', `/projects/${person.place.projectId}/reports`);
    await page.getByTestId('report-space-new').click();
    const name = `Made on the page ${Date.now()}`;
    await page.getByTestId('report-space-create-page').getByRole('textbox').first().fill(name);
    await page.getByRole('button', { name: 'Create report space' }).click();
    await expect(page.getByTestId('report-space-page')).toContainText(name);

    await page.getByTestId('document-upload').locator('input[type="file"]').setInputFiles(join(FILES, 'report-draft-1.docx'));
    await expect(page.getByTestId('document-outline')).toBeVisible({ timeout: 120_000 });
    await expect(page.getByRole('navigation', { name: 'Report sections' }).or(page.getByLabel('Report sections'))).toContainText('7.1 Primary Endpoint');
    await page.getByLabel('Report sections').getByRole('button', { name: /7\.1 Primary Endpoint/ }).click();
    await expect(page.getByTestId('section-text')).toContainText('ACR20 response at Week 24 was achieved by 76 patients');

    await page.getByTestId('report-tab-deliveries').click();
    await page.getByTestId('delivery-upload').locator('input[type="file"]').setInputFiles(join(FILES, 'tables-delivery-1.zip'));
    await expect(page.getByTestId('table-count-parsed')).toContainText('9', { timeout: 120_000 });
    await expect(page.getByTestId('delivery-tables')).toContainText('Table 14.2.1');
  });

  test('AXI-3132 — a wrong file is refused, and the same delivery is not stored twice', async () => {
    const before = await space.get<unknown[]>('/documents');
    const refused = (await space.send('/documents', Buffer.from('not a Word file'), 'fake.docx')).status();
    expect([400, 415, 422]).toContain(refused);
    expect(await space.get<unknown[]>('/documents')).toEqual(before);
    const again = await read<{ created: boolean; delivery: { id: string } }>(space.send('/deliveries', fixture('formats.zip'), 'formats.zip'));
    expect(again).toMatchObject({ created: false, delivery: { id: formats.id } });
  });

  test('AXI-3132 — the evidence files are stored with their hash and are not read as tables', async () => {
    const { files } = await space.get<{ files: DeliveryFile[] }>(`/deliveries/${formats.id}`);
    const roleOf = (path: string) => files.find((file) => file.path === path);
    expect(roleOf('logs/t_14_1_1.log')).toMatchObject({ role: 'evidence_log', sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(roleOf('programs/t_14_1_1.sas')?.role).toBe('evidence_program');
    expect(tables.map(({ sourceFile }) => sourceFile).filter((name) => /\.(log|sas)$/.test(name))).toEqual([]);
  });

  test('AXI-3125 AXI-3133 — a Word report is read into sections, sentences and in-text tables, with the same anchors each time', async () => {
    const [first, second] = [await space.addReport('report-draft-1.docx'), await space.addReport('report-draft-2.docx')];
    const [one, two] = [await space.outline(first.id), await space.outline(second.id)];
    expect(one.sections.map(({ heading }) => heading)).toEqual(expect.arrayContaining(['1 Synopsis', '7.2 Secondary Endpoints', '10 Discussion and Conclusions']));
    expect(one.tables).toHaveLength(1);
    const anchorOf = (outline: typeof one, text: string) =>
      outline.paragraphs.flatMap(({ sentences }) => sentences).find((sentence) => sentence.text.includes(text))?.anchor;
    const unchanged = 'Overall, 189 of 244 patients (77.5%) were female';
    expect(anchorOf(one, unchanged)).toBeTruthy();
    expect(anchorOf(two, unchanged)).toBe(anchorOf(one, unchanged));
  });

  test('AXI-3127 AXI-3123 — an RTF table keeps its labels, its composite values and its population', async () => {
    expect(table('14.1.8')).toMatchObject({ status: 'parsed', sourceKind: 'rtf', population: 'Safety Population' });
    const mean = (await cellsOf('14.1.8')).find(({ raw }) => raw === '54.2 (8.10)')!;
    expect(mean.rowPath).toEqual(['Age (years)', 'Mean (SD)']);
    expect(mean.columnPath.join(' ')).toMatch(/^Placebo\s*\(N=10\)$/);
    expect(mean.components.map(({ statistic, value }) => [statistic, value])).toEqual([['mean', '54.2'], ['sd', '8.10']]);
  });

  test('AXI-3129 — the same table as PDF is read to the same cells, and a scan is said to be unreadable', async () => {
    expect(table('14.1.1')).toMatchObject({ status: 'parsed', sourceKind: 'pdf' });
    expect(plain(await cellsOf('14.1.1'))).toEqual(plain(await cellsOf('14.1.8')));
    expect(tables.find(({ sourceFile }) => sourceFile === 'scan.pdf')).toMatchObject({ status: 'unparsed', reasons: ['no_text_layer'] });
  });

  test('AXI-3131 — a CDISC results file is read as a table', async () => {
    expect(table('14.1.9')).toMatchObject({ status: 'parsed', sourceKind: 'ard', population: 'Safety Population' });
    expect((await cellsOf('14.1.9')).map(({ raw }) => raw)).toEqual(['54.2', '( 12 )']);
  });

  test('AXI-3123 AXI-3138 AXI-3134 — columns named alike are not guessed; a person names them once and the same layout follows', async ({ page }) => {
    const unclear = unclearTables();
    const { id } = await space.addTables(unclear);
    const found = async (number: string) => (await space.tables(id)).find((each) => each.number === number)!;
    const read14 = async (number: string) => (await space.get<FullTable>(`/deliveries/${id}/tables/${(await found(number)).id}`)).cells;
    const [first, second] = [await found('14.4.1'), await found('14.4.2')];
    expect(first).toMatchObject({ status: 'partial', reasons: ['ambiguous_columns'] });
    const cells = await read14('14.4.1');
    const headings = new Set(cells.map(({ columnPath }) => columnPath.join(' ')));
    expect([...headings], 'the printed header, with no arm made up').toEqual([expect.stringMatching(/^Arm of run/)]);

    await space.open(page, 'scientist', '?tab=deliveries');
    await page.getByTestId(`delivery-row-${id}`).getByRole('button').first().click();
    await page.getByTestId('table-count-partial').click();
    await page.getByTestId(`table-correct-${first.id}`).click();
    const names = page.getByTestId('column-assignment').getByRole('textbox');
    await names.nth(-2).fill('Placebo (N=10)');
    await names.last().fill('Active (N=20)');
    await page.getByLabel('Save as layout profile').check();
    const profile = `Pulse by arm ${Date.now()}`;
    await page.getByLabel('Layout profile name').fill(profile);
    await page.getByTestId('mapping-save').click();
    await expect(page.getByTestId('mapping-result')).toContainText(profile, { timeout: 60_000 });
    await expect(page.getByTestId(`reparsed-${second.id}`)).toBeVisible();
    expect(await found('14.4.2')).toMatchObject({ status: 'parsed', appliedProfileId: expect.any(String) });
    expect((await read14('14.4.2')).find(({ raw }) => raw === '71.2 (8.10)')?.columnPath).toEqual(['Placebo (N=10)']);

    // The next delivery, in another report of the project, is read with it at once.
    const next = await ReportSpace.open(person, 'Next delivery');
    const { id: later } = await next.addTables(unclear);
    expect((await next.tables(later)).map(({ status }) => status)).toEqual(['parsed', 'parsed']);
  });

  test('AXI-3132 AXI-3133 — a listing is recognised, confirmed by a person, and never read', async ({ page }) => {
    const { id } = await space.addTables('tables-delivery-1.zip');
    await space.open(page, 'scientist', '?tab=deliveries');
    await page.getByTestId(`delivery-row-${id}`).getByRole('button').first().click();
    await expect(page.getByTestId('listing-notice')).toBeVisible();
    await page.getByRole('button', { name: 'It is a listing' }).click();
    await expect(page.getByTestId('listing-notice')).toHaveCount(0);
    const { files } = await space.get<{ files: DeliveryFile[] }>(`/deliveries/${id}`);
    expect(files.filter(({ isListing }) => isListing).map(({ path }) => path)).toEqual(['l_16_2_1_discontinued.rtf']);
    expect((await space.tables(id)).some(({ sourceFile }) => sourceFile.startsWith('l_16'))).toBe(false);
  });

  test('AXI-3132 — another organisation finds nothing of the space', async () => {
    const outsider = await Person.outsider();
    for (const rest of ['', '/documents', `/deliveries/${formats.id}/tables`])
      expect([403, 404]).toContain((await outsider.api.get(space.path(rest))).status());
    await outsider.api.dispose();
  });
});
