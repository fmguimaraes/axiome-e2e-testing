import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { HOME, NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { privateStudy } from '../AXI-3017/harness/axiome-run';
import { eventsOf } from './harness/events';
import { colleague, FILES, fixture, read, ReportSpace, signatory, type Table } from './harness/reports';
import { readable, routesOf } from './harness/routes';
import { manyTables, packageOf, rtfOf, type PrintedTable } from './harness/tables';
import { unzip, zipOf } from './harness/zip';

/** Epic AXI-3013: the requirements that no scenario of `report-ingestion.spec.ts` reaches. */
interface Cell { raw: string; status: string; rowPath: string[]; columnPath: string[]; components: Array<{ statistic: string; value: string }> }
interface FullTable extends Table { cells: Cell[] }

const ARMS = ['Placebo (N=10)', 'Active (N=20)'];
const LOCKED = 'The file is password protected. Remove the password and upload it again.';

const withCommas: PrintedTable = {
  number: '14.1.1', title: 'Summary of Demographics', columns: ARMS,
  rows: [['Age (years)'], ['Mean (SD)', '54,2 (8,10)', '55,1 (9,3)'], ['Median', '53,5', '56,0'], ['Weight (kg)'], ['Mean (SD)', '71,4 (10,25)', '69,8 (11,02)']],
};
const completed: PrintedTable = {
  number: '14.1.2', title: 'Patient Disposition', columns: [...ARMS, 'Total (N=30)'],
  rows: [['Disposition, n (%)'], ['Completed', '9 (90.0)', '18 (90.0)', '28 (93.3)'], ['Discontinued', '1 (10.0)', '2 (10.0)', '3 (10.0)']],
};
const smudged: PrintedTable = {
  number: '14.1.3', title: 'Sex', columns: ARMS, rows: [['Sex, n (%)'], ['Female', '6?(60.0', '9 (45.0)'], ['Male', '4 (40.0)', '11 (55.0)']],
};

test.describe('What reading must also hold to', { tag: ['@SI-087', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let person: Person;
  let space: ReportSpace;
  test.beforeAll(async () => {
    if (!PASSWORD) return;
    person = await signatory();
    space = await ReportSpace.open(person, 'Reading limits');
  });
  test.afterAll(async () => person?.api.dispose());

  const fullTable = async (deliveryId: string, number: string) => {
    const { id } = (await space.tables(deliveryId)).find((table) => table.number === number)!;
    return space.get<FullTable>(`/deliveries/${deliveryId}/tables/${id}`);
  };
  const openDelivery = async (page: Page, id: string) => {
    await space.open(page, 'scientist', '?tab=deliveries');
    await page.getByTestId(`delivery-row-${id}`).getByRole('button').first().click();
  };

  test('AXI-3123 — a table with decimal commas gives the same numbers as one with points, and the page says which was read', async ({ page }) => {
    const { id } = await space.addTables(packageOf([withCommas]));
    const { status, cells } = await fullTable(id, '14.1.1');
    expect(status).toBe('parsed');
    const mean = cells.find(({ raw }) => raw === '54,2 (8,10)')!;
    expect(mean.components.map(({ statistic, value }) => [statistic, value])).toEqual([['mean', '54.2'], ['sd', '8.10']]);
    expect(cells.find(({ raw }) => raw === '56,0')!.components.map(({ value }) => value)).toEqual(['56.0']);
    await openDelivery(page, id);
    await expect(page.getByTestId('delivery-summary')).toContainText('decimal separator: Comma (12,4)');
  });

  test('AXI-3125 AXI-3129 AXI-3132 — a file with a password is refused, and the reason is said', async ({ page }) => {
    // One locked file does not hold the package back: it is listed with its reason, and the rest is read.
    const { id } = await space.addTables(zipOf({ 't_14_1_1.pdf': fixture('t_14_1_1_locked.pdf'), 't_14_1_2.rtf': rtfOf({ ...completed, title: 'Disposition beside a locked file' }) }));
    const tables = await space.tables(id);
    expect(tables.find(({ sourceFile }) => sourceFile === 't_14_1_1.pdf')).toMatchObject({ status: 'unparsed', reasons: ['file_encrypted'] });
    expect(tables.find(({ sourceFile }) => sourceFile === 't_14_1_2.rtf')).toMatchObject({ number: '14.1.2' });
    await openDelivery(page, id);
    await expect(page.getByTestId('delivery-reasons')).toContainText('The file is password protected.');

    const documents = await space.get<unknown[]>('/documents');
    const deliveries = await space.get<unknown[]>('/deliveries');
    await space.open(page, 'scientist');
    await page.getByTestId('document-upload').locator('input[type="file"]').setInputFiles(join(FILES, 'with-password.docx'));
    await expect(page.getByTestId('report-upload-error')).toHaveText(LOCKED);
    await space.open(page, 'scientist', '?tab=deliveries');
    await page.getByTestId('report-upload-toggle').click();
    await page.getByTestId('delivery-upload').locator('input[type="file"]').setInputFiles(join(FILES, 'with-password.zip'));
    await expect(page.getByTestId('report-upload-error')).toHaveText(LOCKED);
    expect(await space.get<unknown[]>('/documents')).toEqual(documents);
    expect(await space.get<unknown[]>('/deliveries')).toEqual(deliveries);
  });

  test('AXI-3127 — a damaged file is refused, and a table that contradicts itself or cannot be read in full is only partial', async ({ page }) => {
    const damaged = rtfOf({ ...completed, number: '14.1.4' }).subarray(0, 900);
    const { id } = await space.addTables(zipOf({ 't_total.rtf': rtfOf(completed), 't_smudged.rtf': rtfOf(smudged), 't_damaged.rtf': damaged }));
    const tables = await space.tables(id);
    expect(tables.find(({ sourceFile }) => sourceFile === 't_damaged.rtf')).toMatchObject({ status: 'unparsed', reasons: ['file_corrupt'], number: null });
    expect(await fullTable(id, '14.1.2')).toMatchObject({ status: 'partial', reasons: ['check_row_total'] });
    const { status, reasons, cells } = await fullTable(id, '14.1.3');
    expect({ status, reasons }).toEqual({ status: 'partial', reasons: ['cell_unreadable'] });
    expect(cells.filter((cell) => cell.status === 'unread')).toEqual([expect.objectContaining({ raw: '6?(60.0', components: [] })]);

    await openDelivery(page, id);
    const why = page.getByTestId('delivery-reasons');
    for (const reason of ['Row totals do not add up.', 'Some cells could not be read and have no value.', 'The file is damaged and could not be opened.']) await expect(why).toContainText(reason);
  });

  test('AXI-3131 — a results file with a structure the reader does not know is never read as complete', async ({ page }) => {
    const known = JSON.parse(unzip(fixture('formats.zip'))['results.json'].toString()) as { analyses: Array<{ results: object[] }> };
    const added = structuredClone(known);
    added.analyses[0].results = added.analyses[0].results.map((result) => ({ ...result, bayesFactor: '3.1' }));
    const { analyses, ...without } = known;
    const { id } = await space.addTables(zipOf({
      'added-field.json': Buffer.from(JSON.stringify(added)),
      'other-standard.json': Buffer.from(JSON.stringify({ ...without, evaluations: analyses })),
      'something-else.json': Buffer.from(JSON.stringify({ rows: [{ visit: 1 }] })),
    }));
    const found = new Map((await space.tables(id)).map((table) => [table.sourceFile, { status: table.status, reasons: table.reasons }]));
    expect(found.get('added-field.json')).toEqual({ status: 'partial', reasons: ['unmapped_field'] });
    expect(found.get('other-standard.json')).toEqual({ status: 'unparsed', reasons: ['schema_version_unsupported'] });
    expect(found.get('something-else.json')).toEqual({ status: 'unparsed', reasons: ['format_unsupported'] });
    await openDelivery(page, id);
    await expect(page.getByTestId('delivery-reasons')).toContainText('Some fields of the results file were not recognised.');
  });

  test('AXI-3127 AXI-3133 — a package of 300 tables is read in under five minutes, and none is left out', async ({ page }, info) => {
    const start = Date.now();
    const { id } = await space.addTables(packageOf(manyTables(300)));
    const seconds = (Date.now() - start) / 1000;
    info.annotations.push({ type: 'measured', description: `${seconds} s for 300 tables` });
    expect(seconds).toBeLessThan(300);
    const tables = await space.tables(id);
    expect(tables).toHaveLength(300);
    expect(new Set(tables.map(({ status }) => status))).toEqual(new Set(['parsed']));
    await openDelivery(page, id);
    await expect(page.getByTestId('table-count-parsed')).toContainText('300');
  });

  test('AXI-3136 AXI-3138 — the seven steps of a report space are counted, with ids and no content', async ({ page }) => {
    const sent = await eventsOf(page);
    await openAs(page, 'scientist', `/projects/${person.place.projectId}/reports`);
    await page.getByTestId('report-space-new').click();
    const name = `Axiomab events ${Date.now()}`;
    await page.getByTestId('report-space-create-page').getByRole('textbox').first().fill(name);
    await page.getByRole('button', { name: 'Create report space' }).click();
    await expect(page.getByTestId('report-space-page')).toContainText(name);
    const upload = (area: string, file: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0]) => page.getByTestId(area).locator('input[type="file"]').setInputFiles(file);
    await upload('document-upload', join(FILES, 'with-password.docx'));
    await expect(page.getByTestId('report-upload-error')).toBeVisible();
    await upload('document-upload', join(FILES, 'report-draft-1.docx'));
    await expect(page.getByTestId('document-outline')).toBeVisible({ timeout: 120_000 });
    await page.getByTestId('report-tab-deliveries').click();
    const unclear = { ...withCommas, title: 'Layout of the events', columns: [`Arm of ${name}`, `Arm of ${name}`] };
    await upload('delivery-upload', { name: 'axiomab-tables.zip', mimeType: 'application/zip', buffer: packageOf([unclear]) });
    await page.getByTestId(/^table-correct-/).click({ timeout: 120_000 });
    const names = page.getByTestId('column-assignment').getByRole('textbox');
    await names.nth(-2).fill('Placebo (N=10)');
    await names.last().fill('Active (N=20)');
    await page.getByLabel('Save as layout profile').check();
    await page.getByLabel('Layout profile name').fill(`Profile of ${name}`);
    await page.getByTestId('mapping-save').click();
    await expect(page.getByTestId('mapping-result')).toBeVisible({ timeout: 60_000 });

    const id = expect.stringMatching(/^[0-9a-f-]{36}$/);
    const props: Record<string, object> = {
      report_space_created: { space_id: id }, report_upload_refused: { space_id: id, reason: 'REPORT_UPLOAD_ENCRYPTED' },
      report_document_uploaded: { space_id: id, document_id: id }, table_delivery_uploaded: { space_id: id, delivery_id: id },
      table_delivery_summary_opened: { space_id: id, delivery_id: id }, table_mapping_correction_opened: { space_id: id, delivery_id: id, table_id: id },
      layout_profile_saved: { space_id: id, delivery_id: id, table_id: id, profile_id: id },
    };
    for (const [event, expected] of Object.entries(props)) {
      await expect.poll(() => sent(event), event).toHaveLength(1);
      expect(sent(event)[0], event).toMatchObject({ actor_role: expect.any(String), props: expected });
      expect(Object.keys((sent(event)[0] as { props: object }).props).sort(), event).toEqual(Object.keys(expected).sort());
    }
    expect(JSON.stringify(Object.keys(props).flatMap(sent))).not.toMatch(/axiomab|demographics|password|\.docx|\.zip|@agents/i);
  });

  test('AXI-3132 — a colleague who may not open the project is refused on every route of its reports', async () => {
    await privateStudy();
    const owner = await Person.at('platform', { ...HOME, project: 'Private passport study' });
    const hidden = await ReportSpace.open(owner, 'Hidden from a colleague');
    const report = await hidden.addReport('report-draft-1.docx');
    const delivery = await hidden.addTables('tables-delivery-1.zip');
    const run = await hidden.verify(report.id, delivery.id);
    const { files } = await hidden.get<{ files: Array<{ id: string }> }>(`/deliveries/${delivery.id}`);
    const [table] = await hidden.tables(delivery.id);
    const [claim] = await hidden.claims(run.id);
    const routes = routesOf(hidden, { documentId: report.id, deliveryId: delivery.id, fileId: files[0].id, tableRowId: table.id, runId: run.id, claimId: claim.id });
    const state = async () => Promise.all(['/documents', '/deliveries', '/verification-runs', '/conventions'].map((rest) => hidden.get<unknown>(rest)));
    const before = await state();

    const member = await colleague();
    const answers = [];
    for (const [method, path] of routes) {
      const answer = await member.api.fetch(path, { method, ...(method === 'GET' ? {} : { data: {} }) });
      answers.push({ route: `${method} ${path}`, status: answer.status() });
    }
    expect(answers.filter(({ status }) => status !== 403 && status !== 404)).toEqual([]);
    expect(await state()).toEqual(before);
    // The refusal is about the person: the owner reads the same things.
    for (const [, path] of readable(routes).filter(([, each]) => /\/(documents|deliveries|verification-runs)(\/[^/]+)?(\/(outline|tables|claims))?$/.test(each))) await read(owner.api.get(path));
    // Nor does the space open from a project the colleague may open.
    expect((await member.api.get(space.as(member).path().replace(space.id, hidden.id))).status()).toBe(404);
    await member.api.dispose();
    await owner.api.dispose();
  });
});
