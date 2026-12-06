import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StopRun } from './errors';
import { assertVerdict, launchQuestion, readAnalysisEvidence, readResultPage, verdictsSettled, waitForVerdicts, type SapQuestionVerdictView } from './launch';
import { FakeCaller } from './testSupport';

// AXI-2904 rework (review round 2). Verdict bodies are `GetSapQuestionVerdictsResponse`
// (axiome-back/libs/contracts/src/sap/sap-question-verdicts.contract.ts:56-84); evidence lists are the
// `{data: [{id, currentVersion: {versionNumber}}], meta}` envelope of GET /view-analyses/:id/evidences
// (view-analyses.controller.ts:444, schema.prisma EvidenceVersion.versionNumber).

const CTX = { projectId: 'p', sapId: 's', sapVersionId: 'v' };

const view = (questionId: string, state: string, verdict: string): SapQuestionVerdictView => ({ questionId, state, verdict, viewAnalysisId: state === 'finished' ? `va-${questionId}` : null, governedRunId: null, mainPValue: null });

// UT-STAGE-389: launchQuestion returns the one launched run's id; a non-empty `refused` stops it.
test('UT-STAGE-389: launchQuestion returns the launched runId, stops when refused', async () => {
  const ok = new FakeCaller(() => ({ status: 201, body: { launched: [{ runId: 'run-1' }], refused: [] } }));
  assert.equal(await launchQuestion(ok, CTX, 'q1'), 'run-1');
  const refused = new FakeCaller(() => ({ status: 201, body: { launched: [], refused: [{ reason: 'x' }] } }));
  await assert.rejects(() => launchQuestion(refused, CTX, 'q1'), StopRun);
});

// UT-STAGE-433: waitForVerdicts returns the SAP question views once every one is finished with a settled verdict.
test('UT-STAGE-433: waitForVerdicts returns the question views once settled, fails fast on a failed question', async () => {
  let n = 0;
  const caller = new FakeCaller(() => {
    n += 1;
    return { status: 200, body: { sapVersionId: 'v', familyVerdicts: n < 2 ? 'pending' : 'computed', questions: [view('q1', n < 2 ? 'running' : 'finished', n < 2 ? 'pending' : 'met')] } };
  });
  const views = await waitForVerdicts(caller, CTX, 1, 5000, 1);
  assert.equal(views[0].verdict, 'met');
  assert.equal(caller.calls[0].path, '/api/v1/projects/p/saps/s/versions/v/verdicts');
  const failing = new FakeCaller(() => ({ status: 200, body: { sapVersionId: 'v', familyVerdicts: 'pending', questions: [view('q1', 'failed', 'failed_to_run')] } }));
  await assert.rejects(() => waitForVerdicts(failing, CTX, 1, 5000, 1));
});

// UT-STAGE-434: verdictsSettled — wrong count, an unfinished question, a pending verdict or pending family verdicts are not settled.
test('UT-STAGE-434: verdictsSettled needs every question finished and no pending verdict', () => {
  const done = { familyVerdicts: 'computed', questions: [view('q1', 'finished', 'met'), view('q4', 'finished', 'not_tested')] };
  assert.equal(verdictsSettled(done, 2), true);
  assert.equal(verdictsSettled(done, 3), false);
  assert.equal(verdictsSettled({ ...done, familyVerdicts: 'pending' }, 2), false);
  assert.equal(verdictsSettled({ familyVerdicts: 'computed', questions: [view('q1', 'finished', 'pending'), view('q4', 'finished', 'met')] }, 2), false);
  assert.equal(verdictsSettled(undefined, 0), false);
});

// UT-STAGE-390: readResultPage always requests page=1 (EC12) and settles once ready.
test('UT-STAGE-390: readResultPage always requests page=1 and settles once ready', async () => {
  const caller = new FakeCaller(() => ({ status: 200, body: { state: 'ready', analysisId: 'va-1', results: [] } }));
  const outcome = await readResultPage(caller, 'p', 'run-1', 5000, 1);
  assert.equal(caller.calls[0].path.endsWith('page=1'), true);
  assert.equal(outcome.value.body?.state, 'ready');
});

// UT-STAGE-391 (round 2): assertVerdict reads the question's PLAN verdict by question id (FR24: Q1 met, Q4 not_tested).
test('UT-STAGE-391: assertVerdict matches the plan verdict of the named question only', () => {
  const verdicts = [view('q1', 'finished', 'not_met'), view('q4', 'finished', 'not_tested')];
  assert.throws(() => assertVerdict('Q1', 'met', 'q1', verdicts), StopRun);
  assert.doesNotThrow(() => assertVerdict('Q4', 'not_tested', 'q4', verdicts));
  assert.throws(() => assertVerdict('Q4', 'not_tested', 'q-other', verdicts), StopRun);
  assert.throws(() => assertVerdict('Q4', 'not_tested', undefined, verdicts), StopRun);
});

// UT-STAGE-435: readAnalysisEvidence reads the first evidence id + currentVersion.versionNumber; none reads null.
test('UT-STAGE-435: readAnalysisEvidence returns the first evidence and its version, null when none', async () => {
  const caller = new FakeCaller(() => ({ status: 200, body: { data: [{ id: 'ev-1', currentVersion: { versionNumber: 2 } }, { id: 'ev-2', currentVersion: { versionNumber: 1 } }], meta: {} } }));
  assert.deepEqual(await readAnalysisEvidence(caller, 'va-1'), { id: 'ev-1', version: 2 });
  assert.equal(caller.calls[0].path, '/api/v1/view-analyses/va-1/evidences?page=1&limit=100');
  const none = new FakeCaller(() => ({ status: 200, body: { data: [], meta: {} } }));
  assert.equal(await readAnalysisEvidence(none, 'va-1'), null);
  const refused = new FakeCaller(() => ({ status: 403, body: undefined }));
  await assert.rejects(() => readAnalysisEvidence(refused, 'va-1'), StopRun);
});
