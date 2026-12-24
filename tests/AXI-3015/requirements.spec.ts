import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { NO_STACK, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import { eventsOf } from '../AXI-3013/harness/events';
import { fixture, ReportSpace, signatory, type Claim, type Named } from '../AXI-3013/harness/reports';
import { manyTables, packageOf, type PrintedTable } from '../AXI-3013/harness/tables';
import { unzip, zipOf } from '../AXI-3013/harness/zip';
import { agentOf, HAS_RUN_TOKENS, NO_RUN_TOKENS } from './harness/agent-run';
import { identityOf, signOnPage, typeIdentity } from './harness/signing';

/** The requirements of epic AXI-3015 that no scenario of `recut-and-signoff.spec.ts` reaches. */
const AUDIT_DB = process.env.REPORTS_DATABASE_URL ?? '';
const UUID = /^[0-9a-f-]{36}$/;
interface Recut extends Named { status: string; diffHash: string; createdAt: string; completedAt: string; unpairedOld: unknown[]; unpairedNew: unknown[] }
interface ComparedTable { ordinal: number; change: string; new: { number: string } | null; cellCounts: Record<string, number> }
interface Cell { change: string; isMoved: boolean; rowPath: string[]; columnPath: string[]; oldValue: string | null; newValue: string | null }

const REASONS: PrintedTable = {
  number: '14.1.2', title: 'Patients Who Left the Study', columns: ['Placebo (N=10)', 'Active (N=20)'],
  rows: [['Adverse event', '1 (10.0)', '3 (15.0)'], ['Lost to follow-up', '2 (20.0)', '4 (20.0)'], ['Withdrew consent', '3 (30.0)', '5 (25.0)'], ['Protocol deviation', '0 (0.0)', '1 (5.0)']],
};
const [adverse, lost, consent, deviation] = REASONS.rows;
/** One row gone, one new, one in another place with the same values, one with another value. */
const LATER: PrintedTable = { ...REASONS, rows: [consent, adverse, ['Lost to follow-up', '2 (20.0)', '6 (30.0)'], ['Death', '0 (0.0)', '2 (10.0)']] };

test.describe('What a new delivery and a signature must also hold to', { tag: ['@SI-088', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let person: Person;
  test.beforeAll(async () => { if (PASSWORD) person = await signatory(); });
  test.afterAll(async () => { await person?.api.dispose(); });

  async function compared(space: ReportSpace, before: Named, after: Named): Promise<Recut> {
    const { id } = await space.post<Named>('/recuts', { fromDeliveryId: before.id, toDeliveryId: after.id }, 202);
    const recut = () => space.get<Recut>(`/recuts/${id}`);
    await expect.poll(async () => (await recut()).status, { timeout: 180_000 }).toMatch(/^(completed|failed)$/);
    const ended = await recut();
    expect(ended.status).toBe('completed');
    return ended;
  }

  test('AXI-3020 — a row that is added, removed or moved is shown as such, with its old and its new values', async ({ page }) => {
    const space = await ReportSpace.open(person, 'Rows');
    const recut = await compared(space, await space.addTables(packageOf([REASONS])), await space.addTables(packageOf([LATER])));
    const [table] = await space.get<ComparedTable[]>(`/recuts/${recut.id}/tables`);
    expect(table).toMatchObject({ change: 'changed', cellCounts: { added: 2, removed: 2, moved: 2, changed: 1 } });
    const { cells } = await space.get<{ cells: Cell[] }>(`/recuts/${recut.id}/tables/${table.ordinal}`);
    /** By column: the cells come in the order of their labels, not in the order they are printed. */
    const said = (row: string) => Object.fromEntries(cells.filter(({ rowPath }) => rowPath.at(-1) === row)
      .map(({ change, columnPath, oldValue, newValue }) => [columnPath.at(-1), [change, oldValue, newValue]]));
    const [placebo, active] = REASONS.columns;
    expect(said('Death')).toEqual({ [placebo]: ['added', null, '0 (0.0)'], [active]: ['added', null, '2 (10.0)'] });
    expect(said(deviation[0])).toEqual({ [placebo]: ['removed', '0 (0.0)', null], [active]: ['removed', '1 (5.0)', null] });
    expect(said(consent[0]), 'the fewest rows that explain the new order').toEqual({ [placebo]: ['moved', '3 (30.0)', '3 (30.0)'], [active]: ['moved', '5 (25.0)', '5 (25.0)'] });
    expect(said(lost[0])).toEqual({ [active]: ['changed', '4 (20.0)', '6 (30.0)'] });

    await space.open(page, 'scientist', `/recuts/${recut.id}`);
    await page.getByRole('button', { name: /Table 14\.1\.2/ }).first().click();
    const row = (label: string, column = active) => page.getByTestId('changed-cell').filter({ hasText: label }).filter({ hasText: column });
    await expect(row('Death')).toContainText('Old value none');
    await expect(row('Death')).toContainText('2 (10.0)');
    await expect(row('Death')).toContainText('Added');
    await expect(row(deviation[0])).toContainText('New value none');
    await expect(row(deviation[0])).toContainText('Removed');
    await expect(row(consent[0])).toContainText('Moved, same value');
  });

  test('NFR1, AXI-3020 — two deliveries of 300 tables are compared in under two minutes, twice with the same result', async ({}, info) => {
    test.setTimeout(1_200_000);
    const before = packageOf(manyTables(300));
    const after = packageOf(manyTables(300, (table, index) => (index % 3 ? table : { ...table, rows: [...table.rows.slice(1), ['One more term', '1 (2.0)', '1 (2.5)']] })));
    const hashes = [];
    for (const title of ['Large package', 'Large package again']) {
      const space = await ReportSpace.open(person, title);
      const recut = await compared(space, await space.addTables(before), await space.addTables(after));
      const seconds = (Date.parse(recut.completedAt) - Date.parse(recut.createdAt)) / 1000;
      info.annotations.push({ type: 'measured', description: `${seconds} s for 2 x 300 tables` });
      expect(seconds).toBeLessThan(120);
      const tables = await space.get<ComparedTable[]>(`/recuts/${recut.id}/tables`);
      expect([tables.length, tables.filter(({ change }) => change === 'changed').length]).toEqual([300, 100]);
      hashes.push(recut.diffHash);
    }
    expect(hashes[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(hashes[1]).toBe(hashes[0]);
  });

  /** Each event once, with these properties and no others. */
  async function counted(sent: (name: string) => object[], props: Record<string, object>): Promise<void> {
    for (const [event, expected] of Object.entries(props)) {
      await expect.poll(() => sent(event), event).toHaveLength(1);
      const [{ props: given }] = sent(event) as Array<{ props: object }>;
      expect(given, event).toEqual(expected);
    }
    expect(JSON.stringify(Object.keys(props).flatMap(sent))).not.toMatch(/axiomab|exposure|endpoint|ACR|\.rtf|@agents/i);
  }

  test('AXI-3022 AXI-3029 — opening an impact, confirming a pair, signing and certifying are counted, with ids and counts only', async ({ page }) => {
    const id = expect.stringMatching(UUID);
    const space = await ReportSpace.open(person, 'Axiomab counted');
    const report = await space.addReport('report-draft-1.docx');
    const first = await space.addTables('tables-delivery-1.zip');
    const run = await space.verify(report.id, first.id);
    const sent = await eventsOf(page);

    await space.open(page, 'scientist', '?tab=signoff');
    await signOnPage(page, '8 Extent of Exposure', identityOf(person));
    // The app sends events a few seconds later, or while the page is left, where a test cannot see them.
    const signed = { section_signed_off: { space_id: space.id, signoff_id: id, verification_run_id: run.id } };
    await counted(sent, signed);
    const open = (await space.get<Claim[]>(`/verification-runs/${run.id}/claims?status=mismatch`)).length;
    await space.open(page, 'scientist', '/certificates/new');
    const boxes = page.getByTestId('certificate-issue-page').getByRole('checkbox');
    await expect(boxes, 'one for each open finding').toHaveCount(open);
    for (const box of await boxes.all()) await box.check();
    await typeIdentity(page, identityOf(person));
    await page.getByRole('button', { name: 'Issue the certificate' }).click();
    await expect(page.getByTestId('certificate-page')).toBeVisible({ timeout: 60_000 });
    const certified = { verification_certificate_issued: { space_id: space.id, certificate_id: id, verification_run_id: run.id, open_findings: open } };
    await counted(sent, certified);

    const files = unzip(fixture('tables-delivery-2.zip'));
    const das28 = files['t_14_2_2_das28.rtf'].toString('latin1').replaceAll('14.2.2', '14.2.7');
    const second = await space.addTables(zipOf({ ...files, 't_14_2_2_das28.rtf': Buffer.from(das28, 'latin1') }));
    const recut = await compared(space, first, second);
    await space.open(page, 'scientist', `/recuts/${recut.id}`);
    const pairing = page.getByTestId('pairing-panel');
    await pairing.getByRole('button', { name: /^Use the suggestion for/ }).click();
    await counted(sent, { recut_impact_opened: { space_id: space.id, recut_id: recut.id, affected_claims: expect.any(Number), unpaired_tables: 1 } });
    await pairing.getByRole('button', { name: 'Confirm 1 table' }).click();
    await counted(sent, {
      table_pairing_confirmed: { space_id: space.id, recut_id: recut.id, pair_count: 1 },
      ...signed,
      ...certified,
    });
  });

  test('AXI-3023 — an agent that tries to sign or to certify is refused, and the attempt is on record with its run', async () => {
    test.skip(!HAS_RUN_TOKENS, NO_RUN_TOKENS);
    test.skip(!AUDIT_DB, 'set REPORTS_DATABASE_URL to the organisation database of the stack: no page or route shows this record');
    const space = await ReportSpace.open(person, 'Refused agent');
    const runId = randomUUID();
    const { api, userId } = await agentOf(person, runId);
    const signoff = { runId: randomUUID(), sectionAnchor: 'any', contentHash: 'a'.repeat(64) };
    for (const [rest, data] of [['/section-signoffs', signoff], ['/certificates', { runId: randomUUID(), openClaimIds: [] }]] as const) {
      const answer = await api.post(space.path(rest), { data });
      expect(answer.status(), rest).toBe(403);
      expect(await answer.text()).toContain('REPORT_AGENT_REFUSED');
    }
    await api.dispose();

    const database = new Client({ connectionString: AUDIT_DB });
    await database.connect();
    try {
      const query = `SELECT actor, project_id, meta FROM organization_svc.provenance_events
        WHERE type = 'REPORT_AGENT_REFUSED' AND subject_kind = 'ReportSpace' AND subject_id = $1 ORDER BY timestamp`;
      await expect.poll(async () => (await database.query(query, [space.id])).rows, { timeout: 30_000 }).toEqual(
        ['section_signoff', 'certificate_issue'].map((act) => ({ actor: userId, project_id: person.place.projectId, meta: { act, runId } })));
    } finally {
      await database.end();
    }
  });
});
