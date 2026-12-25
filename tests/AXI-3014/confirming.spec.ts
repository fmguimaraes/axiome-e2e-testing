import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import { claimsIn, fixture, ReportSpace, signatory, type Claim, type Named, type Run } from '../AXI-3013/harness/reports';
import { confirmNumbers, inventedPassword, NEW_NAME, newcomer, removeNewcomers } from '../AXI-3015/harness/signing';
import { edited } from '../AXI-3016/harness/word-file';
import { lookedUp, reader } from './harness/proof-map';
import { eventsOf } from '../AXI-3013/harness/events';

/** AXI-3323 (FR31, FR32, FR33): the rules find a number in a table; only a person makes it verified. */
type Confirmable = Claim & { confirmed?: boolean; likelySource?: { doubts?: object[] } | null };
const SENTENCE = 'In the placebo arm, 97 of 120 patients';
const MIXED = 'In the Axiomab 100 mg arm, 108 of 124 patients (88.1%)';
const TURNED: [string, string] = [
  'TEAEs were reported in 64.2% of patients in the Axiomab 100 mg arm and 57.1% of patients in the placebo arm',
  // With both numbers the rules find the order wrong and say so; with one a person has to.
  'TEAEs were less frequent in the Axiomab 100 mg arm (64.2%) than in the placebo arm',
];
/** Where these words may stand while nobody has confirmed anything. */
const ALLOWED = [
  /^0 of [\d,]+ verified by a person/, /^Verified(\s*0)?$/, /^Proof Map$/i,
  /A number is verified once a person has confirmed it\.$/,
];

const act = (page: Page) => page.getByTestId('confirm-statement');
const pressed = (page: Page) => page.locator('[data-claim-id][aria-pressed="true"]');
/** By keyboard. The page may draw the row anew while the report still moves: the button is then looked up once more. */
const prove = async (page: Page, sentence: string) => {
  const button = page.getByRole('button', { name: `Prove it: ${sentence}` });
  await expect(async () => {
    await (await lookedUp(page, button)).focus({ timeout: 2_000 });
    await expect(button.first()).toBeFocused({ timeout: 1_000 });
  }).toPass({ timeout: 60_000 });
  await page.keyboard.press('Enter');
};
const select = async (page: Page, id: string) => (await lookedUp(page, page.locator(`[data-claim-id="${id}"]`))).click();

test.describe('A person confirms a statement', { tag: ['@SI-088', '@SI-010', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let person: Person;
  test.beforeAll(async () => {
    test.skip(!PASSWORD, NO_STACK);
    person = await signatory();
  });
  test.afterAll(async () => {
    if (PASSWORD) await removeNewcomers();
    await person?.api.dispose();
  });

  interface Checked { space: ReportSpace; report: Named; run: Run; claims: () => Promise<Confirmable[]>; numbersOf: (sentence: string) => Promise<Confirmable[]> }
  async function checked(title: string, ...changes: Array<[string, string]>): Promise<Checked> {
    const space = await ReportSpace.open(person, title);
    const report = await space.addReport(edited(fixture('report-draft-1.docx'), ...changes));
    const run = await space.verify(report.id, (await space.addTables('tables-delivery-1.zip')).id);
    return {
      space, report, run, claims: () => space.claims(run.id),
      numbersOf: async (sentence) => (await claimsIn(space, report.id, run.id, sentence)).filter(({ status }) => status === 'verified'),
    };
  }
  const confirmedIds = async ({ claims }: Checked) => (await claims()).filter(({ confirmed }) => confirmed).map(({ id }) => id).sort();
  const open = (page: Page, { space, run }: Checked, who: Pick<Person, 'who'> = person, password?: string) => space.open(page, who.who, `/proof-map/${run.id}`, password);

  test('AC17 — before anybody confirms, no page of the report calls a number verified or proven', async ({ page }) => {
    const report = await checked('Nobody confirmed');
    expect(await confirmedIds(report)).toEqual([]);
    const claims = async () => (await page.locator('main').innerText()).split('\n').map((line) => line.trim())
      .filter((line) => /\b(verified|proven)\b/i.test(line) && !ALLOWED.some((allowed) => allowed.test(line)));

    await open(page, report);
    const { inScope, verified } = report.run.coverage;
    await expect(page.getByTestId('coverage-found')).toContainText(`${verified} of ${inScope} numbers found in a table`);
    await expect(page.getByTestId('coverage-verified')).toContainText(`0 of ${inScope} verified by a person`);
    await expect(reader(page).locator('[data-claim-appearance]').first()).toBeVisible();
    await expect(reader(page).locator('[data-claim-appearance="confirmed"]')).toHaveCount(0);
    expect(await claims(), 'the Proof Map').toEqual([]);
    const names = await reader(page).getByRole('button').evaluateAll((marks) => marks.map((mark) => mark.getAttribute('aria-label') ?? ''));
    expect(names.filter((name) => /, verified/i.test(name)), 'what a screen reader says').toEqual([]);

    await reader(page).locator('[data-claim-appearance="found"]').first().click();
    await expect(act(page)).toBeVisible();
    expect(await claims(), 'the pane of a number').toEqual([]);
    await report.space.open(page, 'scientist', '?tab=verification');
    await expect(page.getByTestId('verification-run')).toBeVisible();
    expect(await claims(), 'the list of checks').toEqual([]);
  });

  test('FR32 — one act verifies exactly one sentence, by keyboard, with name and date, and can be taken back', async ({ page }) => {
    const report = await checked('One sentence');
    const { inScope, verified: found } = report.run.coverage;
    const verified = page.getByTestId('coverage-verified');
    const sent = await eventsOf(page);
    await open(page, report);
    await prove(page, SENTENCE);
    const numbers = await report.numbersOf(SENTENCE);
    await expect(act(page).getByTestId('number-to-confirm')).toHaveCount(numbers.length);
    for (const { source } of numbers) await expect(act(page)).toContainText(`The cell reads ${source!.raw}`);
    await expect(act(page), 'the table').toContainText('14.1.1');

    await page.keyboard.press('Alt+Enter');
    await expect(verified).toContainText(`${numbers.length} of ${inScope} verified by a person`);
    await expect(page.getByTestId('coverage-found'), 'what the rules found stays as it was').toContainText(`${found} of ${inScope}`);
    // FR22: how many numbers and where, never which words or values.
    const ids = { report_document_id: report.report.id, verification_run_id: report.run.id };
    const propsOf = (name: string) => (sent(name) as Array<{ props: object }>).map(({ props }) => props);
    await expect.poll(() => propsOf('statement_confirmed')).toEqual([{ ...ids, number_count: numbers.length, place: 'sentence' }]);
    expect(await confirmedIds(report), 'these numbers and no other').toEqual(numbers.map(({ id }) => id).sort());

    await page.reload();
    await expect(verified).toContainText(`${numbers.length} of ${inScope} verified by a person`);
    await select(page, numbers[0].id);
    const decision = page.getByTestId('claim-decision');
    await expect(decision).toContainText(/^Confirmed by Sofia Scientist/);
    await expect(decision).toContainText(String(new Date().getFullYear()));
    await page.getByRole('button', { name: 'Take the confirmation back' }).click();
    await expect(verified).toContainText(`${numbers.length - 1} of ${inScope} verified by a person`);
    expect(await confirmedIds(report)).toEqual(numbers.slice(1).map(({ id }) => id).sort());

    await expect.poll(() => propsOf('confirmation_withdrawn')).toEqual([{ ...ids, claim_id: numbers[0].id, number_count: 1, place: 'sentence' }]);
    expect(propsOf('statement_confirmed'), 'told once').toHaveLength(1);
  });

  test('FR32 — a wrong number of the sentence is left out of the act and named, and stays a mismatch', async ({ page }) => {
    const report = await checked('Left out');
    await open(page, report);
    await prove(page, MIXED);
    const right = await report.numbersOf(MIXED);
    await expect(act(page).getByTestId('number-to-confirm')).toHaveCount(right.length);
    await expect(act(page).getByTestId('left-out')).toContainText('1 number of the same place is left out: it does not agree with its cell.');
    await act(page).getByRole('button', { name: /^Confirm (this number|these \d+ numbers)$/ }).click();
    await expect.poll(() => confirmedIds(report)).toEqual(right.map(({ id }) => id).sort());
    const wrong = (await claimsIn(report.space, report.report.id, report.run.id, MIXED)).find(({ text }) => text === '88.1');
    expect(wrong).toMatchObject({ status: 'mismatch', decision: null });
  });

  test('FR32 — in a table of the report, one act verifies one row', async ({ page }) => {
    const report = await checked('One row');
    const rowOf = ({ cellId }: { cellId?: string | null }) => /^(.*#r\d+)c\d+$/s.exec(cellId ?? '')?.[1];
    type InTable = Confirmable & { cellId: string | null };
    const inTables = ((await report.claims()) as InTable[]).filter(({ sentenceAnchor, status }) => sentenceAnchor === null && status === 'verified').filter(rowOf); // the size in a column heading stands in no row
    const first = inTables.find((claim) => inTables.filter((other) => rowOf(other) === rowOf(claim)).length > 1)!;
    const row = inTables.filter((claim) => rowOf(claim) === rowOf(first));
    await open(page, report);
    await select(page, first.id);
    await expect(act(page)).toContainText('Does this table row say what the source says?');
    await act(page).getByRole('button', { name: `Confirm these ${row.length} numbers` }).click();
    await expect.poll(() => confirmedIds(report)).toEqual(row.map(({ id }) => id).sort());
  });

  test('AC18 — a sentence that turns a result round shows the cell and all that speaks against it before the button', async ({ page }) => {
    const report = await checked('Turned round', TURNED);
    const claims = await claimsIn(report.space, report.report.id, report.run.id, 'TEAEs were less frequent') as Confirmable[];
    expect(claims.find(({ text }) => text === '64.2'), 'the cell is shown, nothing is verified').toMatchObject({ status: 'verified', confirmed: false, source: { number: '14.3.1' } });
    await open(page, report);
    await prove(page, 'TEAEs were less frequent');
    await expect(act(page).getByTestId('named-doubts').first()).toContainText('less');
    const button = await act(page).getByRole('button', { name: /go to the next$/ }).boundingBox();
    for (const what of ['named-doubts', 'words-beside', 'number-to-confirm']) {
      for (const shown of await act(page).getByTestId(what).all()) {
        const box = (await shown.boundingBox())!;
        expect(box.y + box.height, `${what} is read before the button`).toBeLessThanOrEqual(button!.y);
      }
    }
  });

  test('FR33 — "next" leads through what is open or doubted first, and then through the rest', async ({ page }) => {
    const report = await checked('In order', TURNED);
    const isUrgent = ({ status, likelySource }: Confirmable) => ['mismatch', 'unmatched'].includes(status) || (status === 'verified' && Boolean(likelySource?.doubts?.length));
    const urgent = (await report.claims()).filter(isUrgent).map(({ id }) => id);
    expect(urgent.length).toBeGreaterThan(0);
    await open(page, report);
    await lookedUp(page, reader(page).locator('[data-claim-appearance="doubted"]'));
    const walked: string[] = [];
    for (const _ of urgent) {
      await page.keyboard.press('Alt+ArrowDown');
      await expect.poll(async () => pressed(page).getAttribute('data-claim-id')).not.toBe(walked.at(-1) ?? null);
      walked.push((await pressed(page).getAttribute('data-claim-id'))!);
    }
    expect([...walked].sort()).toEqual([...urgent].sort());
    await page.keyboard.press('Alt+ArrowDown');
    await expect(pressed(page), 'only then a number without a reason to doubt').toHaveAttribute('data-claim-appearance', 'found');
  });

  test('EC10 — the second of two people reads the name of the first, and nothing of theirs is stored', async ({ page, browser }) => {
    test.slow();
    const report = await checked('Two people');
    const password = inventedPassword();
    const nora = await newcomer(password);
    await open(page, report);
    await prove(page, SENTENCE);
    await expect(act(page)).toBeVisible();

    const other = await (await browser.newContext()).newPage();
    await open(other, report, nora, password);
    await prove(other, SENTENCE);
    await act(other).getByRole('button', { name: /^Confirm these \d+ numbers$/ }).click();
    await expect(other.getByTestId('coverage-verified')).not.toContainText(/^0 of/);
    const before = await claimsIn(report.space, report.report.id, report.run.id, SENTENCE);

    await act(page).getByRole('button', { name: /^Confirm these \d+ numbers$/ }).click();
    const said = page.getByRole('alert').filter({ hasText: 'Somebody else decided' });
    await expect(said).toContainText('nothing was stored');
    await expect(said).toContainText(`Confirmed by ${NEW_NAME.firstName} ${NEW_NAME.lastName}`);
    const after = await claimsIn(report.space, report.report.id, report.run.id, SENTENCE);
    expect(after.map(({ decision }) => decision)).toEqual(before.map(({ decision }) => decision));
    await other.context().close();
    await nora.api.dispose();
  });

  test('EC10 — a refusal that comes after the person went on is still told, with the numbers it is about', async ({ page }) => {
    const report = await checked('Late refusal');
    await open(page, report);
    await prove(page, SENTENCE);
    await expect(act(page)).toBeVisible();
    // Somebody confirms meanwhile, and this answer of the real server is kept back.
    await confirmNumbers(report.space, report.run.id, await report.numbersOf(SENTENCE));
    let letGo = () => {};
    const kept = new Promise<void>((resolve) => { letGo = resolve; });
    await page.route('**/confirmations', async (route) => { await kept; await route.continue(); });
    await act(page).getByRole('button', { name: /go to the next$/ }).click();
    const elsewhere = reader(page).getByRole('button', { name: /^63\.1, Mismatch/ });
    await (await lookedUp(page, elsewhere)).click();
    letGo();
    await expect(page.getByTestId('missed-refusal')).toContainText(/Your decision on .*97.* was not stored\./);
    await expect(elsewhere, 'the person stays where they are').toHaveAttribute('aria-pressed', 'true');
  });

  test('EC11 — a check by older rules says what "verified" meant then', async ({ page }) => {
    const report = await checked('Older check');
    // Only the version is another one: a stack has one version of the rules.
    await page.route(`**/verification-runs/${report.run.id}`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), verifierVersion: '3.2.3' } });
    });
    await open(page, report);
    await expect(page.getByTestId('older-check')).toContainText('That alone confirmed no number.');
    await expect(page.getByTestId('coverage-verified')).toContainText(/^0 of/);
  });

  test.describe('in French', () => {
    test.use({ locale: 'fr-FR' });
    test('NFR — the Proof Map, the act and its failure speak French', async ({ page }) => {
      const report = await checked('French page');
      await open(page, report);
      const verified = page.getByTestId('coverage-verified');
      await expect(verified, 'none is singular in French').toContainText(/^0 sur \d+ vérifié par une personne/);
      await reader(page).locator('[data-claim-appearance="found"]').first().click();
      await expect(act(page)).toContainText(/dit-elle ce que dit le tableau|dit-elle ce que dit la source/);
      await expect(act(page)).toContainText('Tableau 14.');

      await page.route('**/confirmations', (route) => route.abort());
      await act(page).getByRole('button', { name: /passer au suivant$/ }).click();
      await expect(page.getByRole('alert').first()).toContainText('on ne sait pas si la décision a été enregistrée');
      await page.unroute('**/confirmations');
      await prove(page, SENTENCE);
      await act(page).getByRole('button', { name: /passer au suivant$/ }).click();
      await expect(verified).toContainText(/^[2-9] sur \d+ vérifiés par une personne/);
    });
  });
});
