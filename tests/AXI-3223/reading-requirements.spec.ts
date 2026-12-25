import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NO_STACK, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import { MAY_STOP, NO_DOCKER } from '../AXI-3006/harness/runs';
import { type Named, ReportSpace, signatory } from '../AXI-3013/harness/reports';
import { unzip, zipOf } from '../AXI-3013/harness/zip';
import { threeCallers } from './harness/callers';
import { type FullTable, sha256, tableOf } from './harness/planted';
import { askedWith, type Call, type Switches } from './harness/stack';
import { counted, type Head, packageOf, type Written } from './harness/tables';

/** AXI-3223: requirements on reading reports and tables (Report-Document-Ingestion) that no end-to-end test showed. */
interface Delivery extends Named { ingestionStatus: string; ingestionReason: string | null; files: Array<{ path: string; sizeBytes: number; sha256: string }> }

const MIB = 1024 * 1024;
const BACK = process.env.BACK_SRC ?? '';
const DEFINITION = join(BACK, 'apps/gateway/api-definition/gateway-api.v1.json');
const REPORT_ROUTE = /^\/api\/v1\/(projects\/\{projectId\}\/(report-spaces|section-templates|layout-profiles)|certificate-validity)(\/|$)/;
const DRAFTING = /\/(section-drafts|section-templates|draft-links)(\/|$)/;
const TREATMENT: Head[][] = [
  [{ text: '' }, { text: 'Treatment', span: 2 }],
  [{ text: 'Preferred term' }, { text: 'Low dose (N=150)' }, { text: 'High dose (N=140)' }],
];
const TERMS = Array.from({ length: 60 }, (_, at) => [`Term ${at + 1}`, `${at + 1}`, `${at + 61}`]);
const events = (number: string, ...pages: string[][][]): Written => ({ number, title: `Events ${number}`, header: TREATMENT, pages });

test.describe('Requirements on reading reports and tables', () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 600_000 });
  let person: Person;

  test.beforeAll(async () => {
    if (PASSWORD) person = await signatory();
  });
  test.afterAll(() => person?.api.dispose());

  test('FR17 — a table whose totals, columns or percentages do not agree is only partly read, and names the check that failed', async () => {
    const space = await ReportSpace.open(person, 'Cross-checks');
    const { id } = await space.addTables(packageOf(
      counted('14.9.1'),
      counted('14.9.2', { Female: ['6 (60.0%)', '9 (45.0%)', '16 (53.3%)'] }),
      counted('14.9.3', { Female: ['6 (60.0%)', '9 (54.0%)', '15 (50.0%)'] }),
      counted('14.9.4', {}, 'Male'),
    ));
    const read = Object.fromEntries((await space.tables(id)).map(({ number, status, reasons }) => [number, { status, reasons }]));
    expect(read).toEqual({
      '14.9.1': { status: 'parsed', reasons: [] },
      '14.9.2': { status: 'partial', reasons: ['check_row_total'] },
      '14.9.3': { status: 'partial', reasons: ['check_n_over_n'] },
      '14.9.4': { status: 'partial', reasons: ['check_column_count'] },
    });
  });

  test('FR3 EC1 — a table over three pages with repeated headers is one table, with the cells of the same table on one page', async () => {
    const space = await ReportSpace.open(person, 'Pages');
    const paged = events('14.9.5', TERMS.slice(0, 25), TERMS.slice(25, 50), TERMS.slice(50));
    const { id } = await space.addTables(packageOf(paged, events('14.9.6', TERMS)));
    expect((await space.tables(id)).map(({ number }) => number).sort()).toEqual(['14.9.5', '14.9.6']);
    const contentOf = ({ cells }: FullTable) => cells.map(({ rowPath, columnPath, raw }) => ({ rowPath, columnPath, raw }));
    const [several, one] = [await tableOf(space, id, '14.9.5'), await tableOf(space, id, '14.9.6')];
    expect(contentOf(several)).toHaveLength(120);
    expect(contentOf(several)).toEqual(contentOf(one));
    expect([...new Set(several.cells.map(({ position }) => position.page))].sort()).toEqual([1, 2, 3]);
  });

  test('FR6 EC3 — a merged header names each column below it', async () => {
    const space = await ReportSpace.open(person, 'Merged header');
    const { id } = await space.addTables(packageOf(events('14.9.7', TERMS.slice(0, 2))));
    const { cells } = await tableOf(space, id, '14.9.7');
    expect(cells.map(({ rowPath, columnPath, raw }) => [rowPath, columnPath, raw])).toEqual([
      [['Term 1'], ['Treatment', 'Low dose (N=150)'], '1'], [['Term 1'], ['Treatment', 'High dose (N=140)'], '61'],
      [['Term 2'], ['Treatment', 'Low dose (N=150)'], '2'], [['Term 2'], ['Treatment', 'High dose (N=140)'], '62'],
    ]);
  });

  test('NFR2 — a package of 200 MB is stored and read, and a larger one is refused', async () => {
    const space = await ReportSpace.open(person, 'Large package');
    const table = unzip(packageOf(counted('14.9.1')));
    const log = randomBytes(200 * MIB - zipOf({ ...table, 'logs/run.log': Buffer.alloc(0) }).length);
    const largest = zipOf({ ...table, 'logs/run.log': log });
    expect(largest).toHaveLength(200 * MIB);
    const { id } = await space.addTables(largest);
    const delivery = await space.get<Delivery>(`/deliveries/${id}`);
    expect(delivery.files).toContainEqual(expect.objectContaining({ path: 'logs/run.log', sizeBytes: log.length, sha256: sha256(log) }));
    expect(await tableOf(space, id, '14.9.1')).toMatchObject({ status: 'parsed' });

    const refused = await space.send('/deliveries', Buffer.concat([largest, Buffer.alloc(1)]), 'tables.zip');
    expect(refused.status(), await refused.text()).toBe(413);
    expect(await refused.text()).toContain('REPORT_UPLOAD_TOO_LARGE');
    expect(await space.get<Named[]>('/deliveries')).toHaveLength(1);
  });

  test('FR7 EC7 — tables too large for the memory of the service are not read, the page says to split them, and a part of them is read', async ({ page }) => {
    const space = await ReportSpace.open(person, 'Too large');
    const rows = Array.from({ length: 500 }, (_, at) => [`Term ${at + 1}`, `${at + 1}`, `${at + 501}`]);
    const tables = Array.from({ length: 120 }, (_, at) => events(`14.8.${at + 1}`, rows));
    const answer = await space.send('/deliveries', packageOf(...tables), 'all.zip');
    expect(answer.ok(), await answer.text()).toBe(true);
    const { delivery } = (await answer.json()) as { delivery: Named };
    const now = () => space.get<Delivery>(`/deliveries/${delivery.id}`);
    await expect.poll(async () => (await now()).ingestionStatus, { timeout: 240_000 }).toMatch(/^(ingested|failed)$/);
    expect(await now()).toMatchObject({ ingestionStatus: 'failed', ingestionReason: 'model_too_large' });
    expect(await space.tables(delivery.id)).toEqual([]);

    await space.open(page, 'scientist', '?tab=deliveries');
    await expect(page.getByText('Split the package and upload the parts separately.').first()).toBeVisible();
    const part = await space.addTables(packageOf(...tables.slice(0, 40)));
    expect((await space.tables(part.id)).map(({ status }) => status)).toEqual(Array(40).fill('parsed'));
  });

  test('FR19 — while a switch is off its routes do not exist, for a person, an agent run and a public link', async () => {
    test.skip(!MAY_STOP, NO_DOCKER);
    test.skip(!existsSync(DEFINITION) || !process.env.RABBITMQ_URL, 'set BACK_SRC, for the list of all routes, and RABBITMQ_URL, for the token of an agent run');
    const { paths } = JSON.parse(readFileSync(DEFINITION, 'utf8')) as { paths: Record<string, object> };
    const routes = Object.entries(paths).filter(([path]) => REPORT_ROUTE.test(path))
      .flatMap(([path, methods]) => Object.keys(methods).map((method) => ({ path, method: method.toUpperCase() })));
    expect(routes.length, 'routes of report checking').toBeGreaterThan(50);
    const space = await ReportSpace.open(person, 'Switches');
    const filled = (path: string) => path.replace('{projectId}', person.place.projectId).replace('{spaceId}', space.id).replace(/\{\w+\}/g, '00000000-0000-4000-8000-000000000000');
    const callers = Object.entries(await threeCallers(person));
    const calls: Call[] = callers.flatMap(([, headers]) => routes.map(({ path, method }) => ({ method, path: filled(path), headers })));
    const listOf = (switches: Switches, code: string) => askedWith(switches, calls).map(({ status, code: said }, at) => ({
      who: callers[Math.floor(at / routes.length)][0], route: `${calls[at].method} ${routes[at % routes.length].path}`, status, isOff: status === 404 && said === code,
    }));

    const off = listOf({ REPORT_VERIFICATION_ENABLED: 'false', REPORT_DRAFTING_ENABLED: 'true' }, 'REPORT_VERIFICATION_DISABLED');
    expect(off.filter(({ isOff }) => !isOff), 'routes that answer although checking is off').toEqual([]);
    const notSet = listOf({ REPORT_VERIFICATION_ENABLED: '', REPORT_DRAFTING_ENABLED: '' }, 'REPORT_VERIFICATION_DISABLED');
    expect(notSet.filter(({ isOff }) => !isOff), 'off until it is switched on').toEqual([]);
    const checkingOnly = listOf({ REPORT_VERIFICATION_ENABLED: 'true', REPORT_DRAFTING_ENABLED: 'false' }, 'REPORT_DRAFTING_DISABLED');
    expect(checkingOnly.filter(({ route, isOff }) => isOff !== DRAFTING.test(route)), 'only drafting is off').toEqual([]);
    expect(checkingOnly.filter(({ who, status }) => who !== 'nobody' && status === 401), 'the person and the agent run are signed in').toEqual([]);
  });
});
