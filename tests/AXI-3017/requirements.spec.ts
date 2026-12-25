import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { NO_STACK, openAs, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import { wordFileOf } from '../AXI-3013/harness/docx';
import { downloadOf, signatory } from '../AXI-3013/harness/reports';
import { unzip, zipOf } from '../AXI-3013/harness/zip';
import { Analysis } from './harness/axiome-run';
import { checkedReport, declareRun, overviewOf, passportOf, refresh, statuses, stepOf, STEPS, type Checked, type Plan } from './harness/passports';
import { HAS_WEB, NO_WEB, withoutIndex, withoutRecordOf } from './harness/published-index';

/** Epic AXI-3017 (Number Passport): the edge cases of its requirements. */
const SENTENCE = 'The mean difference in age between the arms was 0.03.';
const METHOD = 'stats.mann_whitney_u';

test.describe('The edge cases of a passport', { tag: ['@SI-088', '@SI-091', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 240_000 });
  let person: Person;
  let analysis: Analysis;
  let ruleRunId: string;
  let table: Buffer;

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    if (!PASSWORD) return;
    person = await signatory();
    analysis = await Analysis.start('Edge cases of a passport');
    ruleRunId = await analysis.run();
    table = await analysis.tableOf(ruleRunId);
  });
  test.afterAll(async () => {
    await analysis?.close();
    await person?.api.dispose();
  });

  const checked = (title: string, tables = table) => checkedReport(person, title, wordFileOf(SENTENCE), tables);
  const refreshAnswer = ({ space, run }: Checked) => person.api.post(space.path(`/verification-runs/${run.id}/passport/refresh`));

  test('AXI-3118 — a table that rests on an Axiome run and on a declared one lists both, and the step reads as declared', async ({ page }) => {
    const pooled = await checked('Pooled');
    expect(statuses(await passportOf(pooled, SENTENCE))).toMatchObject({ cell: 'verified', run: 'verified' });
    const outside = await declareRun(pooled, 'pool.sas');
    await refresh(pooled);
    const run = stepOf(await passportOf(pooled, SENTENCE), 'run');
    expect(run.entries.map(({ status, recordId }) => [status, recordId])).toEqual([['verified', ruleRunId], ['declared', outside.id]]);
    expect(run.status).toBe('declared');
    expect((await overviewOf(pooled)).coverage).toMatchObject({ provenToTable: 1, provenEndToEnd: 0 });
    await pooled.space.open(page, 'scientist', `/proof-map/${pooled.run.id}`);
    await page.getByTestId('proof-document').getByRole('button', { name: /^0\.03/ }).first().click();
    await page.getByRole('group', { name: 'What to show about this number' }).getByRole('button', { name: 'Number Passport' }).click();
    const step = page.getByTestId('passport-step-run');
    await expect(step).toHaveAttribute('data-status', 'declared');
    await expect(step).toContainText('Declared');
    for (const each of ['Run in Axiome', 'pool.sas']) await expect(step, 'both runs are listed').toContainText(each);
  });

  test('AXI-3118 — the chain of a frozen version is refused a change, and the next version takes it', async () => {
    // The table without the file that names its Axiome run, so that a declared run is the only one.
    const alone = zipOf(Object.fromEntries(Object.entries(unzip(table)).filter(([name]) => name.endsWith('.rtf'))));
    const at = await checked('Frozen', alone);
    const before = await passportOf(at, SENTENCE);
    const next = await at.space.addReport(wordFileOf(SENTENCE, 'A second draft.'));
    const run = await at.space.verify(next.id, at.delivery.id);
    expect((await overviewOf(at)).frozen, 'a newer version of the report freezes the earlier one').not.toBeNull();
    await declareRun(at, 'late.sas');
    const refused = await refreshAnswer(at);
    expect(refused.status()).toBe(409);
    expect(await refused.text()).toContain('REPORT_PASSPORT_FROZEN');
    expect((await passportOf(at, SENTENCE)).steps).toEqual(before.steps);
    const newer = { ...at, document: next, run };
    await refresh(newer);
    expect(stepOf(await passportOf(newer, SENTENCE), 'run')).toMatchObject({ status: 'declared', entries: [{ status: 'declared' }] });
  });

  test('AXI-3120 — a person splits a plan document into items, and an item answered by two analyses lists both with the departure', async ({ page }) => {
    const at = await checked('Plan document');
    const other = await Analysis.start('Sensitivity of age by arm');
    await at.space.open(page, 'scientist', '?tab=plan');
    const file = { name: 'analysis-plan.docx', mimeType: 'application/octet-stream', buffer: wordFileOf('9.4.1 Age by arm', '9.4.2 Weight by arm') };
    await page.getByTestId('plan-upload').locator('input[type=file]').setInputFiles(file);
    await page.getByRole('button', { name: 'Add items' }).click();
    const adding = page.getByRole('dialog', { name: 'Add plan items' });
    await adding.getByLabel('Items of the plan').fill('9.4.1 Age by arm\n9.4.2 Weight by arm');
    await expect(adding.getByRole('region', { name: 'Items to add' }).getByRole('listitem')).toHaveCount(2);
    await adding.getByRole('button', { name: 'Add 2 items' }).click();
    await expect(page.getByTestId('plan-progress')).toContainText('0 of 2 items mapped');

    await page.getByRole('button', { name: 'Map 9.4.1' }).click();
    const mapping = page.getByRole('dialog', { name: 'Map a plan item' });
    const choose = async (name: string) => {
      await mapping.getByLabel('Find an analysis or a run').fill(name);
      await mapping.getByRole('checkbox', { name: new RegExp(`^${name}`) }).first().check();
    };
    await choose(analysis.name);
    await choose(other.name);
    await mapping.getByRole('checkbox', { name: `${other.name} departs from the plan` }).check();
    await mapping.getByRole('button', { name: 'Save' }).click();
    await expect(mapping, 'a departure needs its words').toContainText(`Say how “${other.name}” departs from the plan.`);
    await mapping.getByLabel('What is different').fill('Without the patients of site 3');
    await mapping.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('plan-progress')).toContainText('1 of 2 items mapped');

    const { items: [first, second] } = await at.space.get<Plan>('/plan');
    expect([first.reference, first.text, first.state, second.state]).toEqual(['9.4.1', 'Age by arm', 'mapped', 'unmapped']);
    await refresh(at);
    const step = stepOf(await passportOf(at, SENTENCE), 'plan_item');
    expect(step.status, 'one of the two is the analysis behind the cell').toBe('verified');
    expect(step.entries.map(({ planTargets }) => planTargets!.map(({ name, deviationReason }) => [name, deviationReason]).sort()))
      .toEqual([[[analysis.name, null], [other.name, 'Without the patients of site 3']].sort()]);

    await at.space.open(page, 'scientist', `/proof-map/${at.run.id}`);
    await page.getByTestId('proof-document').getByRole('button', { name: /^0\.03/ }).first().click();
    await page.getByRole('group', { name: 'What to show about this number' }).getByRole('button', { name: 'Number Passport' }).click();
    const shown = page.getByTestId('passport-step-plan_item');
    for (const text of ['9.4.1', analysis.name, other.name, 'Departs from the plan: Without the patients of site 3']) await expect(shown).toContainText(text);

    // Answered only by an analysis that is not behind the cell, the item proves nothing.
    const plan = await at.space.get<Plan>('/plan');
    await at.space.put(`/plans/${plan.id}/items/${first.itemKey}/mapping`, { targets: [{ kind: 'analysis', analysisId: other.id }] });
    await refresh(at);
    expect(stepOf(await passportOf(at, SENTENCE), 'plan_item')).toMatchObject({ status: 'missing', entries: [{ reason: 'run_not_mapped' }] });
    await other.close();
  });

  test('AXI-3122 — a method without a published record and records that cannot be read are two different gaps, and neither counts', async ({ page }) => {
    test.skip(!HAS_WEB, NO_WEB);
    const at = await checked('Method records');
    const method = async () => stepOf(await passportOf(at, SENTENCE), 'method_validation');
    const isMissingFor = async (reason: string, words: RegExp) => {
      await refresh(at);
      expect(await method()).toMatchObject({ status: 'missing', entries: [{ reason }] });
      expect((await overviewOf(at)).steps.method_validation).toMatchObject({ verified: 0, missing: 1 });
      await at.space.open(page, 'scientist', `/proof-map/${at.run.id}`);
      await page.getByTestId('proof-document').getByRole('button', { name: /^0\.03/ }).first().click();
      await page.getByRole('group', { name: 'What to show about this number' }).getByRole('button', { name: 'Number Passport' }).click();
      await expect(page.getByTestId('passport-step-method_validation')).toContainText(words);
    };
    expect((await method()).status).toBe('verified');
    await withoutRecordOf(METHOD, () => isMissingFor('no_validation_record', /No validation record is published/));
    await withoutIndex(() => isMissingFor('validation_index_unavailable', /validation records could not be read/));
    await refresh(at);
    expect((await method()).status, 'the records are back').toBe('verified');
  });

  test('AXI-3130 AXI-3121 — the PDF gives each step its status and its hash, and a declared run reads as declared', async ({ page }, info) => {
    const withoutLineage = Object.fromEntries(Object.entries(unzip(table)).filter(([name]) => name.endsWith('.rtf')));
    const at = await checked('Passport file', zipOf(withoutLineage));
    await declareRun(at, 't_age.sas');
    await refresh(at);
    const passport = await passportOf(at, SENTENCE);
    expect(statuses(passport)).toMatchObject({ cell: 'verified', run: 'declared' });

    await openAs(page, 'scientist', at.space.page(`/proof-map/${at.run.id}`));
    await page.getByRole('button', { name: /Export/ }).first().click();
    const choices = page.getByTestId('passport-export');
    await choices.getByRole('button', { name: 'Choose all' }).click();
    const { data } = await downloadOf(page, () => choices.getByRole('button', { name: /Download the PDF/ }).click());
    const path = info.outputPath('passport.pdf');
    writeFileSync(path, data);
    const text = execFileSync('pdftotext', ['-layout', path, '-']).toString();
    const solid = text.replace(/\s/g, '');

    const words = { verified: 'Verified', declared: 'Declared', missing: 'Missing' };
    const names: Record<string, string> = { cell: 'Table cell', run: 'Analysis run', snapshot: 'Data snapshot', plan_item: 'Plan item', method_validation: 'Method' };
    for (const { key, status } of passport.steps) expect(text, key).toMatch(new RegExp(`^\\s*${names[key]}.*${key === 'cell' && status === 'verified' ? 'Found' : words[status]}`, 'm'));
    expect(text).not.toMatch(/proven|verified against/i);
    expect(solid.match(/StepSHA-256:[0-9a-f]{64}/g)).toHaveLength(STEPS.length);
    expect(solid).toContain(`RecordSHA-256:${stepOf(passport, 'run').entries[0].contentHash}`);
    expect(text).toContain('t_age.sas');
    expect(text).toContain('No evidence attached');
    expect(text).not.toMatch(/^\s*Analysis run.*Verified/m);
    expect(text).toMatch(/Declared\s+1 of 1|Declared\s+0 of 1/);
  });
});
