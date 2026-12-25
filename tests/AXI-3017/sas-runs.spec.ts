import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { NO_STACK, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import { wordFileOf } from '../AXI-3013/harness/docx';
import { eventsOf } from '../AXI-3013/harness/events';
import { API, downloadOf, isPdf, read, ReportSpace, signatory, type Named } from '../AXI-3013/harness/reports';
import { certify, Evidence, openCard, openCardAgain, overviewOf, passportOf, refresh, statuses, stepOf, type Checked, type Passport, type Proposals } from './harness/passport';
import { CASES, DAY, evidenceDelivery, HAS_MACRO, nameOf, NO_MACRO, oneRun, PATIENT, SENTENCES, sha256, type Case } from './harness/sas';
import { canonical } from './harness/canonical';
import { container, HAS_DOCKER, logOfService, NO_DOCKER, refusalOf, rowsOf } from './harness/stack';
import { wordsOf } from './harness/pdf';

/** Epic AXI-3017, stories AXI-3216 to AXI-3221. All SAS output is SYNTHETIC: no real SAS log was available. */
const EVERY = Object.keys(CASES) as Case[];
const LIMIT = 'The evidence was made outside Axiome and could have been edited before delivery.';
const RUN_CHECKS = ['log_complete', 'log_without_errors', 'execution_date', 'program_in_log', 'table_written', 'table_fingerprint'];
const filesOf = (which: Case) => [`logs/${nameOf(which)}.log`, `programs/${nameOf(which)}.sas`, 'checksums.txt'];
const report = (sentences = Object.values(SENTENCES)) => wordFileOf(...sentences);
interface Certified { certificateId: string; passportCoverage: Record<'inScope' | 'provenToTable' | 'provenEndToEnd' | 'declared' | 'backedByEvidence', number> & { incomplete: boolean } }
const outcomesOf = (passport: Passport, step: string, outcome: string) => stepOf(passport, step).entries[0].evidenceReview!.checks.filter((check) => check.outcome === outcome);

test.describe('SAS runs backed by their evidence', { tag: ['@SI-087', '@SI-088', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!HAS_MACRO, NO_MACRO);
  test.describe.configure({ mode: 'serial', timeout: 300_000 });
  let person: Person;
  let me: string;
  let main: Checked;
  let evidence: Evidence;
  let found: Proposals;

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    if (!PASSWORD || !HAS_MACRO) return;
    person = await signatory();
    me = (await read<Named>(person.api.get(`${API}/auth/me`))).id;
    main = await checked('SAS runs', evidenceDelivery(), report());
    evidence = new Evidence(main.space, main.delivery.id);
    found = await evidence.until('read');
  });
  test.afterAll(async () => { await person?.api.dispose(); });

  async function checked(title: string, tables: Buffer, file: Buffer): Promise<Checked> {
    const space = await ReportSpace.open(person, title);
    const document = await space.addReport(file);
    const delivery = await space.addTables(tables);
    return { space, document, delivery, run: await space.verify(document.id, delivery.id) };
  }
  const passport = (which: Case) => passportOf(main, SENTENCES[which]);
  /** Counted by hand: the proven numbers whose cell is in one of these tables. */
  async function provenIn(...cases: Case[]): Promise<number> {
    const ids = await Promise.all(cases.map((which) => evidence.tableIdOf(CASES[which])));
    return (await main.space.claims(main.run.id)).filter(({ status, source }) => status === 'verified' && source && ids.includes(source.tableId)).length;
  }

  test('AC8 FR17 FR22 AXI-3216 AXI-3220 — a complete log gives its program, date, environment, files and tables, and nothing is registered', async () => {
    const agrees = found.proposals.find(({ programId }) => programId === `${nameOf('agrees')}.sas`)!;
    expect(agrees).toMatchObject({
      programVersion: (await evidence.fileAt(filesOf('agrees')[1])).sha256.slice(0, 12), executedOn: DAY, environment: 'SAS 9.4 (TS1M7), X64_10PRO',
      startedAt: `${DAY}T14:05:00`, endedAt: `${DAY}T14:07:05`, errorCount: 0, warningCount: 1, tableIds: [await evidence.tableIdOf(CASES.agrees)],
      dataSnapshot: expect.stringContaining('ADAM.ADSL'),
    });
    expect(agrees.evidence.map(({ path }) => path).sort()).toEqual([...filesOf('agrees')].sort());
    const proposed: Case[] = ['agrees', 'recorded', 'errors', 'otherDate', 'changedTable', 'sqlRead'];
    expect(found.proposals.map(({ programId }) => programId).sort()).toEqual(proposed.map((which) => `${nameOf(which)}.sas`).sort());
    expect(await evidence.runs()).toEqual([]);
  });

  test('AC8 EC10 EC11 EC14 EC25 FR22 NFR7 AXI-3216 AXI-3220 AXI-3352 — a log that is cut off, diverted, of two sessions, French, unreadable or with a line of 64,000 characters is listed with its reason', async () => {
    expect(Object.fromEntries(found.notProposed.map(({ path, reasons }) => [path, reasons]))).toEqual({
      [filesOf('cutOff')[0]]: ['no_end'], [filesOf('french')[0]]: ['language'], [filesOf('otherProgram')[0]]: ['namesake_not_in_log'],
      'logs/diverted.log': ['diverted'], 'logs/long_line.log': ['line_too_long'], 'logs/several_runs.log': ['several_runs'], 'logs/unreadable.log': ['unreadable'],
    });
  });

  test('AC13 FR22 FR25 AXI-3220 — runs are registered when a person confirms them, in that name, and the event names no program', async ({ page }) => {
    const sent = await eventsOf(page);
    await main.space.open(page, 'scientist', '?tab=external-runs');
    await page.getByRole('button', { name: 'Find runs in the logs' }).click();
    const dialog = page.getByRole('dialog', { name: 'Find runs in the logs' });
    await expect(dialog).toContainText('Nothing is registered until you confirm it.');
    await expect(dialog).toContainText(`${filesOf('cutOff')[0]}: the log does not show its end`);
    for (const which of ['agrees', 'recorded'] as const) await dialog.getByRole('checkbox', { name: new RegExp(`^${nameOf(which)}`) }).check();
    expect(await evidence.runs(), 'a choice registers nothing').toEqual([]);
    await dialog.getByRole('button', { name: 'Register 2 runs' }).click();
    await expect(dialog).toHaveCount(0);

    const runs = await evidence.runs();
    expect(runs.map(({ programId, declaredBy }) => [programId, declaredBy]).sort()).toEqual([`${nameOf('agrees')}.sas`, `${nameOf('recorded')}.sas`].map((name) => [name, me]));
    expect(runs.map(({ tables }) => tables.flatMap(({ tableIds }) => tableIds)).flat().sort()).toEqual([await evidence.tableIdOf(CASES.agrees), await evidence.tableIdOf(CASES.recorded)].sort());
    await expect.poll(() => sent('external_run_proposals_opened')).toHaveLength(1);
    await expect.poll(() => sent('external_run_declared').length).toBeGreaterThan(0);
    const events = JSON.stringify([...sent('external_run_declared'), ...sent('external_run_proposals_opened')]);
    expect(events).toContain('"logs"');
    expect(events).not.toMatch(/disposition|acr|\.sas/);
  });

  test('FR22 AXI-3220 — a log whose files changed since the list was shown registers nothing, and a registered log is not proposed again', async ({ page }) => {
    const before = await evidence.runs();
    await main.space.open(page, 'scientist', '?tab=external-runs');
    await page.getByRole('button', { name: 'Find runs in the logs' }).click();
    const dialog = page.getByRole('dialog', { name: 'Find runs in the logs' });
    await expect(dialog).toContainText(`${filesOf('agrees')[0]}: it is evidence of a registered run already`);
    await dialog.getByRole('checkbox', { name: new RegExp(`^${nameOf('errors')}`) }).check();
    await evidence.giveRole('checksums.txt', 'other');
    await evidence.until('read');
    await dialog.getByRole('button', { name: 'Register 1 run' }).click();
    await expect(dialog).toContainText('nothing was registered');
    expect(await evidence.runs()).toEqual(before);
    await evidence.giveRole('checksums.txt', 'evidence_checksum');
    await evidence.until('read');
  });

  test('AC10 AC12 FR18 FR19 FR21 AXI-3218 — evidence that agrees backs a run and never verifies it, and the figure is that of a count by hand', async () => {
    for (const which of EVERY.filter((each) => each !== 'agrees' && each !== 'recorded')) {
      await evidence.register(`${nameOf(which)}.sas`, CASES[which], filesOf(which), which === 'otherDate' ? '2026-12-16' : DAY);
    }
    await refresh(main);
    const agrees = await passport('agrees');
    expect(statuses(agrees), 'the plan and the method are never backed').toEqual({ cell: 'verified', run: 'corroborated', snapshot: 'declared', plan_item: 'missing', method_validation: 'missing' });
    expect(stepOf(agrees, 'run').entries[0].evidenceReview!.log).toMatchObject({ errorCount: 0, warningCount: 1, procedures: ['MEANS'] });
    expect(statuses(await passport('recorded'))).toMatchObject({ cell: 'verified', run: 'corroborated', snapshot: 'corroborated' });
    const { coverage, steps } = await overviewOf(main);
    expect(steps.run).toMatchObject({ verified: 0, corroborated: await provenIn('agrees', 'recorded', 'sqlRead') });
    expect(coverage).toMatchObject({ backedByEvidence: await provenIn('recorded'), provenEndToEnd: 0 });
    expect(coverage.backedByEvidence).toBeGreaterThan(0);
  });

  const contradicted: Array<[Case, string]> = [['errors', 'log_without_errors'], ['otherDate', 'execution_date'], ['changedTable', 'table_fingerprint']];
  for (const [which, check] of contradicted) {
    test(`AC11 FR19 FR20 AXI-3218 — one contradiction keeps the run declared and is listed: ${check}`, async () => {
      const shown = await passport(which);
      expect(statuses(shown)).toMatchObject({ cell: 'verified', run: 'declared', snapshot: 'declared' });
      expect(outcomesOf(shown, 'run', 'contradicted').map((each) => each.check)).toEqual([check]);
    });
  }

  const unshown: Array<[Case, string, string]> = [['cutOff', 'log_complete', 'no_end'], ['french', 'log_complete', 'language'], ['otherProgram', 'program_in_log', 'program_not_found']];
  for (const [which, check, reason] of unshown) {
    test(`AC8 AC10 EC10 EC14 AXI-3218 — what a log does not show backs nothing: ${reason}`, async () => {
      const shown = await passport(which);
      expect(stepOf(shown, 'run').status).toBe('declared');
      expect(outcomesOf(shown, 'run', 'contradicted')).toEqual([]);
      expect(outcomesOf(shown, 'run', 'not_shown')).toContainEqual({ check, outcome: 'not_shown', reasons: [reason] });
    });
  }

  test('FR19 EC13 AXI-3218 — a run that read its data with PROC SQL is backed, and its data is not', async () => {
    const shown = await passport('sqlRead');
    expect(statuses(shown)).toMatchObject({ run: 'corroborated', snapshot: 'declared' });
    expect(outcomesOf(shown, 'snapshot', 'not_shown')).toEqual([{ check: 'data_fingerprint', outcome: 'not_shown', reasons: ['procedure'] }]);
  });

  test('FR23 AXI-3221 — a record of the macro gives the times of the run, and ties the table and the data to it by content', async () => {
    const shown = await passport('recorded');
    const { log, checks } = stepOf(shown, 'run').entries[0].evidenceReview!;
    expect(log, 'the log has no start and no end of a session').toMatchObject({ sasVersion: null, startedAt: `${DAY}T14:05:33`, endedAt: `${DAY}T14:06:10` });
    expect(checks.map(({ check, outcome }) => [check, outcome])).toEqual(RUN_CHECKS.map((check) => [check, 'confirmed']));
    expect(outcomesOf(shown, 'snapshot', 'confirmed').map(({ check }) => check)).toEqual(['data_fingerprint']);
  });

  test('AC10 AC12 FR20 FR26 AXI-3219 — the card says backed by evidence, with every check and the limit, and the header has the fourth figure', async ({ page }) => {
    await openCard(page, main, /^36\.3/);
    const run = page.getByTestId('passport-step-run');
    await expect(run).toHaveAttribute('data-status', 'corroborated');
    await expect(run).toContainText('Backed by evidence');
    await expect(run).toContainText(LIMIT);
    await expect(run).not.toContainText(/verified|proven/i);
    for (const check of RUN_CHECKS) await expect(run.getByTestId(`evidence-check-${check}`)).toHaveAttribute('data-outcome', 'confirmed');
    await expect(page.getByTestId('passport-step-snapshot').getByTestId('evidence-check-data_fingerprint')).toContainText('Confirmed');
    const { coverage } = await overviewOf(main);
    await expect(page.getByTestId('coverage-backedByEvidence').getByText(String(coverage.backedByEvidence), { exact: true })).toBeVisible();
    await expect(page.getByTestId('passport-coverage')).toContainText(`Backed by evidence is not proof. ${LIMIT}`);
  });

  test('AC11 FR20 AXI-3219 — the card of a contradicted run says so, and that of a log cut off gives no count of errors', async ({ page }) => {
    await openCard(page, main, /^77\.5/);
    const run = page.getByTestId('passport-step-run');
    await expect(run).toHaveAttribute('data-status', 'declared');
    await expect(run).toContainText('The attached evidence contradicts this: 1 check failed.');
    await expect(run.getByTestId('evidence-check-log_without_errors')).toContainText('Contradicted');
    await openCardAgain(page, /^13\.8/);
    await expect(run.getByTestId('evidence-check-log_complete')).toContainText('Not shown (the log does not show its end)');
    await expect(run.getByTestId('evidence-review')).not.toContainText(/\d+ errors?/);
  });

  test('AC10 AC11 FR20 FR21 FR26 AXI-3218 — the PDF gives the same status, checks, limit and figure as the card, contradictions included', async ({ page }, info) => {
    await main.space.open(page, 'scientist', `/proof-map/${main.run.id}`);
    await page.getByRole('button', { name: /Export/ }).first().click();
    const choices = page.getByTestId('passport-export');
    await choices.getByRole('button', { name: 'Choose all' }).click();
    const { data } = await downloadOf(page, () => choices.getByRole('button', { name: /Download the PDF/ }).click());
    expect(isPdf(data)).toBe(true);
    writeFileSync(info.outputPath('passports.pdf'), data);
    const words = wordsOf(info.outputPath('passports.pdf'));
    const { coverage } = await overviewOf(main);
    expect(words, 'the fourth figure').toContain(`Backed by evidence ${coverage.backedByEvidence} of ${coverage.inScope} numbers in scope. ${LIMIT}`);
    for (const row of ['Analysis run Backed by evidence', 'Analysis run Declared by a person', 'Data snapshot Backed by evidence', `${LIMIT} Record SHA-256`]) expect(words, 'the row of a step').toContain(row);
    expect(words, 'an external run is never verified').not.toContain('Analysis run Verified');
    for (const text of ['Not shown: Complete log (the log does not show its end)', 'Confirmed: Complete log', 'Contradicted: Log without errors', 'Contradicted: Declared date against the dates of the log', 'Contradicted: SHA-256 of the table against the log']) expect(words).toContain(text);
    expect(words).not.toContain(PATIENT);
  });

  test('NFR6 AXI-3216 — a patient value that a program printed is in no answer', async () => {
    const answers = [found, await evidence.proposals(), await evidence.runs(), await passport('agrees'), await overviewOf(main)];
    for (const part of [PATIENT, ...PATIENT.split(' ')]) expect(JSON.stringify(answers)).not.toContain(part);
  });

  test('FR24 NFR6 AXI-3217 — a reading is kept with its date and reader version, without a line of the log, and nobody can change it', async () => {
    test.skip(!HAS_DOCKER, NO_DOCKER);
    const readings = rowsOf<{ id: string; reader_version: string; read_at: string; facts: unknown }>(`SELECT to_jsonb(r) FROM report_run_evidence_readings r WHERE delivery_id = '${main.delivery.id}' ORDER BY read_at`);
    expect(readings.length).toBeGreaterThan(0);
    for (const { reader_version, read_at } of readings) {
      expect(reader_version).not.toBe('');
      expect(new Date(read_at).getTime()).toBeLessThanOrEqual(Date.now() + 60_000);
    }
    for (const part of PATIENT.split(' ')) {
      expect(JSON.stringify(readings)).not.toContain(part);
      for (const service of ['organization-service', 'unit-host', 'gateway']) expect(logOfService(service).includes(part), `the log of ${service}`).toBe(false);
    }
    const [{ id }] = readings;
    for (const act of [`UPDATE report_run_evidence_readings SET reader_version = 'x' WHERE id = '${id}'`, `DELETE FROM report_run_evidence_readings WHERE id = '${id}'`, 'TRUNCATE report_run_evidence_readings']) expect(refusalOf(act)).toMatch(/not allowed/);
  });

  test('FR7 AXI-3218 — the database refuses an external run as verified, and evidence as the proof of anything else', async () => {
    test.skip(!HAS_DOCKER, NO_DOCKER);
    const [{ build }] = rowsOf<{ build: string }>(`SELECT jsonb_build_object('build', r.build_id) FROM report_chain_records r JOIN report_chain_builds b ON b.id = r.build_id WHERE b.run_id = '${main.run.id}' AND b.sealed_at IS NULL AND r.record_type = 'external_run' AND r.status = 'corroborated' LIMIT 1`);
    const add = (status: string, step: string, type: string) => `INSERT INTO report_chain_records (id, build_id, step, status, record_type, content) VALUES (gen_random_uuid()::text, '${build}', '${step}', '${status}', '${type}', '{}')`;
    expect(refusalOf(add('verified', 'run', 'external_run'))).toContain('report_chain_records_declared_is_never_verified');
    expect(refusalOf(add('corroborated', 'run', 'rule_run'))).toContain('report_chain_records_corroborated_is_external');
    expect(refusalOf(add('corroborated', 'run', 'external_run')), 'the same row with a right status is taken').toBe('');
  });

  test('AC12 EC17 NFR2 AXI-3218 AXI-3217 — a certificate and its version keep the evidence of their day, and the next version follows a change', async () => {
    const open = (await main.space.claims(main.run.id)).filter(({ status }) => status === 'mismatch').map(({ id }) => id);
    const before = stepOf(await passport('agrees'), 'run');
    const counted = (await overviewOf(main)).coverage;
    const { id } = await certify(main, open);
    const certificate = () => main.space.get<{ contentHash: string }>(`/certificates/${id}`);
    // The role changes before anybody reads the passports of the certified version again.
    await evidence.giveRole(filesOf('agrees')[0], 'other');
    await evidence.until('read');
    const [issued, frozen, figures] = [await certificate(), await passport('agrees'), await overviewOf(main)];
    expect(JSON.stringify(issued)).toContain(`"backedByEvidence":${counted.backedByEvidence}`);
    expect(figures.coverage).toEqual(counted);
    expect(figures.frozen).not.toBeNull();
    expect(stepOf(frozen, 'run'), 'read with the role the log had on the day of the certificate').toEqual(before);

    const document = await main.space.addReport(report());
    const next: Checked = { ...main, document, run: await main.space.verify(document.id, main.delivery.id) };
    expect(stepOf(await passportOf(next, SENTENCES.agrees), 'run').status, 'the next version').toBe('declared');
    expect(await passport('agrees')).toEqual(frozen);
    expect(await overviewOf(main)).toEqual(figures);
    expect((await certificate()).contentHash).toBe(issued.contentHash);

    await evidence.giveRole(filesOf('agrees')[0], 'evidence_log');
    await evidence.until('read');
    await refresh(next);
    expect(stepOf(await passportOf(next, SENTENCES.agrees), 'run').status).toBe('corroborated');
    expect(await passport('agrees')).toEqual(frozen);
  });

  test('AC12 FR21 AXI-3218 — a certificate issued before the fourth figure existed is still served as it was issued, without that figure', async ({}, info) => {
    test.skip(!HAS_DOCKER, NO_DOCKER);
    // The content of an earlier release is one without the figure; the row goes into the database, as no such release runs here.
    const [{ id }] = await main.space.get<Named[]>('/certificates');
    const { content } = await main.space.get<{ content: Certified }>(`/certificates/${id}`);
    const { inScope, provenToTable, provenEndToEnd, declared, incomplete } = content.passportCoverage;
    const oldId = randomUUID();
    const old = { ...content, certificateId: oldId, passportCoverage: { inScope, provenToTable, provenEndToEnd, declared, incomplete } };
    const contentHash = sha256(canonical(old));
    rowsOf(`INSERT INTO report_certificates (id, space_id, run_id, document_id, document_version, delivery_id, delivery_version, content, content_hash, validity_token, issued_by, issued_at)
      SELECT '${oldId}', space_id, run_id, document_id, document_version, delivery_id, delivery_version, '${canonical(old).replaceAll("'", "''")}'::jsonb, '${contentHash}', gen_random_uuid()::text, issued_by, issued_at
      FROM report_certificates WHERE id = '${id}' RETURNING jsonb_build_object('id', id)`);

    const served = await main.space.get<{ content: Certified; contentHash: string }>(`/certificates/${oldId}`);
    expect(served.content).toEqual(old);
    expect(served.contentHash).toBe(contentHash);
    const file = (of: string, format: string) => person.api.get(main.space.path(`/certificates/${of}/file?format=${format}`));
    expect(await (await file(oldId, 'json')).text(), 'the file can still be checked against its own hash').toBe(canonical({ content: old, contentHash }));
    const wordsOfCertificate = async (of: string) => {
      const path = info.outputPath(`${of}.pdf`);
      writeFileSync(path, await (await file(of, 'pdf')).body());
      return wordsOf(path);
    };
    expect(await wordsOfCertificate(id)).toMatch(/Backed by evidence.*The evidence was made outside Axiome and could have been edited before delivery\./);
    const printed = await wordsOfCertificate(oldId);
    expect(printed).toContain(contentHash);
    for (const figure of ['Proven end to end', 'Declared']) expect(printed).toContain(figure);
    expect(printed).not.toMatch(/backed by evidence/i);
  });

  test('AC9 EC16 AXI-3217 AXI-3219 — evidence that cannot be read leaves the tables readable and the run declared, and the card says so', async ({ page }) => {
    test.skip(!HAS_DOCKER, NO_DOCKER);
    test.setTimeout(480_000);
    const at = await checked('Reader away', oneRun(), report([SENTENCES.agrees]));
    const files = new Evidence(at.space, at.delivery.id);
    const step = async () => stepOf(await passportOf(at, SENTENCES.agrees), 'run');
    container('stop', 'unit-host');
    try {
      await files.giveRole('run.txt', 'evidence_log');
      await files.register('t_14_1_1_disposition.sas', CASES.agrees, ['run.txt', filesOf('agrees')[1]], DAY);
      await refresh(at);
      expect(await step()).toMatchObject({ status: 'declared', entries: [{ evidenceReview: { state: 'not_read', checks: [] } }] });
      await openCard(page, at, /^80\.8/);
      await expect(page.getByTestId('passport-step-run')).toContainText('The attached evidence has not been read yet, so nothing was checked.');

      await files.until('failed', 300_000);
      await refresh(at);
      expect(await step()).toMatchObject({ status: 'declared', entries: [{ evidenceReview: { state: 'failed' } }] });
      await openCardAgain(page, /^80\.8/);
      await expect(page.getByTestId('passport-step-run')).toContainText('The attached evidence could not be read, so nothing was checked.');
      const [table] = await at.space.tables(at.delivery.id);
      expect(table, 'the tables are read').toMatchObject({ sourceFile: CASES.agrees, status: 'parsed' });
      expect(statuses(await passportOf(at, SENTENCES.agrees)).cell).toBe('verified');
    } finally {
      container('start', 'unit-host');
    }
    await files.giveRole('run.txt', 'other');
    await files.giveRole('run.txt', 'evidence_log');
    await files.until('read', 240_000);
    await refresh(at);
    expect((await step()).status, 'read again when the reader is back').toBe('corroborated');
  });

  test('AC14 AXI-3221 — the macro run in SAS 9.4 M6 or later writes fingerprints equal to the SHA-256 of the files', () => {
    test.skip(true, 'needs a licensed SAS session: no SAS runs here, and a made-up log would prove nothing');
    expect(sha256('')).toBeTruthy();
  });
});
