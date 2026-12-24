import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { eventsOf } from '../AXI-3013/harness/events';
import { downloadOf, isPdf, type Named } from '../AXI-3013/harness/reports';
import { certify, claimOf, overviewOf, refresh, statuses, stepOf } from './harness/passport';
import { Analysis, launchPlan } from './harness/axiome-run';
import { wordsOf } from './harness/pdf';
import { FROZEN_FILE, numberIn, RIGHT, STEPS, TEST_RECORD, WRONG, Passports, type Checked } from './harness/number';

interface Plan extends Named { items: Array<{ itemKey: string; text: string; state: string; targets: Array<{ kind: string; origin: string; deviationReason: string | null }> }> }

/**
 * Epic AXI-3017 (Number Passport), with the validation record of the running version of bio-compute: a test record (SCENARIOS.md).
 * Without that record these tests fail, and must: "verified" is never replaced by "missing". One chain, in this order.
 */
test.describe('The passport of a number with its validation record', { tag: ['@SI-088', '@SI-091', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ mode: 'serial', timeout: 240_000 });
  let passports: Passports;
  let person: Person;
  let analysis: Analysis;
  let ruleRunId: string;
  let main: Checked;

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    if (!PASSWORD) return;
    passports = await Passports.start('Age by arm');
    ({ person, analysis, ruleRunId } = passports);
    main = await passports.checked('Passport');
  });
  test.afterAll(() => passports?.close());

  const openNumber = async (page: Page, at: Checked, number: RegExp) => {
    await at.space.open(page, 'scientist', `/proof-map/${at.run.id}`);
    await page.getByTestId('proof-document').getByRole('button', { name: number }).first().click();
  };

  test('AC1 FR1 FR2 FR8 AXI-3118 AXI-3119 AXI-3122 — a number of an Axiome table leads to its cell, run, data and validation record (test record)', async () => {
    const passport = await numberIn(main);
    expect(passport.steps.map(({ key }) => key)).toEqual(STEPS);
    expect(statuses(passport)).toEqual({ cell: 'verified', run: 'verified', snapshot: 'verified', plan_item: 'missing', method_validation: 'verified' });
    expect(stepOf(passport, 'run').entries[0]).toMatchObject({ recordId: ruleRunId, facts: { operationId: 'stats.mann_whitney_u' }, contentHash: expect.any(String) });
    expect(stepOf(passport, 'snapshot').entries[0]).toMatchObject({ recordId: expect.any(String), contentHash: expect.stringMatching(/[0-9a-f]{64}/) });
    expect(stepOf(passport, 'plan_item').entries[0].reason, 'EC8').toBe('no_plan_imported');
    expect(stepOf(passport, 'method_validation').recordKind, 'AC17 FR29: a test record always says so').toBe('test');
    const statement = stepOf(passport, 'method_validation').entries[0].link!.url!;
    expect(statement).toContain('#stats-mann_whitney_u');
    const page = await person.api.get(statement);
    expect(await page.text(), 'the test record holds that section').toContain('id="stats-mann_whitney_u"');
  });

  test('FR3 FR4 EC2 AXI-3120 — the plan of the study is used, an item is mapped with its departure, and the number is proven end to end (test record)', async ({ page }) => {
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
    const passport = await numberIn(main);
    expect(Object.values(statuses(passport))).toEqual(STEPS.map(() => 'verified'));
    expect(passport.provenEndToEnd).toBe(true);
    expect((await overviewOf(main)).coverage).toEqual({ inScope: 3, provenToTable: 2, provenEndToEnd: 2, declared: 0, backedByEvidence: 0 });
    expect((await overviewOf(main)).methodRecords, 'AC17 FR29').toEqual({ test: 2, notStated: 0 });
    for (const name of ['analysis_plan_imported', 'plan_item_mapped']) await expect.poll(() => sent(name), name).toHaveLength(1);
    expect(JSON.stringify([sent('analysis_plan_imported'), sent('plan_item_mapped')])).not.toMatch(/Mann|Age by arm|t-test/);
  });

  test('AC1 AC3 NFR1 AXI-3126 AXI-3124 — the card shows five verified steps within a second, and the header the three figures (test record)', async ({ page }) => {
    const sent = await eventsOf(page);
    await openNumber(page, main, /^0\.03/);
    const start = Date.now();
    await page.getByRole('group', { name: 'What to show about this number' }).getByRole('button', { name: 'Number Passport' }).click();
    await expect(page.getByTestId('passport-card')).toBeVisible();
    expect(Date.now() - start).toBeLessThan(1000);
    for (const step of STEPS) await expect(page.getByTestId(`passport-step-${step}`)).toHaveAttribute('data-status', 'verified');
    await expect(page.getByTestId('passport-step-plan_item')).toContainText('Mann-Whitney instead of a t-test');
    await expect(page.getByTestId('passport-step-method_validation')).toContainText(TEST_RECORD);
    await expect(page.getByTestId('passport-summary')).toContainText(TEST_RECORD);
    await expect(page.getByTestId('coverage-method-records')).toHaveText(`Validation of the method, 2 of 3 numbers in scope: ${TEST_RECORD}.`);
    await expect(page.getByTestId('coverage-provenToTable').getByText('2', { exact: true })).toBeVisible();
    await expect(page.getByTestId('coverage-provenEndToEnd').getByText('2', { exact: true })).toBeVisible();
    await expect(page.getByTestId('coverage-declared').getByText('0', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'By step' }).click();
    await expect(page.getByTestId('coverage-by-step').getByRole('row')).toHaveCount(STEPS.length + 1);
    await expect.poll(() => sent('number_passport_opened')).toHaveLength(1);
  });

  test('AC5 FR13 FR14 AXI-3130 — the passports of chosen numbers become a PDF, and a certificate carries the three figures (test record)', async ({ page }, info) => {
    const sent = await eventsOf(page);
    await main.space.open(page, 'scientist', `/proof-map/${main.run.id}`);
    await page.getByRole('button', { name: /Export/ }).first().click();
    const choices = page.getByTestId('passport-export');
    await choices.getByRole('button', { name: 'Choose all' }).click();
    const { data } = await downloadOf(page, () => choices.getByRole('button', { name: /Download the PDF/ }).click());
    expect(isPdf(data)).toBe(true);
    writeFileSync(info.outputPath('passports.pdf'), data);
    const words = wordsOf(info.outputPath('passports.pdf'));
    for (const step of ['Table cell', 'Analysis run', 'Data snapshot', 'Plan item', 'Method validation']) expect(words).toContain(`${step} Verified`);
    expect(words.match(/Step SHA-256: [0-9a-f]{64}/g)?.length, 'a hash for each step of each number').toBe(STEPS.length * 3);
    expect(words, 'AC17 FR29').toContain(TEST_RECORD);
    await expect.poll(() => sent('number_passport_exported')).toHaveLength(1);

    const wrong = await claimOf(main, WRONG);
    const { id } = await certify(main, [wrong.id]);
    expect(JSON.stringify(await main.space.get(`/certificates/${id}`))).toMatch(/"provenEndToEnd":2/);
    const file = await person.api.get(main.space.path(`/certificates/${id}/file?format=pdf`));
    writeFileSync(info.outputPath('certificate.pdf'), await file.body());
    expect(wordsOf(info.outputPath('certificate.pdf')), 'AC17 FR29').toContain(TEST_RECORD);
    await main.space.open(page, 'scientist', `/certificates/${id}`);
    await expect(page.getByTestId('certificate-page')).toContainText(`2 of 3 numbers in scope: ${TEST_RECORD}.`);
    expect((await overviewOf(main)).frozen, 'the version is frozen by its certificate').not.toBeNull();
  });

  test('NFR2 EC7 AXI-3118 — a frozen version keeps its chain when the plan changes afterwards (test record)', async () => {
    const plan = await main.space.get<Plan>('/plan');
    const mapped = plan.items.find(({ targets }) => targets.some(({ deviationReason }) => deviationReason))!;
    await main.space.put(`/plans/${plan.id}/items/${mapped.itemKey}/mapping`, { targets: [] });
    await person.api.post(main.space.path(`/verification-runs/${main.run.id}/passport/refresh`));
    expect((await overviewOf(main)).coverage.provenEndToEnd).toBe(2);
    if (!FROZEN_FILE) return;
    const path = main.space.path(`/verification-runs/${main.run.id}/claims/${(await claimOf(main, RIGHT)).id}/passport`);
    writeFileSync(FROZEN_FILE, JSON.stringify({ path, passport: await numberIn(main) }));
  });
});
