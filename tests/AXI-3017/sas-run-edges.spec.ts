import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import { wordFileOf } from '../AXI-3013/harness/docx';
import { ReportSpace, signatory } from '../AXI-3013/harness/reports';
import { EDGES, edgeDelivery, FAILED_TRIES, largeDelivery, lateProgram, LISTS, logPath, manyLists, NAMESAKE, programPath, tableOf, threeDeliveries, type Edge } from './harness/edges';
import { Evidence, openCard, passportOf, refresh, statuses, stepOf, type Checked, type Passport } from './harness/passport';
import { CASES, DAY, HAS_MACRO, NO_MACRO, SENTENCES } from './harness/sas';
import { HAS_DOCKER, NO_DOCKER, rowsOf } from './harness/stack';

/** Epic AXI-3017, stories AXI-3216 to AXI-3220: the edge cases of the evidence. All SAS output is SYNTHETIC. */
const outcomesOf = (passport: Passport) => Object.fromEntries(stepOf(passport, 'run').entries[0].evidenceReview!.checks.map(({ check, outcome, reasons }) => [check, [outcome, ...reasons]]));
const CONTRADICTED = expect.arrayContaining(['contradicted']);

test.describe('The edge cases of SAS evidence', { tag: ['@SI-087', '@SI-088', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!HAS_MACRO, NO_MACRO);
  test.describe.configure({ timeout: 300_000 });
  let person: Person;
  let main: Checked;
  let evidence: Evidence;

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    if (!PASSWORD || !HAS_MACRO) return;
    person = await signatory();
    const space = await ReportSpace.open(person, 'SAS run edges');
    const document = await space.addReport(wordFileOf(...Object.values(SENTENCES)));
    const early = new Evidence(space, (await space.addTables(lateProgram(), 'programs.zip')).id);
    const delivery = await space.addTables(edgeDelivery());
    evidence = new Evidence(space, delivery.id);
    await evidence.until('read');
    const elsewhere = (await early.fileAt(programPath('otherDelivery'))).id;
    for (const edge of Object.keys(EDGES) as Edge[]) {
      const tables = edge === 'sameName' ? [tableOf(edge), NAMESAKE] : tableOf(edge);
      const logs = edge === 'severalLogs' ? [...FAILED_TRIES, logPath(edge)] : [logPath(edge)];
      const [paths, others] = edge === 'otherDelivery' ? [logs, [elsewhere]] : [[...logs, programPath(edge)], []];
      await evidence.register(`${edge}.sas`, tables, paths, DAY, others);
    }
    main = { space, document, delivery, run: await space.verify(document.id, delivery.id) };
    await expect.poll(evidenceOfEarly, { timeout: 120_000, intervals: [2_000], message: 'the program of the early delivery is read' }).toBe('read');
  });
  test.afterAll(async () => { await person?.api.dispose(); });
  const passport = (edge: Edge) => passportOf(main, SENTENCES[EDGES[edge]]);
  /** Only the run that uses the early delivery tells when that one is read: without a log it has nothing to propose. */
  async function evidenceOfEarly() {
    await refresh(main);
    return stepOf(await passport('otherDelivery'), 'run').entries[0].evidenceReview?.state;
  }

  const unshown: Array<[string, Edge, string, string[]]> = [
    ['EC11 a log sent elsewhere', 'diverted', 'log_complete', ['diverted']],
    ['EC12 a program with data lines', 'dataLines', 'program_in_log', ['data_lines']],
    ['EC12 a run with NOSOURCE', 'noSource', 'program_in_log', ['program_not_found']],
    ['EC14 a log saved from SAS Studio without the macro', 'studio', 'log_complete', ['no_end', 'no_start']],
    ['EC18 a program that came in another delivery', 'otherDelivery', 'program_in_log', ['other_delivery']],
  ];
  for (const [title, edge, check, reasons] of unshown) {
    test(`AC8 AC10 AXI-3216 AXI-3218 — ${title} backs nothing and contradicts nothing`, async () => {
      const shown = await passport(edge);
      expect(statuses(shown)).toMatchObject({ cell: 'verified', run: 'declared', snapshot: 'declared' });
      const outcomes = outcomesOf(shown);
      expect(outcomes[check]).toEqual(['not_shown', ...reasons]);
      expect(Object.values(outcomes)).not.toContainEqual(CONTRADICTED);
    });
  }

  test('FR19 EC15 AXI-3218 — of two delivered files of one name, only the one whose fingerprint is recorded is backed, and the other is not contradicted', async () => {
    const other = await passport('sameName');
    expect(stepOf(other, 'run').status).toBe('declared');
    expect(outcomesOf(other)).toMatchObject({ table_written: ['not_shown', 'same_name'], table_fingerprint: ['not_shown', 'same_name'] });
    const own = await passportOf(main, SENTENCES.otherDate);
    expect(stepOf(own, 'run').status).toBe('corroborated');
    expect(outcomesOf(own)).toMatchObject({ table_written: ['not_shown', 'same_name'], table_fingerprint: ['confirmed'] });
  });

  test('FR19 FR22 EC15 EC22 AXI-3218 AXI-3220 — a changed table in a later delivery is not backed by the log of the original, and that log delivered again is not proposed', async () => {
    const { original, edited, again } = threeDeliveries();
    const space = await ReportSpace.open(person, 'One log, three deliveries');
    const document = await space.addReport(wordFileOf(SENTENCES.agrees));
    const first = new Evidence(space, (await space.addTables(original, 'first.zip')).id);
    await first.until('read');
    const run = await first.register('run.sas', CASES.agrees, ['logs/run.log', 'programs/run.sas'], DAY);
    const seen = async (of: Evidence) => {
      const at: Checked = { space, document, delivery: { id: of.deliveryId }, run: await space.verify(document.id, of.deliveryId) };
      const state = async () => {
        await refresh(at);
        return stepOf(await passportOf(at, SENTENCES.agrees), 'run').entries[0].evidenceReview?.state;
      };
      await expect.poll(state, { timeout: 120_000, intervals: [2_000] }).toBe('read');
      return passportOf(at, SENTENCES.agrees);
    };
    expect(stepOf(await seen(first), 'run').status, 'the table as the run wrote it').toBe('corroborated');

    const later = new Evidence(space, (await space.addTables(edited, 'later.zip')).id);
    await later.link(run, [await later.tableIdOf(CASES.agrees)]);
    const changed = await seen(later);
    expect(statuses(changed)).toMatchObject({ cell: 'verified', run: 'declared', snapshot: 'declared' });
    expect(outcomesOf(changed).table_written).toEqual(['not_shown', 'same_name']);

    const { proposals, notProposed } = await new Evidence(space, (await space.addTables(again, 'again.zip')).id).until('read');
    expect(proposals).toEqual([]);
    expect(notProposed.map(({ path, reasons }) => ({ path, reasons }))).toEqual([{ path: 'logs/run_copy.log', reasons: ['already_registered'] }]);
  });

  test('FR18 EC19 AXI-3218 — of several logs, the checks are those of the one that supports the table best', async () => {
    const run = stepOf(await passport('severalLogs'), 'run');
    expect(run.status).toBe('corroborated');
    expect(run.entries[0].evidenceReview!.log).toMatchObject({ path: logPath('severalLogs'), errorCount: 0 });
  });

  test('FR20 EC20 AXI-3218 AXI-3219 — a program that only defines a macro is found in the log, and the card claims no more than that', async ({ page }) => {
    expect(outcomesOf(await passport('onlyAMacro')).program_in_log).toEqual(['confirmed']);
    await openCard(page, main, /^0\.58/);
    const review = page.getByTestId('passport-step-run').getByTestId('evidence-review');
    await expect(review.getByTestId('evidence-check-program_in_log')).toHaveText('Attached programs against the code in the log: Confirmed');
    await expect(review).not.toContainText(/produced the table|made the table|verified|proven/i);
  });

  test('FR26 EC21 AXI-3219 — the form says that only the date of the run is compared with the log', async ({ page }) => {
    await main.space.open(page, 'scientist', '?tab=external-runs');
    await page.getByRole('button', { name: 'Register a run' }).click();
    const form = page.getByRole('dialog', { name: 'Register an external run' });
    await expect(form).toContainText('Axiome compares the date of the run with the SAS log you attach.');
    await expect(form).toContainText('It does not check the program name, the version, the environment, the data or the validation you state.');
  });

  test('FR24 NFR4 AXI-3216 AXI-3217 — the same files read again give the same facts, and these are not stored twice', async () => {
    test.skip(!HAS_DOCKER, NO_DOCKER);
    const rows = (table: string, column: string) => rowsOf<object>(`SELECT to_jsonb(r) FROM ${table} r WHERE ${column} = '${main.delivery.id}'`);
    const startOf = () => rowsOf<{ at: number }>(`SELECT json_build_object('at', extract(epoch FROM ingestion_started_at)) FROM report_run_evidence_jobs WHERE id = '${main.delivery.id}' AND ingestion_status = 'ingested'`)[0]?.at ?? 0;
    const [readings, before] = [rows('report_run_evidence_readings', 'delivery_id'), startOf()];
    expect(readings).toHaveLength(1);
    expect(before).toBeGreaterThan(0);
    await evidence.readAgain();
    await expect.poll(startOf, { timeout: 120_000, intervals: [2_000], message: 'a second reading began and ended' }).toBeGreaterThan(before);
    await evidence.until('read');
    expect(rows('report_run_evidence_readings', 'delivery_id')).toEqual(readings);
  });

  test('NFR5 EC27 AXI-3216 AXI-3217 AXI-3358 — the evidence of 300 logs, 300 programs and 300 tables is read in under five minutes, and its runs are listed in pages', async ({ page }) => {
    test.setTimeout(480_000);
    const space = await ReportSpace.open(person, 'Many SAS runs');
    const began = Date.now();
    const answer = await space.send('/deliveries', largeDelivery(), 'tables.zip');
    expect(answer.ok(), await answer.text()).toBe(true);
    const { delivery } = (await answer.json()) as { delivery: { id: string } };
    const large = new Evidence(space, delivery.id);
    const found = await large.until('read', 300_000);
    expect(Date.now() - began, 'the upload included').toBeLessThan(300_000);
    expect(found).toMatchObject({ totals: { proposals: 300, notProposed: 0 } });
    const pages = [found];
    for (let after = found.nextAfter; after; after = pages.at(-1)!.nextAfter) pages.push(await large.proposals(after));
    expect(pages.map(({ proposals }) => proposals.length)).toEqual([100, 100, 100]);
    expect(new Set(pages.flatMap(({ proposals }) => proposals.map(({ programId }) => programId))).size).toBe(300);

    await space.open(page, 'scientist', '?tab=external-runs');
    await page.getByRole('button', { name: 'Find runs in the logs' }).click();
    const dialog = page.getByRole('dialog', { name: 'Find runs in the logs' });
    const listed = dialog.getByRole('list', { name: 'Runs found in the logs' }).getByRole('checkbox');
    await expect(dialog).toContainText('Shown: 100 of 300 runs found');
    await expect(listed).toHaveCount(100);
    await dialog.getByRole('button', { name: 'Show more' }).click();
    await expect(dialog).toContainText('Shown: 200 of 300 runs found');
    await dialog.getByRole('button', { name: 'Show more' }).click();
    await expect(listed).toHaveCount(300);
    await expect(dialog.getByRole('button', { name: 'Show more' })).toHaveCount(0);
  });

  test('FR22 EC26 AXI-3358 — a delivery with more checksum lists than a run may have files gets its run, with the list that matters, and says how many are left out', async ({ page }) => {
    const space = await ReportSpace.open(person, 'Many checksum lists');
    const document = await space.addReport(wordFileOf(SENTENCES.recorded));
    const lists = new Evidence(space, (await space.addTables(manyLists(), 'lists.zip')).id);
    const { proposals, notProposed } = await lists.until('read');
    expect(notProposed).toEqual([]);
    expect(proposals).toMatchObject([{ omittedChecksumLists: LISTS - 1 }]);
    expect(proposals[0].evidence.map(({ path }) => path).sort()).toEqual(['checksums.txt', logPath('otherDelivery'), programPath('otherDelivery')].sort());

    await space.open(page, 'scientist', '?tab=external-runs');
    await page.getByRole('button', { name: 'Find runs in the logs' }).click();
    const dialog = page.getByRole('dialog', { name: 'Find runs in the logs' });
    await expect(dialog).toContainText(`${LISTS - 1} checksum lists of this delivery are not attached`);
    await dialog.getByRole('button', { name: 'Choose all' }).click();
    await dialog.getByRole('button', { name: 'Register 1 run' }).click();
    await expect(dialog).toHaveCount(0);

    const at: Checked = { space, document, delivery: { id: lists.deliveryId }, run: await space.verify(document.id, lists.deliveryId) };
    await refresh(at);
    expect(statuses(await passportOf(at, SENTENCES.recorded))).toMatchObject({ cell: 'verified', run: 'corroborated', snapshot: 'corroborated' });
  });
});
