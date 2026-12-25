import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import { claimsIn, fixture, ReportSpace, signatory, type Claim, type Run } from '../AXI-3013/harness/reports';
import { edited } from '../AXI-3016/harness/word-file';
import { lookedUp, reader } from './harness/proof-map';

/** AXI-3309 (FR29, EC9, AC15): the source a person gave for a number is used by the next check of the same report. */
type Given = Claim & { isSourceGiven: boolean; confirmed: boolean; sourceNotUsed?: { reason: string; cellId: string | null }; likelySource: { agreement: string; cells: Array<{ cellId: string; value: string }> } | null };
const TOLD = 'nasopharyngitis was reported in';
const OTHER_ARM: [string, string] = ['12 patients (10.1%) in the placebo arm (Table 14.3.2)', '14 patients (10.1%) in the placebo arm (Table 14.3.2)'];
const FIRST = 'Nasopharyngitis was reported in 17 patients';
const draft = (group: string, count: string, ...more: Array<[string, string]>) =>
  edited(fixture('report-draft-1.docx'), [FIRST, `Among ${group}, ${TOLD} ${count} patients`], ...more);

test.describe('The source a person gave', { tag: ['@SI-088', '@SI-093', '@SI-090'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let person: Person;
  test.beforeAll(async () => {
    test.skip(!PASSWORD, NO_STACK);
    person = await signatory();
  });
  test.afterAll(async () => person?.api.dispose());

  test('AC15 — a corrected number keeps the cell a person named, and is open again when the text says something else', async ({ page }) => {
    const space = await ReportSpace.open(person, 'Given source');
    const tables = await space.addTables('tables-delivery-1.zip');
    const check = async (file: Buffer, told = TOLD) => {
      const report = await space.addReport(file);
      const run = await space.verify(report.id, tables.id) as Run & { counts: { verifiedGiven: number } };
      const numbers = await claimsIn(space, report.id, run.id, told) as Given[];
      return { run, of: (text: string) => numbers.find((claim) => claim.text === text)! };
    };

    const first = await check(draft('smokers', '19'));
    expect(first.of('19'), 'the rules alone name no cell').toMatchObject({ isSourceGiven: false, source: null });
    expect(first.run.counts.verifiedGiven).toBe(0);
    await space.open(page, 'scientist', `/proof-map/${first.run.id}`);
    await (await lookedUp(page, reader(page).locator(`[data-claim-id="${first.of('19').id}"]`))).click();
    await page.getByRole('button', { name: /Pick another cell/ }).click();
    const picker = page.getByRole('dialog', { name: 'Pick another cell' });
    await picker.getByLabel('Find a table').fill('14.3.2');
    await picker.getByRole('list', { name: 'Tables of the package' }).getByRole('button').click();
    await picker.getByRole('button', { name: /^17 \(13\.8\), .*Nasopharyngitis, Axiomab/ }).click();
    await picker.getByRole('button', { name: 'Check against this cell' }).click();
    await expect(picker).toHaveCount(0);
    await expect(reader(page).locator(`[data-claim-id="${first.of('19').id}"]`), 'compared with that cell, and wrong').toHaveAccessibleName(/^19, Mismatch/);

    // The writer corrects the number, and changes another number of the same sentence.
    const second = await check(draft('smokers', '17', OTHER_ARM));
    const kept = second.of('17');
    expect(kept).toMatchObject({ status: 'verified', isSourceGiven: true, source: { raw: '17 (13.8)', number: '14.3.2' } });
    expect(kept.decision, 'who named the cell, and in which check').toMatchObject({ kind: 'reassign', carriedFromRunId: first.run.id });
    expect(second.of('14'), 'no other number gets a source from it').toMatchObject({ isSourceGiven: false });
    expect(second.run.counts.verifiedGiven).toBe(1);
    await space.open(page, 'scientist', `/proof-map/${second.run.id}`);
    await expect(page.getByTestId('coverage')).toContainText('Source given by a person for 1 of the numbers found');
    await (await lookedUp(page, reader(page).locator(`[data-claim-id="${kept.id}"]`))).click();
    await expect(page.getByTestId('claim-pane')).toContainText('A person named that cell; the rules compared the number with it.');

    // EC9: nobody has read the cell for women.
    const third = await check(draft('women', '17', OTHER_ARM));
    const open = third.of('17');
    expect(open).toMatchObject({ isSourceGiven: false, confirmed: false, decision: null });
    expect(open.likelySource, 'the former cell is asked about').toMatchObject({ agreement: 'agrees', cells: [{ cellId: kept.source!.cellId, value: '17' }] });
    expect(third.run.counts.verifiedGiven).toBe(0);
    await space.open(page, 'scientist', `/proof-map/${third.run.id}`);
    await (await lookedUp(page, reader(page).locator(`[data-claim-id="${open.id}"]`))).click();
    await expect(page.getByTestId('claim-pane')).toContainText('women');
    await expect(page.getByTestId('coverage')).not.toContainText('Source given by a person');

    // EC9: another event with the same number. The cell of the first one never makes it a number that was found.
    const headache = 'Headache was reported in 17 patients';
    const fourth = await check(edited(fixture('report-draft-1.docx'), [FIRST, headache], OTHER_ARM), headache);
    const other = fourth.of('17');
    expect(other).toMatchObject({ status: 'unmatched', isSourceGiven: false, confirmed: false, decision: null, source: null });
    expect(other.likelySource?.cells.map(({ value }) => value), 'the cell of headache first, then the one a person named').toEqual(['11', '17']);
    expect(other.likelySource?.cells[1].cellId).toBe(kept.source!.cellId);
    expect(other.sourceNotUsed?.reason).toBe('text_changed');
    expect(fourth.run.counts.verifiedGiven).toBe(0);
    await space.open(page, 'scientist', `/proof-map/${fourth.run.id}`);
    await (await lookedUp(page, reader(page).locator(`[data-claim-id="${other.id}"]`))).click();
    await expect(page.getByTestId('source-not-used'), 'the person is told on the number').toBeVisible();
    await expect(page.getByTestId('likely-cell'), 'both cells are offered').toHaveCount(2);
  });
});
