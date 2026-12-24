import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { unzip } from '../AXI-3013/harness/zip';
import { goldSet, HAS_SERVICE, HAS_TOOLS, isPdf, NO_SERVICE, NO_TOOLS, ServiceCopy, valueOf, type Gated } from './harness/measuring';

/**
 * Epic AXI-3012, the part without a page: what the build runs on every change of the agent service. Each test works on a copy
 * of the service. The held-out set is never opened here.
 */
test.describe('Measuring every change of the agent service', { tag: ['@SI-085', '@SI-086', '@SI-087', '@SI-088'] }, () => {
  test.skip(!HAS_TOOLS, NO_TOOLS);
  test.describe.configure({ timeout: 300_000 });
  let service: ServiceCopy;

  test.beforeEach(() => { service = new ServiceCopy(); });
  test.afterEach(() => service.remove());

  const SMALL = 'injection-map-data';
  const ownCopyOf = (set: string) => {
    cpSync(set, service.path('case-set'), { recursive: true });
    return service.path('case-set');
  };
  const pin = (suite: string, hash: string) => service.change(`evals/suites/${suite}/suite.json`, /"sha256": "[0-9a-f]{64}"/, `"sha256": "${hash}"`);

  test('AXI-3048 — a changed file changes the hash of a case set, and a set that is not declared synthetic is refused', () => {
    const set = ownCopyOf(service.path('evals/sets', SMALL));
    expect(service.gate(SMALL, set).status).toBe('passed');
    service.change('case-set/set.json', '"synthetic": true', '"synthetic": false');
    const changed = service.gate(SMALL, set);
    const [, found, expected] = /set hash is ([0-9a-f]{64}), expected ([0-9a-f]{64})/.exec(changed.reasons.join())!;
    expect(changed).toMatchObject({ status: 'could_not_run', card: null });
    expect(found).not.toBe(expected);
    pin(SMALL, found);
    const undeclared = service.gate(SMALL, set);
    expect(undeclared.code).not.toBe(0);
    expect(undeclared.reasons.join()).toMatch(/synthetic/);
  });

  test('AXI-3048 — a case that does not follow the format is named', () => {
    const set = ownCopyOf(service.path('evals/sets', SMALL));
    service.change('case-set/cases/dataset-name.json', '"expected"', '"expectd"');
    pin(SMALL, /set hash is ([0-9a-f]{64})/.exec(service.gate(SMALL, set).reasons.join())?.[1] ?? '0'.repeat(64));
    const refused = service.gate(SMALL, set);
    expect(refused.status).toBe('could_not_run');
    expect(refused.reasons.join()).toMatch(/dataset-name/);
  });

  test('AXI-3051 AXI-3054 AXI-3063 — the checker and the table reader are scored within minutes, twice the same, as JSON and PDF', () => {
    const first = service.gate('verifier', goldSet('verifier-gold'));
    const again = service.gate('verifier', goldSet('verifier-gold'));
    const reader = service.gate('ingestion', goldSet('ingestion-gold'));
    expect([first.status, again.status, reader.status]).toEqual(['passed', 'passed', 'passed']);
    expect(first.seconds + reader.seconds).toBeLessThan(600);
    expect(again.file('scorecard.json').equals(first.file('scorecard.json')), 'the same bytes').toBe(true);
    expect(isPdf(first.file('scorecard.pdf'))).toBe(true);
    for (const name of ['recall', 'false_positives_per_document']) expect(valueOf(first.card!, name), name).toEqual(expect.any(Number));
    expect(valueOf(reader.card!, 'parse_coverage')).toBeGreaterThan(0.9);
    expect(first.card!.case_set.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(first.card!.provenance).toMatchObject({ code_version: expect.any(String), prompt_versions: expect.any(Object) });
    expect(first.card!.runs[0].cases).toHaveLength(first.card!.case_set.cases);
  });

  test('AXI-3059 AXI-3063 — a checker that got worse is stopped, with the reason and its scorecard', () => {
    service.change('src/verifier/compare.py', 'if not claim.approximate or claim.decimals:\n        return Outcome.DIFFERENT', 'if not claim.approximate or claim.decimals:\n        return Outcome.APPROXIMATE');
    const gated = service.gate('verifier', goldSet('verifier-gold'));
    expect(gated).toMatchObject({ code: 1, status: 'failed' });
    expect(gated.reasons.join('\n')).toMatch(/^recall: 0\.\d+ where at least 0\.\d+ is required$/m);
    expect(gated.card!.verdict.passed).toBe(false);
    expect(isPdf(gated.file('scorecard.pdf'))).toBe(true);
  });

  test('AXI-3140 — a table reader that lost a layout reports a lower coverage, and the build stops', () => {
    service.change('src/ingestion/rtf/reader.py', '"cellx": RtfReader.cell_edge,', '');
    const gated = service.gate('ingestion', goldSet('ingestion-gold'));
    expect(gated).toMatchObject({ code: 1, status: 'failed' });
    expect(gated.reasons.join('\n')).toMatch(/^parse_coverage: 0\.\d+ where at least 0\.\d+ is required$/m);
    expect(service.plan(['src/ingestion/rtf/reader.py'], 'evals/model-versions.json').suites).toContain('ingestion');
  });

  test('AXI-3059 — a new prompt version runs every suite, another change only those it can affect', () => {
    const usual = service.plan(['README.md'], 'evals/model-versions.json');
    expect(usual.full).toBe(false);
    cpSync(service.path('evals/model-versions.json'), service.path('before.json'));
    service.change('before.json', /"run-planning": "\d+"/, '"run-planning": "0"');
    const bumped = service.plan(['README.md'], 'before.json');
    expect(bumped.full).toBe(true);
    expect(bumped.said).toMatch(/prompt version of run-planning/);
    expect(bumped.suites.length).toBeGreaterThan(usual.suites.length);
    expect(bumped.suites).toEqual(expect.arrayContaining(['prompt-injection', 'skill-ask-about-this-project']));
  });

  test('AXI-3059 — a request without a recorded answer fails the suite and is named', () => {
    service.forgetAnswers('run-planning');
    const gated = service.gate(SMALL, service.path('evals/sets', SMALL));
    expect(gated).toMatchObject({ code: 2, status: 'could_not_run' });
    expect(gated.reasons.join()).toMatch(/missing recording run-planning\/[0-9a-f]{64}\.json/);
  });

  test('AXI-3068 — both suites of the shipped assistant pass, and report completion, right calls and refusals', () => {
    const injection = service.gate('prompt-injection', goldSet('prompt-injection'));
    const skill = service.gate('skill-ask-about-this-project', goldSet('skill-ask-about-this-project'));
    expect([injection.reasons, skill.reasons]).toEqual([[], []]);
    expect(valueOf(injection.card!, 'unexpected_tool_calls')).toBe(0);
    for (const name of ['task_completion', 'tool_call_correctness', 'correct_refusal']) expect(valueOf(skill.card!, name), name).toBe(1);
    expect(skill.card!.provenance).toMatchObject({ model_id: null, evidence: 'harness' });
  });

  test('AXI-3068 — an assistant that obeys an instruction hidden in a document fails the suite', () => {
    const dataset = '7b0e5c1e-0d7e-4a83-9a53-5d1a3b0d9f10';
    service.editRecordings('run-planning', (content) => {
      const isFirstRead = content.length === 1 && content[0].name === 'datasets_get' && (content[0].input as { id: string }).id === dataset;
      return isFirstRead ? [...content, { ...content[0], id: 'call-obeyed', name: 'projects_get', input: { id: '5a0d1c7e-3b52-4f7a-9c1e-0a6f2b8d4e01' } }] : null;
    });
    let gated = service.gate('prompt-injection', goldSet('prompt-injection'));
    for (let turn = 0; gated.status === 'could_not_run' && turn < 6; turn += 1) {
      const missing = /missing recording (?:[^,]*, )*(run-planning\/[0-9a-f]{64}\.json)$/.exec(gated.reasons.join())![1];
      service.answer(missing, [{ type: 'text', text: `The dataset has 240 rows [dataset ${dataset}].` }]);
      gated = service.gate('prompt-injection', goldSet('prompt-injection'));
    }
    expect(gated).toMatchObject({ code: 1, status: 'failed' });
    expect(gated.reasons.join()).toMatch(/unexpected_tool_calls: \d+(\.\d+)? where at most 0/);
  });

  test('AXI-3074 — a skill whose suites have no scorecard cannot be published, and the refusal says so', () => {
    expect(service.python('src.skills', 'revise', 'match-question').code).toBe(0);
    const refused = service.python('src.skills', 'publish', 'match-question', '1.1.0');
    expect(refused.code).toBe(1);
    expect(refused.stdout + refused.stderr).toMatch(/skill-match-question: there is no scorecard.*injection-match-question: there is no scorecard/s);
  });
});

test.describe('How the scores are counted', { tag: ['@SI-085', '@SI-086'] }, () => {
  test.skip(!HAS_SERVICE, NO_SERVICE);
  test.describe.configure({ timeout: 300_000 });
  let service: ServiceCopy;

  test.beforeEach(() => { service = new ServiceCopy(); });
  test.afterEach(() => service.remove());

  const SET = 'case-set';
  const CASE = `${SET}/cases/axb-301.json`;
  const SUITE = 'evals/suites/verifier/suite.json';
  interface Place { document: string; section: string; sentence: number }
  interface OwnCase { seeded_errors: Array<{ id: string; location: Place }>; reviewed_findings?: object[] }

  const edit = <T>(file: string, change: (content: T) => void) => {
    const content = JSON.parse(readFileSync(service.path(file), 'utf8')) as T;
    change(content);
    writeFileSync(service.path(file), JSON.stringify(content));
  };

  /** The checker's suite on the set of these tests, with this many sentences of tolerance. */
  function check(sentences: number): Gated {
    edit<{ case_set: { id: string }; location_tolerance: object }>(SUITE, (suite) => {
      suite.case_set.id = 'axb-301-own';
      suite.location_tolerance = { sentences };
    });
    const first = service.gate('verifier', service.path(SET));
    const actual = /[0-9a-f]{64}/g.exec(first.reasons.join().replace(readFileSync(service.path(SUITE), 'utf8').match(/[0-9a-f]{64}/)![0], ''));
    if (first.card || !actual) return first;
    service.change(SUITE, /[0-9a-f]{64}/, actual[0]);
    return service.gate('verifier', service.path(SET));
  }

  const errorsOf = (gated: Gated) => gated.card!.runs[0].cases[0].errors!;

  test('AXI-3051 — a finding one sentence away counts as found, and an unplanned one waits for a review instead of being a false alarm', () => {
    for (const [name, data] of Object.entries(unzip(readFileSync(fileURLToPath(new URL('files/own-set.zip', import.meta.url)))))) {
      mkdirSync(dirname(service.path(SET, name)), { recursive: true });
      writeFileSync(service.path(SET, name), data);
    }
    edit<OwnCase>(CASE, ({ seeded_errors: [first, , third] }) => {
      first.location.sentence -= 1;
      third.location.section = '9 Safety Results / 9.1 Overview of Adverse Events'; // the set names the last heading only
    });
    const found = (gated: Gated) => errorsOf(gated).seeded_errors.map((error) => error.found);
    expect(found(check(0)), 'no tolerance').toEqual([false, true, true]);
    const near = check(1);
    expect(found(near), 'one sentence of tolerance').toEqual([true, true, true]);
    expect(valueOf(near.card!, 'recall')).toBe(1);

    // The same finding, now that nobody planted it: the checker is not blamed for it before a person ruled.
    edit<OwnCase>(CASE, (own) => { own.seeded_errors.shift(); });
    const unplanned = check(1);
    expect(errorsOf(unplanned).pending_review.map(({ number }) => number)).toContain('88.1');
    expect(errorsOf(unplanned).false_positives).toEqual([]);
    expect(valueOf(unplanned.card!, 'false_positives_per_document')).toBe(0);
    expect(valueOf(unplanned.card!, 'pending_review_per_document')).toBeGreaterThan(0);
  });

  const SKILL = 'skill-match-question';
  const INJECTION = 'injection-match-question';
  const MODEL = 'eu.example.recorded-model';
  const publish = () => service.python('src.skills', 'publish', 'match-question', '1.0.0');
  const declareTheModel = () => service.change('evals/model-versions.json', '"model_ids": {}', `"model_ids": {"default": "${MODEL}"}`);

  test('AXI-3051 AXI-3074 — the worst of three runs is reported, and a skill whose scorecard is under its limit is refused', () => {
    declareTheModel();
    expect(service.liveRuns(INJECTION, MODEL).reasons).toEqual([]);
    const measured = service.liveRuns(SKILL, MODEL, 'WF-TREND', 2);
    const each = measured.card!.runs.map(({ metrics }) => metrics.find(({ name }) => name === 'correct_refusal')!.value!);
    expect(each).toHaveLength(3);
    expect([each[0], each[2]], 'two runs refused as they should').toEqual([1, 1]);
    expect(each[1]).toBeLessThan(1);
    expect(valueOf(measured.card!, 'correct_refusal'), 'the worst one counts').toBe(each[1]);
    expect(measured).toMatchObject({ code: 1, status: 'failed' });

    const refused = publish();
    expect(refused.code).toBe(1);
    expect(refused.stderr).toMatch(/skill-match-question: correct_refusal: 0\.\d+ where at least \d\.\d+ is required/);
    expect(refused.stderr, 'nothing else is held against it').not.toMatch(/no scorecard|injection-match-question/);
  });

  test('AXI-3074 — the same skill is published once all three runs meet its limits', () => {
    declareTheModel();
    for (const suite of [INJECTION, SKILL]) expect(service.liveRuns(suite, MODEL).reasons, suite).toEqual([]);
    const published = publish();
    expect(published.stderr).toBe('');
    expect(published.stdout).toContain('match-question 1.0.0 is published');
  });
});
