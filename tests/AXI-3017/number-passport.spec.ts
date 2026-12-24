import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { wordFileOf } from '../AXI-3013/harness/docx';
import { eventsOf } from '../AXI-3013/harness/events';
import { API, claimsIn, colleague, downloadOf, isPdf, read, ReportSpace, signatory, type Claim, type Named, type Run, type Table } from '../AXI-3013/harness/reports';
import { unzip, zipOf } from '../AXI-3013/harness/zip';
import { Analysis, launchPlan, privateStudy, readAsResult } from './harness/axiome-run';

/** Epic AXI-3017 (Number Passport). The whole set-up is real: a run in Axiome, its table, a report that quotes it. */
type Status = 'verified' | 'declared' | 'missing';
interface Entry { status: Status; reason: string | null; recordId: string | null; contentHash: string | null; facts: Record<string, string>; link: { url?: string } | null }
interface Step { key: string; status: Status; redacted: boolean; entries: Entry[] }
interface Passport { steps: Step[]; provenEndToEnd: boolean; frozen: unknown }
interface Overview { coverage: { inScope: number; provenToTable: number; provenEndToEnd: number; declared: number }; steps: Record<string, Record<Status, number>>; frozen: unknown }
interface Plan extends Named { items: Array<{ itemKey: string; text: string; state: string; targets: Array<{ kind: string; origin: string; deviationReason: string | null }> }> }
interface Checked { space: ReportSpace; document: Named; delivery: Named; table: Table; run: Run }

const STEPS = ['cell', 'run', 'snapshot', 'plan_item', 'method_validation'];
const RIGHT = 'The mean difference in age between the arms was 0.03.';
const P_VALUE = 'The p-value for age was 0.853.';
const WRONG = 'The mean difference in age between the arms at the end was 0.05.';
const report = () => wordFileOf(RIGHT, P_VALUE, WRONG);
const statuses = ({ steps }: Passport) => Object.fromEntries(steps.map(({ key, status }) => [key, status]));
const stepOf = ({ steps }: Passport, key: string) => steps.find((step) => step.key === key)!;

test.describe('The passport of a number', { tag: ['@SI-088', '@SI-091', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ mode: 'serial', timeout: 240_000 });
  let person: Person;
  let analysis: Analysis;
  let ruleRunId: string;
  let table: Buffer;
  let main: Checked;

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    if (!PASSWORD) return;
    person = await signatory();
    analysis = await Analysis.start('Age by arm');
    ruleRunId = await analysis.run();
    table = await analysis.tableOf(ruleRunId);
    main = await checked('Passport', table);
  });
  test.afterAll(async () => {
    await analysis?.close();
    await person?.api.dispose();
  });

  async function checked(title: string, tables: Buffer): Promise<Checked> {
    const space = await ReportSpace.open(person, title);
    const document = await space.addReport(report());
    const delivery = await space.addTables(tables);
    const read_ = await readAsResult(space, delivery.id);
    return { space, document, delivery, table: read_, run: await space.verify(document.id, delivery.id) };
  }

  const claimOf = async ({ space, document, run }: Checked, sentence: string): Promise<Claim> => (await claimsIn(space, document.id, run.id, sentence))[0];
  const passportOf = async (at: Checked, sentence = RIGHT, space = at.space) => space.get<Passport>(`/verification-runs/${at.run.id}/claims/${(await claimOf(at, sentence)).id}/passport`);
  const overviewOf = ({ space, run }: Checked) => space.get<Overview>(`/verification-runs/${run.id}/passport`);
  const refresh = ({ space, run }: Checked) => space.post(`/verification-runs/${run.id}/passport/refresh`);
  const openNumber = async (page: Page, at: Checked, number: RegExp) => {
    await at.space.open(page, 'scientist', `/proof-map/${at.run.id}`);
    await page.getByTestId('proof-document').getByRole('button', { name: number }).first().click();
  };

  test('AXI-3118 AXI-3119 AXI-3122 — a number of an Axiome table leads to its cell, run, data and validation record', async () => {
    const passport = await passportOf(main);
    expect(passport.steps.map(({ key }) => key)).toEqual(STEPS);
    expect(statuses(passport)).toEqual({ cell: 'verified', run: 'verified', snapshot: 'verified', plan_item: 'missing', method_validation: 'verified' });
    expect(stepOf(passport, 'run').entries[0]).toMatchObject({ recordId: ruleRunId, facts: { operationId: 'stats.mann_whitney_u' }, contentHash: expect.any(String) });
    expect(stepOf(passport, 'snapshot').entries[0]).toMatchObject({ recordId: expect.any(String), contentHash: expect.stringMatching(/[0-9a-f]{64}/) });
    expect(stepOf(passport, 'plan_item').entries[0].reason, 'EC8').toBe('no_plan_imported');
    const statement = stepOf(passport, 'method_validation').entries[0].link!.url!;
    expect(statement).toContain('#stats-mann_whitney_u');
    const page = await person.api.get(statement);
    expect(await page.text(), 'the published statement holds that section').toContain('id="stats-mann_whitney_u"');
  });

  test('AXI-3118 — a wrong number shows its cell and nothing beyond it, and the figures are the same twice', async () => {
    expect(await claimOf(main, WRONG)).toMatchObject({ status: 'mismatch' });
    expect(Object.values(statuses(await passportOf(main, WRONG)))).toEqual(STEPS.map(() => 'missing'));
    const before = await overviewOf(main);
    await refresh(main);
    const after = await overviewOf(main);
    expect([after.coverage, after.steps]).toEqual([before.coverage, before.steps]);
    expect(after.coverage).toEqual({ inScope: 3, provenToTable: 2, provenEndToEnd: 0, declared: 0 });
  });

  test('AXI-3119 — a table changed after its export loses its run and its data', async () => {
    const files = unzip(table);
    const name = Object.keys(files).find((each) => each.endsWith('.rtf'))!;
    const text = files[name].toString('latin1');
    expect(text).toContain('297.5');
    const changed = await checked('Changed table', zipOf({ ...files, [name]: Buffer.from(text.replace('297.5', '298.5'), 'latin1') }));
    const passport = await passportOf(changed);
    expect(statuses(passport)).toMatchObject({ cell: 'verified', run: 'missing', snapshot: 'missing' });
    expect(stepOf(passport, 'run').entries[0].reason).toBe('lineage_hash_mismatch');
  });

  test('AXI-3120 — the plan of the study is used, an item is mapped with its departure, and the number is proven end to end', async ({ page }) => {
    const { space } = main;
    const [launched] = await launchPlan(person, 'Main analysis plan');
    const sent = await eventsOf(page);
    await space.open(page, 'scientist', '?tab=plan');
    const plans = page.getByTestId('plan-import');
    await plans.getByLabel('Finalised version').selectOption({ index: 1 }).catch(() => undefined);
    await plans.getByRole('button', { name: 'Use this plan' }).click();
    await expect(page.getByTestId('plan-items')).toBeVisible();
    const imported = await space.get<Plan>('/plan');
    const item = imported.items.find(({ itemKey }) => itemKey === launched)!;
    expect(item.targets.map(({ origin }) => origin), 'an analysis launched from the plan is mapped already').toEqual(['launch']);

    await page.getByTestId(`plan-item-${item.itemKey}`).getByRole('button', { name: /^(Map|Change)/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Find an analysis or a run').fill(analysis.name);
    await dialog.getByRole('checkbox', { name: new RegExp(`^${analysis.name}`) }).check();
    await dialog.getByRole('checkbox', { name: /departs from the plan/ }).check();
    await dialog.getByLabel('What is different').fill('Mann-Whitney instead of a t-test');
    await dialog.getByRole('button', { name: /Save/ }).click();
    await expect(page.getByTestId(`plan-item-${item.itemKey}`)).toContainText('Mann-Whitney instead of a t-test');

    await refresh(main);
    const passport = await passportOf(main);
    expect(Object.values(statuses(passport))).toEqual(STEPS.map(() => 'verified'));
    expect(passport.provenEndToEnd).toBe(true);
    expect((await overviewOf(main)).coverage).toEqual({ inScope: 3, provenToTable: 2, provenEndToEnd: 2, declared: 0 });
    for (const name of ['analysis_plan_imported', 'plan_item_mapped']) await expect.poll(() => sent(name), name).toHaveLength(1);
    expect(JSON.stringify([sent('analysis_plan_imported'), sent('plan_item_mapped')])).not.toMatch(/Mann|Age by arm|t-test/);
  });

  test('AXI-3126 AXI-3124 — the card shows five verified steps within a second, and the header the three figures', async ({ page }) => {
    const sent = await eventsOf(page);
    await openNumber(page, main, /^0\.03/);
    const start = Date.now();
    await page.getByRole('group', { name: 'What to show about this number' }).getByRole('button', { name: 'Number Passport' }).click();
    await expect(page.getByTestId('passport-card')).toBeVisible();
    expect(Date.now() - start).toBeLessThan(1000);
    for (const step of STEPS) await expect(page.getByTestId(`passport-step-${step}`)).toHaveAttribute('data-status', 'verified');
    await expect(page.getByTestId('passport-step-plan_item')).toContainText('Mann-Whitney instead of a t-test');
    await expect(page.getByTestId('coverage-provenToTable')).toContainText('2');
    await expect(page.getByTestId('coverage-provenEndToEnd')).toContainText('2');
    await expect(page.getByTestId('coverage-declared')).toContainText('0');
    await page.getByRole('button', { name: 'By step' }).click();
    await expect(page.getByTestId('coverage-by-step').getByRole('row')).toHaveCount(STEPS.length + 1);
    await expect.poll(() => sent('number_passport_opened')).toHaveLength(1);
  });

  test('AXI-3130 — the passports of chosen numbers become a PDF, and a certificate carries the three figures', async ({ page }) => {
    const sent = await eventsOf(page);
    await main.space.open(page, 'scientist', `/proof-map/${main.run.id}`);
    await page.getByRole('button', { name: /Export/ }).first().click();
    const choices = page.getByTestId('passport-export');
    await choices.getByRole('button', { name: 'Choose all' }).click();
    const { data } = await downloadOf(page, () => choices.getByRole('button', { name: /Download the PDF/ }).click());
    expect(isPdf(data)).toBe(true);
    await expect.poll(() => sent('number_passport_exported')).toHaveLength(1);

    const wrong = await claimOf(main, WRONG);
    const { id } = await main.space.post<Named>('/certificates', { runId: main.run.id, openClaimIds: [wrong.id] });
    expect(JSON.stringify(await main.space.get(`/certificates/${id}`))).toMatch(/"provenEndToEnd":2/);
    expect((await overviewOf(main)).frozen, 'the version is frozen by its certificate').not.toBeNull();
  });

  test('AXI-3118 — a frozen version keeps its chain when the plan changes afterwards', async () => {
    const plan = await main.space.get<Plan>('/plan');
    const mapped = plan.items.find(({ targets }) => targets.some(({ deviationReason }) => deviationReason))!;
    await main.space.put(`/plans/${plan.id}/items/${mapped.itemKey}/mapping`, { targets: [] });
    await person.api.post(main.space.path(`/verification-runs/${main.run.id}/passport/refresh`));
    expect((await overviewOf(main)).coverage.provenEndToEnd).toBe(2);
  });

  test('AXI-3121 — a run outside Axiome is declared, and is never shown as verified', async ({ page }) => {
    const files = Object.fromEntries(Object.entries(unzip(table)).filter(([name]) => name.endsWith('.rtf')));
    const outside = await checked('External run', zipOf(files));
    expect(statuses(await passportOf(outside))).toMatchObject({ cell: 'verified', run: 'missing' });
    const sent = await eventsOf(page);
    await outside.space.open(page, 'scientist', '?tab=external-runs');
    await page.getByRole('button', { name: 'Register a run' }).click();
    const dialog = page.getByRole('dialog', { name: 'Register an external run' });
    await dialog.getByLabel('Program', { exact: true }).fill('t_age.sas');
    await dialog.getByLabel('Program version').fill('1.2');
    await dialog.getByLabel('Date of the run').fill('2026-11-30');
    await dialog.getByLabel('Environment').fill('SAS 9.4 on the study server');
    await dialog.getByRole('button', { name: 'Register the run' }).click();
    const tables = page.getByRole('dialog', { name: 'Tables this run made' });
    await tables.getByRole('button', { name: 'Choose all' }).click();
    await tables.getByRole('button', { name: 'Save the tables' }).click();
    await expect(tables).toHaveCount(0);
    await expect.poll(() => sent('external_run_declared')).toHaveLength(1);
    expect(JSON.stringify(sent('external_run_declared'))).not.toMatch(/t_age|SAS/);

    await refresh(outside);
    const passport = await passportOf(outside);
    expect(statuses(passport)).toMatchObject({ cell: 'verified', run: 'declared' });
    expect((await overviewOf(outside)).steps.run).toMatchObject({ verified: 0, declared: 2 });
    await page.goto(page.url().replace(/\?.*$/, `/proof-map/${outside.run.id}`));
    await page.getByTestId('proof-document').getByRole('button', { name: /^0\.03/ }).first().click();
    await page.getByRole('group', { name: 'What to show about this number' }).getByRole('button', { name: 'Number Passport' }).click();
    const run = page.getByTestId('passport-step-run');
    await expect(run).toHaveAttribute('data-status', 'declared');
    await expect(run).toContainText(/no evidence attached/i);
    await expect(run).not.toContainText(/verified/i);
  });

  test('AXI-3124 — a reader who may not open the study of a run sees that the step is verified and nothing of the run', async () => {
    const hidden = await Analysis.start('Hidden age by arm', await privateStudy());
    const hiddenRun = await hidden.run();
    const at = await checked('Hidden run', await hidden.tableOf(hiddenRun));
    await hidden.close();
    const other = await colleague();
    const step = stepOf(await passportOf(at, RIGHT, at.space.as(other)), 'run');
    await other.api.dispose();
    expect(step).toMatchObject({ status: 'verified', redacted: true });
    expect(JSON.stringify(step)).not.toContain(hiddenRun);
    const outsider = await Person.outsider();
    expect((await outsider.api.get(at.space.path(`/verification-runs/${at.run.id}/passport`))).status()).toBe(404);
    await outsider.api.dispose();
  });

  test('AXI-3128 — a newer result of the same analysis puts a banner on the draft, an identical one does not', async ({ page }) => {
    const at = await checked('Superseded', table);
    await analysis.run();
    const binding = () => at.space.get<{ isStale: boolean; staleClaims: number }>(`/verification-runs/${at.run.id}/result-binding`);
    expect(await binding(), 'the same result, calculated again').toMatchObject({ isStale: false });
    await analysis.run(45);
    expect(await binding()).toMatchObject({ isStale: true, staleClaims: 2 });
    // The wrong number rests on nothing beyond its cell, so only the two proven ones are out of date.
    const sent = await eventsOf(page);
    await at.space.open(page, 'scientist', `/proof-map/${at.run.id}`);
    await page.getByTestId('stale-banner').getByRole('button', { name: 'Show the numbers' }).click();
    await expect(page.getByTestId(/^stale-claim-/)).toHaveCount(2);
    await expect.poll(() => sent('stale_claims_opened')).toHaveLength(1);
  });
});
