import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import { container, MAY_STOP, NO_DOCKER, startAgents } from '../AXI-3006/harness/runs';
import { API, claimsIn, countOf, ReportSpace, type Run, signatory } from '../AXI-3013/harness/reports';
import { check, type Checked, type FullTable, type Judged, numberIn, reportWith, tablesWith, NO_CONVENTIONS } from './harness/planted';

/** AXI-3223: what the operational cases on checking numbers did not show yet (Number-Verifier-And-Proof-Map). */
const AGE = 'The mean (SD) age was 54.6 (11.8) years';
const DEMOGRAPHICS = 't_14_1_2_demographics.rtf';
/** The same table for the safety population, where the mean age is another one. */
const forSafety = () => tablesWith(DEMOGRAPHICS, 't_14_1_9_demographics.rtf', ['14.1.2', '14.1.9'], ['Full Analysis Set', 'Safety Population'], ['54.6 (11.8)', '54.3 (11.7)']);

test.describe('Operational cases: checking numbers', () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let person: Person;
  let draft: Checked;

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    if (!PASSWORD) return;
    person = await signatory();
    draft = await check(await ReportSpace.open(person, 'Checked draft'));
  });
  test.afterAll(() => person?.api.dispose());

  const open = (title: string) => ReportSpace.open(person, title);
  const all = async ({ space, run }: Checked) => (await space.claims(run.id)) as Judged[];

  test('FR1, OQ-09 — dates, section numbers, references and protocol numbers are left out', async () => {
    const sentence = 'The study ran from 12 March 2024 to 4 June 2025 under protocol 2024-117 (see Section 7.1, Table 14.2.1 and earlier work [12]).';
    const planted = await check(await open('Left out'), reportWith(['Rheumatoid arthritis is a chronic inflammatory disease of the joints.', sentence]));
    const numbers = await claimsIn(planted.space, planted.report.id, planted.run.id, 'The study ran from') as Judged[];
    expect(numbers.map(({ text }) => text)).toEqual(['12', '2024', '4', '2025', '2024', '117', '7.1', '14.2.1', '12']);
    for (const number of numbers) expect(number).toMatchObject({ status: 'out_of_scope', reason: 'declared_exclusion', source: null });
    expect(planted.run.coverage.inScope, 'they are not in the coverage').toBe(draft.run.coverage.inScope);
  });

  test('FR2, OQ-09 — a number carries its statistic, arm, population, time point, unit and the table it cites', async () => {
    const worded = `In the full analysis set, the mean (SD) age (Table 14.1.2) was 54.6 (11.8) years`;
    const planted = await check(await open('Context'), reportWith([AGE, worded]));
    const { context } = await numberIn(planted, worded, '54.6');
    expect(context).toMatchObject({ statistic: 'mean', unit: 'year', citedTable: '14.1.2', arm: 'Axiomab 100 mg' });
    expect(context.population).toMatch(/^full analysis set$/i);
    const later = await numberIn(planted, 'mean DAS28-CRP at Week 52 was 2.91', '2.91');
    expect(later.context.timepoint).toMatch(/^week 52$/i);
  });

  test('FR4, OQ-09 — each number has exactly one of the four statuses, and the counts add up', async () => {
    const numbers = await all(draft);
    const statuses = ['verified', 'mismatch', 'unmatched', 'out_of_scope'];
    expect([...new Set(numbers.map(({ status }) => status))].sort(), 'the draft has all four').toEqual([...statuses].sort());
    expect(new Set(numbers.map(({ id }) => id)).size, 'no number is listed twice').toBe(numbers.length);
    const [verified, mismatch, unmatched, outOfScope] = statuses.map((status) => countOf(numbers, status));
    expect(draft.run.counts).toEqual({ verified, mismatch, unmatched, outOfScope });
    expect(verified + mismatch + unmatched + outOfScope).toBe(numbers.length);
  });

  test('FR10, OQ-09, OQ-11 — each result names its rule and the cells that were considered', async () => {
    const { space, tables } = draft;
    const read = await Promise.all((await space.tables(tables.id)).map(({ id }) => space.get<FullTable>(`/deliveries/${tables.id}/tables/${id}`)));
    // The size of a group stands in the heading of a column, whose address is that of the table with "#hc" and the column.
    const cells = new Set(read.flatMap((table) => [...table.cells.map(({ cellId }) => cellId), ...table.cells.filter(({ columnPath }) => columnPath.some((label) => /\bN\s*=/.test(label))).map(({ cellId }) => cellId.replace(/#r\d+c(\d+)$/, '#hc$1'))]));
    for (const number of await all(draft)) {
      expect(number).toMatchObject({ ruleId: expect.stringMatching(/^rule\./), ruleVersion: expect.stringMatching(/\S/) });
      for (const cell of number.candidateCellIds) expect(cells.has(cell), `${cell} is a cell of the delivery`).toBe(true);
      if (number.source) expect(number.candidateCellIds).toContain(number.source.cellId);
      if (['verified', 'mismatch'].includes(number.status)) expect(number.candidateCellIds, number.text).not.toHaveLength(0);
    }
    expect((await numberIn(draft, 'mean DAS28-CRP at Week 52 was 2.91', '2.91')).candidateCellIds, 'none was found').toEqual([]);

    const twice = await check(await open('Two candidates'), reportWith([`${AGE}`, `In the treated set, the mean (SD) age was 54.6 (11.8) years`]), forSafety());
    const open54 = await numberIn(twice, 'In the treated set', '54.6');
    expect(open54).toMatchObject({ status: 'unmatched', ambiguous: true });
    expect(new Set(open54.candidateCellIds).size).toBe(2);
  });

  test('FR3, OQ-10 — with the service that talks to a language model stopped, a check gives the same result', async () => {
    test.skip(!MAY_STOP, NO_DOCKER);
    const { space, report, tables, run } = draft;
    container('stop', 'agents');
    let again: Run;
    try {
      expect((await person.api.get(`${API}/agent-runs?limit=1`)).ok(), 'the service is down').toBe(false);
      again = await space.verify(report.id, tables.id);
    } finally {
      await startAgents(person);
    }
    expect(again.id).not.toBe(run.id);
    expect(again.resultHash).toBe(run.resultHash);
  });

  test('FR5, OQ-10 — a value of another population and a value in another unit are found, each by its type', async () => {
    const report = reportWith([AGE, 'In the safety population, the mean (SD) age was 54.6 (11.8) years'], ['Mean body weight was 77 kg', 'Mean body weight was 76.42 g']);
    const planted = await check(await open('Two types'), report, forSafety());
    expect(await numberIn(planted, 'In the safety population, the mean (SD) age', '54.6')).toMatchObject({ status: 'mismatch', mismatchType: 'population', expectedValues: ['54.3'] });
    expect(await numberIn(planted, 'Mean body weight', '76.42')).toMatchObject({ status: 'mismatch', mismatchType: 'unit' });
  });

  test('FR7, OQ-12 — the decimal sign and a name of a population that the study declares are applied by the next check', async () => {
    const report = reportWith(['Mean body weight was 77 kg', 'Mean body weight was 76,420 kg'], [AGE, 'In the treated set, the mean (SD) age was 54.6 (11.8) years']);
    const before = await check(await open('Declared'), report, forSafety());
    const weight = (at: Checked) => numberIn(at, 'Mean body weight', '76,420');
    const age = (at: Checked) => numberIn(at, 'In the treated set', '54.6');
    expect(await weight(before), 'read as seventy-six thousand').toMatchObject({ status: 'mismatch' });
    expect(await age(before), 'the name says nothing yet').toMatchObject({ status: 'unmatched', ambiguous: true });

    const { space, report: document, tables } = before;
    const checkWith = async (conventions: object): Promise<Checked> => {
      await space.put('/conventions', { conventions: { ...NO_CONVENTIONS, ...conventions } });
      return { ...before, run: await space.verify(document.id, tables.id) };
    };
    const populations = [{ name: 'Safety Population', synonyms: ['treated set'] }];
    const named = await checkWith({ populations });
    expect(named.run.conventionsHash).not.toBe(before.run.conventionsHash);
    expect(await age(named)).toMatchObject({ status: 'mismatch', mismatchType: 'population', expectedValues: ['54.3'] });
    expect(await weight(named), 'nothing was said about the decimal sign').toMatchObject({ status: 'mismatch' });
    const withComma = await checkWith({ populations, decimalSeparator: 'comma' });
    expect(withComma.run.conventionsHash).not.toBe(named.run.conventionsHash);
    expect(await weight(withComma)).toMatchObject({ status: 'verified' });
  });

  test('FR8, OQ-13 — the rules set the status verified on a number that stands in two tables with the same value, and name both cells', async () => {
    const same = tablesWith(DEMOGRAPHICS, 't_14_1_9_demographics.rtf', ['14.1.2', '14.1.9']);
    const planted = await check(await open('Agreeing cells'), reportWith([' (Table 14.1.2)', '']), same);
    const age = await numberIn(planted, AGE, '54.6');
    expect(age).toMatchObject({ status: 'verified', ambiguous: false });
    expect(new Set(age.candidateCellIds).size).toBe(2);
  });

  test('FR12, OQ-15 — the Proof Map shows how many numbers have each status, and how many mismatches there are of each type', async ({ page }) => {
    await draft.space.open(page, 'scientist', `/proof-map/${draft.run.id}`);
    const { verified, mismatch, unmatched, outOfScope } = draft.run.counts;
    const counts = { Verified: verified, Mismatch: mismatch, Unmatched: unmatched, 'Out of scope': outOfScope };
    const said = (of: Record<string, number>) => Object.entries(of).map(([label, count]) => new RegExp(`^${label}\\s*${count}$`));
    await expect(page.getByRole('group', { name: 'Filter by status' }).getByRole('button')).toHaveText(said(counts));
    const types = page.getByRole('group', { name: 'Filter mismatches by type' });
    const planted = { Value: 4, Rounding: 1, Denominator: 1, 'Percentage vs n/N': 1, Direction: 1 };
    await expect(types.getByRole('button')).toHaveText(said(planted));
    const mismatches = Object.values(planted).reduce((sum, count) => sum + count, 0);
    expect(mismatches).toBe(draft.run.counts.mismatch);
  });
});
