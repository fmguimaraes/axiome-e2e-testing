import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { adminApi, asList, sleep, type Api } from '../AXI-1400/harness/api';
import { assignProfileAndVerify, ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import type { AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { approveCarriersFor } from '../AXI-1762/seeded-rule-approval';
import { choose, chooseRadio, seedScope } from '../AXI-2308/harness/new-analysis';
import { compileTemplate, drainGoverned, matchTemplates, submitGoverned } from '../AXI-2308/harness/opening-templates';
import { allNodesRan, ingestAndAnchor, rowsOf, runTemplateQuestion } from '../AXI-2913/harness/template-question';
import { NO_STACK, openAs, PASSWORD } from '../AXI-3009/harness/agents-local';

/**
 * AXI-3319 and AXI-3318 (epic AXI-2120 — FR105-FR109, AC104-AC106; @SI-045, @SI-066, @SI-017, @SI-021): the mixed model for
 * repeated measures as B17 "Repeated measures by visit", through the governed run and the guided wizard. Nothing is stubbed.
 *
 * The data: three arms, three visits, patients who leave the study early, with a baseline value, an age and a region. They
 * are the rows of the parity case that `source` in the reference file names, and the expected values there come from R.
 */
const METHOD = 'stats.mmrm';
const QUESTION = 'At which visit does the score differ between the arms?';
const fixture = (name: string): string => readFileSync(join(process.cwd(), 'tests', 'AXI-2120', 'fixtures', name), 'utf8');
const VISITS = fixture('axi3319-visits.csv').trim();
const reference = JSON.parse(fixture('axi3319-visits.r.json')) as {
  rows: Array<{ visit: string; group: string } & Record<'estimate' | 'standardError' | 'degreesOfFreedom' | 'pValue', number>>;
};
/** One patient whose only score is missing: no value of the reference changes. */
const NOT_MEASURED = 'P999,placebo,Week 4,,50,60,North';
/** The largest relative difference from R that is accepted. */
const TOLERANCE = 1e-5;
const DECLARED = {
  outcome: 'score', visitColumn: 'visit', groupingColumn: 'arm', groups: ['placebo', 'low', 'high'], referenceGroup: ['placebo'],
  baselineColumn: ['baseline'], modelCovariates: ['age'], strataColumns: ['region'],
};

interface Table { datasetId: string; dataset: AnchoredDataset }

test.describe('Repeated measures by visit (AXI-3318, AXI-3319)', { tag: ['@SI-045', '@SI-066', '@SI-017', '@SI-021'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });
  let api: Api;
  let t: Tenant;
  let visits: Table;
  let twice: Table;
  let neverSeen: Table;
  let noSubject: Table;

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    if (!PASSWORD) return;
    api = await adminApi();
    t = await ensureTenant(api);
    const [header, ...rows] = VISITS.split('\n');
    const table = (name: string, lines: string[], names = header) => ingestAndAnchor(api, t, name, [names, ...lines].join('\n'));
    visits = await table('AXI-3319-visits.csv', [...rows, NOT_MEASURED]);
    twice = await table('AXI-3319-one-visit-twice.csv', [...rows, rows[0]]);
    neverSeen = await table('AXI-3319-high-arm-without-week-12.csv', rows.filter((row) => !/,high,Week 12,/.test(row)));
    noSubject = await table('AXI-3319-no-subject-column.csv', rows.map((row) => row.replace(/^[^,]*/, 'x')), header.replace('patient_id', 'remark'));
    // The run reads the subject from the project's mapping, never from the plan.
    await assignProfileAndVerify(api, t, ['patient_id']);
    for (const { datasetId } of [visits, twice, neverSeen]) await expectSubjectMapped(datasetId);
    await approveCarriersFor([METHOD]);
  });
  test.afterAll(async () => { await api?.ctx.dispose(); });

  async function expectSubjectMapped(datasetId: string): Promise<void> {
    const mapped = async () => {
      const { body } = await api.get(`/api/v1/projects/${t.projectId}/datasets/${datasetId}/field-mappings`, t.headers);
      return asList(body).some((m: any) => m.canonicalField === 'patient_id' && m.sourceField === 'patient_id' && m.status === 'matched');
    };
    for (let tries = 0; tries < 20; tries += 1) {
      if (await mapped()) return;
      await sleep(1_500);
    }
    throw new Error(`the subject column of ${datasetId} is not mapped`);
  }

  const run = ({ datasetId, dataset }: Table, parameters: Record<string, unknown> = DECLARED) =>
    runTemplateQuestion(api, t, { question: QUESTION, templateId: 'B17', datasetId, dataset, parameters });
  const at = (rows: Array<Record<string, unknown>>, visit: string, group: string) => rows.find((row) => row.visit === visit && row.group === group);

  test('AC104 AC106 FR105 FR106 — a run of the template gives the values of R for every visit and group, and names its method', async () => {
    const result = await run(visits);
    expect(allNodesRan(result), JSON.stringify({ steps: result.nodeStatuses, reading: result.readingStatuses })).toBe(true);
    const rows = rowsOf(result, METHOD);
    expect(rows).toHaveLength(reference.rows.length);
    for (const { visit, group, ...values } of reference.rows) {
      const row = at(rows, visit, group);
      expect(row, `${visit}, ${group}`).toMatchObject({ referenceGroup: 'placebo', reason: null });
      for (const [field, value] of Object.entries(values))
        expect(Math.abs(Number(row![field]) / value - 1), `${visit}, ${group}, ${field}: ${row![field]} and ${value}`).toBeLessThan(TOLERANCE);
    }
    const { summary } = result.results.find(({ operationId }) => operationId === METHOD)!;
    expect(summary).toMatchObject({
      degreesOfFreedomMethod: 'kenward_roger', covarianceStructure: 'unstructured', estimation: 'REML', converged: true, nExcluded: 1, nSubjectsExcluded: 1,
    });
  });

  test('FR106 — the declared Satterthwaite method is used and named; it changes the standard errors, not the differences', async () => {
    const result = await run(visits, { ...DECLARED, method: 'satterthwaite' });
    expect(allNodesRan(result), JSON.stringify({ steps: result.nodeStatuses, reading: result.readingStatuses })).toBe(true);
    const rows = rowsOf(result, METHOD);
    const { summary } = result.results.find(({ operationId }) => operationId === METHOD)!;
    expect(summary).toMatchObject({ degreesOfFreedomMethod: 'satterthwaite' });
    for (const { visit, group, estimate } of reference.rows)
      expect(Math.abs(Number(at(rows, visit, group)!.estimate) / estimate - 1)).toBeLessThan(TOLERANCE);
    // For one difference both methods give the same degrees of freedom; Kenward-Roger also corrects the standard error.
    const [{ visit, group, degreesOfFreedom, standardError }] = reference.rows;
    const row = at(rows, visit, group)!;
    expect(Math.abs(Number(row.degreesOfFreedom) / degreesOfFreedom - 1)).toBeLessThan(TOLERANCE);
    expect(standardError - Number(row.standardError)).toBeGreaterThan(5e-4);
  });

  test('AC105 EC104 — a patient with two rows at one visit stops the run, and the reason gives their number', async () => {
    const compiled = await compileTemplate(api, t, twice.dataset, 'B17', { datasetId: twice.datasetId, ...DECLARED });
    expect(compiled.body.ok, JSON.stringify(compiled.body)).toBe(true);
    const settled = await drainGoverned(api, t, await submitGoverned(api, t, compiled.body.plan, twice.datasetId));
    // Reading the table succeeds; the model itself stops, and its step gives the reason.
    const model = compiled.body.plan.nodes.find((node: any) => node.operation?.operationId === METHOD);
    const step = settled.nodes.find(({ nodeId }) => nodeId.endsWith(`__${model.id}`));
    expect(step, JSON.stringify(settled)).toMatchObject({
      status: 'FAILED', error: expect.stringContaining('1 subject and visit combination(s) have more than one row'),
    });
    const page = await api.get(`/api/v1/projects/${t.projectId}/runs/${settled.runId}/result-page`, t.headers);
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(page.body).toMatchObject({ state: 'failed', results: [] });
  });

  test('AC105 EC106 — an arm that is never seen at one visit gives no number, and every row says why', async () => {
    const result = await run(neverSeen);
    const rows = rowsOf(result, METHOD);
    expect(rows).toHaveLength(reference.rows.length);
    for (const row of rows) {
      expect(row).toMatchObject({ estimate: null, pValue: null });
      expect(String(row.reason)).toMatch(/group 'high' has no observed outcome at visit 'Week 12'/);
    }
  });

  for (const [what, parameters, reason] of [
    ['one column in two roles', { ...DECLARED, modelCovariates: ['baseline'] }, /baseline are given for two roles of the same model/],
    ['a second baseline', { ...DECLARED, baselineColumn: ['baseline', 'age'], modelCovariates: [] }, /one baseline column is read and 2 are given|baselineColumn/],
    ['a reference that is not compared', { ...DECLARED, groups: ['low', 'high'] }, /placebo/],
    ['no reference', { ...DECLARED, referenceGroup: undefined }, /referenceGroup/],
  ] as const)
    test(`FR109 — ${what} is refused with its reason, before anything runs`, async () => {
      const { body } = await compileTemplate(api, t, visits.dataset, 'B17', { datasetId: visits.datasetId, ...parameters });
      expect(body.ok, JSON.stringify(body)).toBe(false);
      expect(JSON.stringify(body)).toMatch(reason);
      expect(body).not.toHaveProperty('plan');
    });

  test('FR109 — a table without a subject is not offered the model, and a direct request is refused with the reason', async () => {
    const { body: matches } = await matchTemplates(api, t, noSubject.dataset);
    expect(asList(matches).find((m: any) => m.templateId === 'B17')).toMatchObject({ eligible: false, unmetGuards: ['B17.subject'] });
    const { body } = await compileTemplate(api, t, noSubject.dataset, 'B17', { datasetId: noSubject.datasetId, ...DECLARED });
    expect(body.ok, JSON.stringify(body)).toBe(false);
    expect(JSON.stringify(body)).toContain('the dataset maps no subject key (patient_id)');
    const { body: offered } = await matchTemplates(api, t, visits.dataset);
    expect(asList(offered).find((m: any) => m.templateId === 'B17')).toMatchObject({ eligible: true, candidates: { subjectKey: 'patient_id' } });
  });

  /** What this person answers to each question of the wizard; a question that is not listed is a fault. */
  const ANSWERS: Record<string, RegExp> = {
    outcome: /\bscore\b/, visitColumn: /\bvisit\b/, groupingColumn: /\barm\b/, referenceGroup: /\bplacebo\b/,
    baselineColumn: /\bbaseline\b/, modelCovariates: /\bage\b/, strataColumns: /\bregion\b/, method: /Kenward-Roger/,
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
        expect(asked, 'each question is asked once').not.toContain(now);
        asked.push(now);
        // The groups are boxes, all of them ticked: this person keeps the three arms.
        if (now === 'groups') await choose(page, 'na-decide-next');
        else {
          expect(Object.keys(ANSWERS), `the wizard asks “${now}”`).toContain(now);
          await chooseRadio(page, ANSWERS[now]);
        }
      }
      await expect(page.getByTestId(now === 'read' ? 'na-step-read' : `na-step-decide-${now}`)).toHaveCount(0);
    }
  }

  test('AC106 FR109 — a person declares the model in the wizard, runs it, and the result page shows the table of visits and the method', async ({ page }) => {
    await seedScope(page, t);
    await openAs(page, 'platform', `/new-analysis?datasetId=${visits.datasetId}`);
    const input = page.getByLabel('What do you want to find out?');
    await expect(input).toBeVisible({ timeout: 30_000 });
    await input.fill(QUESTION);
    await input.press('Enter');
    await expect(page.getByTestId('na-step-intent')).toBeVisible({ timeout: 60_000 });
    await choose(page, 'na-choice-compare_groups');
    await expect(page.getByTestId('na-step-template')).toBeVisible();
    await choose(page, 'na-choice-B17');
    const asked = await answerUntilReady(page);
    for (const slot of ['visitColumn', 'referenceGroup', 'baselineColumn']) expect(asked).toContain(slot);

    // The subject was never asked; the design names the column it is read from.
    await expect(page.getByTestId('na-step-ready')).toContainText("from the project's field mapping");

    const launched = page.waitForResponse((r) => r.url().includes('/guided-analysis/wizard-runs') && r.request().method() === 'POST');
    await choose(page, 'na-run');
    const answer = await (await launched).json();
    expect(answer.ok, JSON.stringify(answer)).toBe(true);
    await expect(page).toHaveURL(new RegExp(`/runs/${answer.runId}$`), { timeout: 30_000 });
    // The run holds one result, so the page shows it without tabs.
    await expect(page.getByRole('figure', { name: 'Mixed model for repeated measures (MMRM)' })).toBeVisible({ timeout: 180_000 });
    const numbers = page.getByTestId('rp-numbers');
    for (const shown of ['Week 4', 'Week 8', 'Week 12', 'high', 'low', '-9.16', '66.17']) await expect(numbers).toContainText(shown);
    const words = page.getByTestId('rp-numbers-in-words');
    await expect(words).toContainText('one mixed model for repeated measures with an unstructured covariance and Kenward-Roger degrees of freedom');
    await expect(words).toContainText('The p-values are not corrected for the number of visits.');
    await expect(words).toContainText('Rows in scope left out because a value is missing: 1. Subjects with no row left: 1.');
  });
});
