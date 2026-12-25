import { expect, test, type Page } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import type { AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { approveCarriersFor } from '../AXI-1762/seeded-rule-approval';
import { chooseRadio, choose, seedScope } from '../AXI-2308/harness/new-analysis';
import { compileTemplate } from '../AXI-2308/harness/opening-templates';
import { ingestAndAnchor, rowsOf, runTemplateQuestion, allNodesRan } from '../AXI-2913/harness/template-question';
import { NO_STACK, openAs, PASSWORD } from '../AXI-3009/harness/agents-local';

/**
 * AXI-3317 (epic AXI-2120 — FR104, AC103; @SI-045, @SI-066, @SI-017, @SI-021): the Cochran-Mantel-Haenszel test as a step of
 * B10 "Two categorical variables", through the guided wizard and the governed run. Nothing is stubbed.
 *
 * The table: response by arm in three sites, where a patient of the site North responds more often and is more often on the
 * active arm. The reference values are those of R 4.4.2, `mantelhaen.test(x, correct = FALSE)`, on these counts.
 */
const METHOD = 'stats.cochran_mantel_haenszel';
const COUNTS: Array<[site: string, activeYes: number, activeNo: number, placeboYes: number, placeboNo: number]> = [
  ['North', 28, 12, 14, 10], ['South', 6, 14, 5, 31], ['West', 12, 18, 8, 30],
];
const R = { statistic: 5.41929685779195, pValue: 0.0199153786828351, oddsRatio: 2.16774758983348, ciLow: 1.12734113404969, ciHigh: 4.1683297728598 };
const ACTIVE_ONLY = 3;
const WITHOUT_SITE = 2;
const WITHOUT_DOSE = 4;
const QUESTION = 'Does the response differ between the arms, inside each site?';
const DECLARED = { groupingColumn: 'arm', referenceGroup: ['placebo'], categoricalOutcome: 'response', outcomePositiveLevel: ['yes'] };

/** One line for each patient. The site East has the active arm only, so it compares nothing; two patients have no site and four, who have one, no dose level. */
function patients(): string {
  const people = COUNTS.flatMap(([site, ...counts]) => counts.flatMap((n, at) => Array<string>(n).fill(`${at < 2 ? 'active' : 'placebo'},${at % 2 ? 'no' : 'yes'},${site}`)));
  people.push(...Array<string>(ACTIVE_ONLY).fill('active,yes,East'), ...Array<string>(WITHOUT_SITE).fill('placebo,no,'));
  const lines = people.map((person, at) => `P${String(at + 1).padStart(3, '0')},${person},${30 + ((at * 7) % 41)},${at % 3 ? 'late' : 'early'},${at < WITHOUT_DOSE ? '' : ['one', 'two', 'three'][at % 3]}`);
  return ['patient_id,arm,response,site,age,enrolment,dose_level', ...lines].join('\n');
}

test.describe('Two groups compared inside strata (AXI-3317)', { tag: ['@SI-045', '@SI-066', '@SI-017', '@SI-021'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let api: Api;
  let t: Tenant;
  let datasetId: string;
  let dataset: AnchoredDataset;

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    if (!PASSWORD) return;
    api = await adminApi();
    t = await ensureTenant(api);
    ({ datasetId, dataset } = await ingestAndAnchor(api, t, 'AXI-3317-response-by-site.csv', patients()));
    await approveCarriersFor(['stats.fisher_exact', 'stats.chi_square', 'describe.proportion_with_ci', 'stats.proportion_contrast', METHOD]);
  });
  test.afterAll(async () => { await api?.ctx.dispose(); });

  const run = (parameters: Record<string, unknown>) => runTemplateQuestion(api, t, { question: QUESTION, templateId: 'B10', datasetId, dataset, parameters });

  function expectR(row: Record<string, unknown>): void {
    for (const [field, value] of Object.entries(R)) expect(Math.abs(Number(row[field]) / value - 1), `${field}: ${row[field]} and ${value}`).toBeLessThan(1e-9);
  }

  test('AC103 FR101 FR102 FR103 — a run of the template with a site gives the values of R, and says what it left out', async () => {
    const result = await run({ ...DECLARED, strataColumns: ['site'] });
    expect(allNodesRan(result), JSON.stringify({ steps: result.nodeStatuses, reading: result.readingStatuses })).toBe(true);
    const [row, ...others] = rowsOf(result, METHOD);
    expect(others).toEqual([]);
    expectR(row);
    expect(row).toMatchObject({ group1Level: 'placebo', group2Level: 'active', degreesOfFreedom: 1, nStrata: 3, nStrataExcluded: 1, n1: 98, n2: 90, nPositive1: 27, nPositive2: 46 });
    expect(result.results.find(({ operationId }) => operationId === METHOD)!.summary).toMatchObject({ nExcluded: WITHOUT_SITE, nInExcludedStrata: ACTIVE_ONLY });
  });

  test('AC102 FR103 — a patient without a dose level is counted, also when the run keeps two of the three levels', async () => {
    const result = await run({ ...DECLARED, groupingColumn: 'dose_level', groups: ['one', 'two'], referenceGroup: ['one'], strataColumns: ['site'] });
    expect(allNodesRan(result), JSON.stringify({ steps: result.nodeStatuses, reading: result.readingStatuses })).toBe(true);
    // The four without a dose level, and the one of the two without a site who has one of the kept levels.
    const { summary } = result.results.find(({ operationId }) => operationId === METHOD)!;
    expect(summary).toMatchObject({ nExcluded: WITHOUT_DOSE + 1, nOtherGroup: 0 });
  });

  test('FR104 — without strata there is no stratified test', async () => {
    const result = await run(DECLARED);
    expect(result.operationsRun).toContain('stats.fisher_exact');
    expect(result.operationsRun).not.toContain(METHOD);
  });

  const threeGroups = { groupingColumn: 'dose_level', referenceGroup: ['one'], categoricalOutcome: 'response', outcomePositiveLevel: ['yes'], strataColumns: ['site'] };
  for (const [what, parameters, reason] of [
    ['three groups', threeGroups, /exactly two groups and 3 are declared/],
    ['the compared column as a stratum', { ...DECLARED, strataColumns: ['arm'] }, /strata column\(s\) arm are already/],
    ['a measurement as a stratum', { ...DECLARED, strataColumns: ['age'] }, /'age' is not a grouping column/],
  ] as const)
    test(`FR104 — ${what} is refused with its reason, before anything runs`, async () => {
      const { body } = await compileTemplate(api, t, dataset, 'B10', { datasetId, ...parameters });
      expect(body.ok, JSON.stringify(body)).toBe(false);
      expect(JSON.stringify(body)).toMatch(reason);
      expect(body).not.toHaveProperty('plan');
    });

  /** What this person answers to each question of the wizard; a question that is not listed is a fault. */
  const ANSWERS: Record<string, RegExp> = {
    groupingColumn: /\barm\b/, referenceGroup: /\bplacebo\b/, categoricalOutcome: /\bresponse\b/, outcomePositiveLevel: /\byes\b/,
    modelCovariates: /\bNone\b/, strataColumns: /\bsite\b/, proportionScope: /per group/i,
  };

  async function answerUntilReady(page: Page): Promise<string[]> {
    const asked: string[] = [];
    const step = page.locator('[data-testid^="na-step-decide-"], [data-testid="na-step-read"], [data-testid="na-step-ready"]');
    for (;;) {
      await expect(step).toBeVisible({ timeout: 30_000 });
      const now = (await step.getAttribute('data-testid'))!.replace(/^na-step-(decide-)?/, '');
      if (now === 'ready') return asked;
      if (now === 'read') await choose(page, 'na-read-confirm');
      else {
        expect(Object.keys(ANSWERS), `the wizard asks “${now}”`).toContain(now);
        expect(asked, 'each question is asked once').not.toContain(now);
        asked.push(now);
        if (now === 'strataColumns') await expectStrataQuestion(page);
        await chooseRadio(page, ANSWERS[now]);
      }
      await expect(page.getByTestId(now === 'read' ? 'na-step-read' : `na-step-decide-${now}`)).toHaveCount(0);
    }
  }

  async function expectStrataQuestion(page: Page): Promise<void> {
    const question = page.getByTestId('na-step-decide-strataColumns');
    await expect(question).toContainText('Do you want to compare the groups inside strata, such as the study site?');
    await expect(question).toContainText('Cochran-Mantel-Haenszel');
    const offered = (await question.getByRole('radio').allInnerTexts()).join('\n');
    for (const column of ['None', 'site', 'enrolment', 'dose_level']) expect(offered).toMatch(new RegExp(`\\b${column}\\b`));
    // Not the two compared columns, and not a measurement.
    for (const column of ['arm', 'response', 'age', 'patient_id']) expect(offered).not.toMatch(new RegExp(`\\b${column}\\b`));
  }

  test('AC103 FR104 — a person chooses the site as stratum in the wizard, runs it, and the result page shows the stratified result', async ({ page }) => {
    await seedScope(page, t);
    await openAs(page, 'platform', `/new-analysis?datasetId=${datasetId}`);
    const input = page.getByLabel('What do you want to find out?');
    await expect(input).toBeVisible({ timeout: 30_000 });
    await input.fill(QUESTION);
    await input.press('Enter');
    await expect(page.getByTestId('na-step-intent')).toBeVisible({ timeout: 60_000 });
    await choose(page, 'na-choice-compare_groups');
    await expect(page.getByTestId('na-step-template')).toBeVisible();
    await choose(page, 'na-choice-B10');
    const asked = await answerUntilReady(page);
    expect(asked).toContain('strataColumns');
    await expect(page.getByTestId('na-step-ready')).toContainText('Strata');

    const launched = page.waitForResponse((r) => r.url().includes('/guided-analysis/wizard-runs') && r.request().method() === 'POST');
    await choose(page, 'na-run');
    const answer = await (await launched).json();
    expect(answer.ok, JSON.stringify(answer)).toBe(true);
    await expect(page).toHaveURL(new RegExp(`/runs/${answer.runId}$`), { timeout: 30_000 });
    const tab = page.getByTestId('rp-tab').filter({ hasText: /Mantel-Haenszel/ });
    await expect(tab).toBeVisible({ timeout: 180_000 });
    await tab.click();
    const numbers = page.getByTestId('rp-numbers');
    for (const shown of ['oddsRatio', '2.16', '5.41', '0.0199']) await expect(numbers).toContainText(shown);
    await expect(page.getByTestId('rp-numbers-in-words')).toContainText(`Of the rows in scope, left out: ${WITHOUT_SITE} with a missing value, 0 of other groups, ${ACTIVE_ONLY} in strata with one group or one outcome only.`);
  });
});
