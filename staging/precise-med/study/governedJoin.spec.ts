import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StopRun } from './errors';
import { joinRefusalOf, joinRunBody, normalizeProject, PARTNER_COLUMNS, resolveBaselineSnapshotId, runGovernedJoin, verifyJoinResultShape, waitForResolution } from './governedJoin';
import { pickBaselineSnapshot } from './ruleRuns';
import { FakeCaller, scriptedResponder } from './testSupport';

// AXI-2904 rework (review round 2). Scripted bodies are the backend's shapes: rules list
// (front lib/api/rules.ts:167-175), `{data, meta}` view-analyses/snapshots envelopes with
// `filters: []` (schema.prisma:6253), execute `{ruleRunId, status}` (rule-run.patterns.ts:991-993),
// run row `{id, status, summaryJson}` with a join refusal under `summaryJson.join.verdict`
// (rule-runs.service.ts:5524-5530).

const JOIN_RULE = { match: '/api/v1/rules?search=join', status: 200, body: { data: [{ id: 'rule-join', status: 'published', runKind: 'JOIN', runnable: true, operationId: 'join.attach' }] } };

/** Two GETs per dataset (its auto_default analysis, then that analysis' snapshots). */
function baselineScript(datasetIds: readonly string[]) {
  return datasetIds.flatMap((id) => [
    { match: `datasetId=${id}&origin=auto_default`, status: 200, body: { data: [{ id: `va-${id}` }], meta: {} } },
    { match: `va-${id}/snapshots`, status: 200, body: { data: [{ id: `snap-${id}`, datasetId: id, version: 1, origin: 'filter', ruleRunId: null, filters: [] }], meta: {} } },
  ]);
}

const REQ = { workspaceId: 'ws', projectId: 'p', anchorDatasetId: 'pooled-delta', partnerDatasetIds: ['metabolomics', 'mrs', 'pgx'], key: ['subject_id', 'timepoint'] };

// UT-STAGE-386 (round 2): join.attach body — ruleId, JOIN kind, snapshot referents, the operation's snake_case params.
test('UT-STAGE-386: joinRunBody carries ruleId, runKind JOIN, snapshot referents and the declared snake_case params', () => {
  const body = joinRunBody(REQ, 'rule-join', { viewAnalysisId: 'va-a', snapshotId: 'snap-a' }, ['snap-m', 'snap-r', 'snap-g']) as {
    ruleId: string; runKind: string; operationId: string; snapshotId: string; viewAnalysisId: string;
    referentSources: Array<{ snapshotId: string; key: string[]; datasetId?: string }>; operationParams: Record<string, unknown>;
  };
  assert.equal(body.ruleId, 'rule-join');
  assert.equal(body.runKind, 'JOIN');
  assert.equal(body.operationId, 'join.attach');
  assert.equal(body.snapshotId, 'snap-a');
  assert.equal(body.referentSources[0].snapshotId, 'snap-a');
  assert.equal(body.referentSources.length, 4);
  assert.ok(body.referentSources.every((s) => s.datasetId === undefined));
  assert.deepEqual(body.operationParams, { output_grain: 'subject_visit', join_cardinality: 'one_to_one', unmatched_row_policy: 'null_fill' });
});

// UT-STAGE-428: runGovernedJoin submits as lead, waits for SUCCEEDED and returns the joined dataset off its rule_derived snapshot.
test('UT-STAGE-428: runGovernedJoin returns the run id and the joined dataset', async () => {
  const caller = new FakeCaller(
    scriptedResponder([
      JOIN_RULE,
      ...baselineScript(['pooled-delta', 'metabolomics', 'mrs', 'pgx']),
      { match: '/api/v1/rule-runs', status: 201, body: { ruleRunId: 'jr-1', status: 'QUEUED' } },
      { match: '/api/v1/rule-runs/jr-1', status: 200, body: { id: 'jr-1', status: 'SUCCEEDED', summaryJson: { join: { verdict: 'joined' } } } },
      { match: 'va-pooled-delta/snapshots', status: 200, body: { data: [{ id: 'snap-j', datasetId: 'joined-1', version: 2, origin: 'rule_derived', ruleRunId: 'jr-1', filters: [] }] } },
    ]),
  );
  assert.deepEqual(await runGovernedJoin(caller, REQ), { runId: 'jr-1', outputDatasetId: 'joined-1' });
  const submit = caller.calls.find((call) => call.method === 'POST')!;
  assert.equal(submit.actor, 'lead');
});

// UT-STAGE-387 (round 2): a join refusal is the run's OUTPUT (verdict blocked) — it stops the run (EC10, exit 3).
test('UT-STAGE-387: runGovernedJoin stops blocked when the SUCCEEDED run carries a blocked join verdict (EC10)', async () => {
  const caller = new FakeCaller(
    scriptedResponder([
      JOIN_RULE,
      ...baselineScript(['a']),
      { match: '/api/v1/rule-runs', status: 201, body: { ruleRunId: 'jr-2', status: 'QUEUED' } },
      { match: '/api/v1/rule-runs/jr-2', status: 200, body: { id: 'jr-2', status: 'SUCCEEDED', summaryJson: { join: { verdict: 'blocked', reasons: ['join_sources_unique_on_key'] } } } },
    ]),
  );
  const error = await runGovernedJoin(caller, { ...REQ, anchorDatasetId: 'a', partnerDatasetIds: [] }).catch((e) => e);
  assert.ok(error instanceof StopRun);
  assert.equal(error.exitCode, 3);
  assert.match(error.message, /join_sources_unique_on_key/);
});

test('joinRefusalOf reads nothing on a joined run', () => {
  assert.equal(joinRefusalOf({ id: 'x', status: 'SUCCEEDED', summaryJson: { join: { verdict: 'joined' } } }), null);
});

// UT-STAGE-402: a dataset never linked to the project (no auto_default analysis) stops the run naming it.
test('UT-STAGE-402: resolveBaselineSnapshotId stops when the dataset has no view-analysis in this project', async () => {
  const caller = new FakeCaller(scriptedResponder([{ match: 'datasetId=orphan', status: 200, body: { data: [], meta: {} } }]));
  const error = await resolveBaselineSnapshotId(caller, 'p', 'orphan').catch((e) => e);
  assert.ok(error instanceof StopRun);
  assert.match(error.message, /orphan/);
  assert.match(error.message, /linked/);
});

// UT-STAGE-429: the baseline is the v1 snapshot with filters [] (the column's default) — never the newest row, never a rule_derived one.
test('UT-STAGE-429: pickBaselineSnapshot takes the v1 filters:[] snapshot, not the newest or a rule-derived one', () => {
  const listed = [
    { id: 'newest', version: 3, origin: 'filter', filters: [{ column: 'timepoint', operator: 'eq', value: 'week8' }] },
    { id: 'derived', version: 1, origin: 'rule_derived', filters: [] },
    { id: 'baseline', version: 1, origin: 'filter', filters: [] },
  ];
  assert.equal(pickBaselineSnapshot(listed)?.id, 'baseline');
  assert.equal(pickBaselineSnapshot([listed[0]]), undefined);
});

// UT-STAGE-388: verifyJoinResultShape checks row count AND every partner column present (FR23).
test('UT-STAGE-388: verifyJoinResultShape stops on a wrong row count or a missing column', () => {
  assert.throws(() => verifyJoinResultShape(160, 159, PARTNER_COLUMNS, [...PARTNER_COLUMNS]), StopRun);
  assert.throws(() => verifyJoinResultShape(160, 160, PARTNER_COLUMNS, PARTNER_COLUMNS.slice(1)), StopRun);
  assert.doesNotThrow(() => verifyJoinResultShape(160, 160, PARTNER_COLUMNS, ['subject_id', 'timepoint', ...PARTNER_COLUMNS]));
});

test('normalizeProject accepts 200 or 201 as lead', async () => {
  const caller = new FakeCaller(() => ({ status: 200, body: undefined }));
  await normalizeProject(caller, 'p');
  assert.equal(caller.calls[0].actor, 'lead');
});

test('waitForResolution settles once every question resolves (FR23: within the poll window)', async () => {
  let n = 0;
  const caller = new FakeCaller(() => {
    n += 1;
    const kind = n < 2 ? 'ambiguous' : 'resolved';
    return { status: 200, body: { questions: [{ resolution: { kind } }] } };
  });
  const outcome = await waitForResolution(caller, 'p', 's', 'v', 5000, 1);
  assert.equal(n, 2);
  assert.ok(outcome.value);
});
