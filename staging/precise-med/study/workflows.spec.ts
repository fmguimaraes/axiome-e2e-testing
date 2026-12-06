import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StopRun } from './errors';
import { applyWorkflowToDataset, ensureWeek8Snapshot, isWeek8Snapshot, launchAppliedWorkflow, saveAsWorkflow } from './workflows';
import { FakeCaller, scriptedResponder } from './testSupport';

// AXI-2904 rework (review round 2). Bodies are the backend's: POST /workflows `{ok: true, templateId} |
// {ok: false, reasons}`; apply-workflow `{ok: true, ..., launch} | {ok: false, code, message, misses}`
// (workflow-apply.ts:75-76); wizard launch `{ok: true, runId, viewAnalysisId} | {ok: false, code, messages}`
// (libs/contracts/src/guided-analysis/wizard-run.ts:305-330); snapshots carry `filters` as an ARRAY of
// `{column, operator, value}` (dto/create-snapshot.dto.ts:6-56, schema.prisma:6253).

// UT-STAGE-392: saveAsWorkflow posts an evidence-kind source and returns the new templateId; ok:false stops blocked.
test('UT-STAGE-392: saveAsWorkflow saves from the evidence id, returns the templateId, stops on ok:false', async () => {
  const caller = new FakeCaller(() => ({ status: 201, body: { ok: true, templateId: 'T6' } }));
  const id = await saveAsWorkflow(caller, 'evidence-1', 'PRECISE-MED tertile x valproate stratification');
  assert.equal(id, 'T6');
  const body = caller.calls[0].body as { source: { kind: string; id: string } };
  assert.deepEqual(body.source, { kind: 'evidence', id: 'evidence-1' });
  const refused = new FakeCaller(() => ({ status: 201, body: { ok: false, reasons: ['not_saveable'] } }));
  const error = await saveAsWorkflow(refused, 'evidence-1', 'x').catch((e) => e);
  assert.ok(error instanceof StopRun);
  assert.equal(error.exitCode, 3);
});

const LAUNCH = { projectId: 'p', templateId: 'T6', datasetId: 'd1', answers: [] };

// UT-STAGE-393 (round 2): a must-contain refusal (EC17) stops blocked (exit 3); ok:true returns the prefilled `launch`.
test('UT-STAGE-393: applyWorkflowToDataset stops blocked on EC17 refusal, returns `launch` on ok: true', async () => {
  const refused = new FakeCaller(() => ({ status: 200, body: { ok: false, code: 'must_contain_unmet', message: 'missing column', misses: ['valproate'] } }));
  const error = await applyWorkflowToDataset(refused, 'p', 'T6', 'd1').catch((e) => e);
  assert.ok(error instanceof StopRun);
  assert.equal(error.exitCode, 3);
  assert.match(error.message, /valproate/);
  const ok = new FakeCaller(() => ({ status: 200, body: { ok: true, launch: LAUNCH } }));
  assert.deepEqual(await applyWorkflowToDataset(ok, 'p', 'T6', 'd1'), LAUNCH);
  const noLaunch = new FakeCaller(() => ({ status: 200, body: { ok: true, launch: null } }));
  const missing = await applyWorkflowToDataset(noLaunch, 'p', 'T6', 'd1').catch((e) => e);
  assert.ok(missing instanceof StopRun);
  assert.equal(missing.exitCode, 1);
});

// UT-STAGE-436: launchAppliedWorkflow sends the prefilled launch unchanged; ok:false stops blocked.
test('UT-STAGE-436: launchAppliedWorkflow posts the launch request unchanged and returns the runId', async () => {
  const caller = new FakeCaller(() => ({ status: 200, body: { ok: true, runId: 'run-9', viewAnalysisId: 'va-9' } }));
  assert.equal(await launchAppliedWorkflow(caller, LAUNCH), 'run-9');
  assert.equal(caller.calls[0].path, '/api/v1/guided-analysis/wizard-runs');
  assert.deepEqual(caller.calls[0].body, LAUNCH);
  const refused = new FakeCaller(() => ({ status: 200, body: { ok: false, code: 'invalid', messages: ['x'] } }));
  const error = await launchAppliedWorkflow(refused, LAUNCH).catch((e) => e);
  assert.ok(error instanceof StopRun);
  assert.equal(error.exitCode, 3);
});

const WEEK8 = { column: 'timepoint', operator: 'eq', value: 'week8' };

// UT-STAGE-394 (round 2): ensureWeek8Snapshot reuses an existing array-filtered week8 snapshot (NFR6).
test('UT-STAGE-394: ensureWeek8Snapshot reuses an existing week8 snapshot', async () => {
  const caller = new FakeCaller(() => ({ status: 200, body: { data: [{ id: 'snap-1', version: 2, origin: 'filter', filters: [WEEK8] }], meta: {} } }));
  const snap = await ensureWeek8Snapshot(caller, 'va-1');
  assert.deepEqual(snap, { id: 'snap-1', version: 2 });
  assert.equal(caller.calls.length, 1);
});

// UT-STAGE-395 (round 2): lists with page=1 (EC12), then creates on POST /view-analyses/snapshots with an array filter.
test('UT-STAGE-395: ensureWeek8Snapshot lists with page=1, then posts {viewAnalysisId, filters: [week8]}', async () => {
  const caller = new FakeCaller(
    scriptedResponder([
      { match: 'va-1/snapshots?page=1', status: 200, body: { data: [{ id: 'base', version: 1, origin: 'filter', filters: [] }], meta: {} } },
      { match: '/api/v1/view-analyses/snapshots', status: 201, body: { id: 'snap-2', version: 2 } },
    ]),
  );
  const snap = await ensureWeek8Snapshot(caller, 'va-1');
  assert.deepEqual(snap, { id: 'snap-2', version: 2 });
  assert.equal(caller.calls[1].path, '/api/v1/view-analyses/snapshots');
  assert.deepEqual(caller.calls[1].body, { viewAnalysisId: 'va-1', filters: [WEEK8] });
});

// UT-STAGE-437: isWeek8Snapshot — only exactly [timepoint eq week8], never the round-1 object shape or a rule_derived row.
test('UT-STAGE-437: isWeek8Snapshot matches exactly one timepoint eq week8 filter', () => {
  assert.equal(isWeek8Snapshot({ origin: 'filter', filters: [WEEK8] }), true);
  assert.equal(isWeek8Snapshot({ origin: 'filter', filters: { timepoint: 'week8' } }), false);
  assert.equal(isWeek8Snapshot({ origin: 'rule_derived', filters: [WEEK8] }), false);
  assert.equal(isWeek8Snapshot({ origin: 'filter', filters: [WEEK8, { column: 'site_code', operator: 'eq', value: 'KRK' }] }), false);
  assert.equal(isWeek8Snapshot({ origin: 'filter', filters: [] }), false);
});
