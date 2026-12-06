import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertExpectedN, deltaRunBody, linkDataset, queryDatasetRows, readDeltaValuesBySubject, runDeltaRule, unionDatasets, unlinkDataset } from './dataOperations';
import { StopRun } from './errors';
import { FakeCaller, scriptedResponder } from './testSupport';

// AXI-2904 rework (review round 2). Every scripted body below is the backend's own shape:
//  - preview `{queryId, columns, rows, stats, totalCount, offset, limit}` (cross-dataset.patterns.ts:177-185),
//    save `{queryId, status}` (cross-dataset.service.ts:292-307), materialize `{materializedDatasetId,
//    datasetId, datasetVersionId, rowCount}` (cross-dataset.patterns.ts:187-192);
//  - rules list `{data: [{id, title, status, runKind, runnable, operationId}]}` (front lib/api/rules.ts:167-175);
//  - snapshots `{data: [{id, datasetId, version, origin, ruleRunId, filters: []}]}` (schema.prisma:6242-6296);
//  - execute `{ruleRunId, status}` (rule-run.patterns.ts:991-993); run row `{id, status}` (schema.prisma:4230);
//  - query `{columns, rows, totalCount, offset, limit}` (dataset.patterns.ts:359-365).

// UT-STAGE-382 (round 2): linkDataset is the LEAD's (FR19); a 403 is EC3's named stop condition.
test('UT-STAGE-382: linkDataset posts as lead, accepts 201 and stops on 403 (EC3)', async () => {
  const ok = new FakeCaller(() => ({ status: 201, body: { id: 'link-1' } }));
  await linkDataset(ok, 'proj-1', 'dataset-1');
  assert.equal(ok.calls[0].actor, 'lead');
  assert.deepEqual(ok.calls[0].body, { datasetId: 'dataset-1' });
  const refused = new FakeCaller(() => ({ status: 403, body: undefined }));
  await assert.rejects(() => linkDataset(refused, 'proj-1', 'dataset-1'), StopRun);
});

const UNION_SCRIPT = [
  { match: 'query/preview', status: 201, body: { queryId: 'q-preview', columns: [], rows: [], stats: {}, totalCount: 160, offset: 0, limit: 1 } },
  { match: 'query/save', status: 201, body: { queryId: 'q1', status: 'draft' } },
  { match: 'query/q1/materialize', status: 201, body: { materializedDatasetId: 'm1', datasetId: 'pooled-1', datasetVersionId: 'pooled-1', rowCount: 160 } },
];

// UT-STAGE-383 (round 2): preview {datasetIds, mode}, save {querySpec{datasetVersionIds}}, materialize {name, outputStrategy}.
test('UT-STAGE-383: unionDatasets sends the DTO-declared bodies and returns the materialized datasetId', async () => {
  const caller = new FakeCaller(scriptedResponder(UNION_SCRIPT));
  const pooled = await unionDatasets(caller, { projectId: 'proj-1', datasetIds: ['a', 'b'], name: 'pooled' });
  assert.deepEqual(pooled, { datasetId: 'pooled-1', rowCount: 160 });
  assert.deepEqual(caller.calls[0].body, { datasetIds: ['a', 'b'], mode: 'union', limit: 1 });
  assert.deepEqual((caller.calls[1].body as { querySpec: { datasetVersionIds: string[] } }).querySpec.datasetVersionIds, ['a', 'b']);
  assert.deepEqual(caller.calls[2].body, { name: 'pooled', outputStrategy: 'all_columns' });
  assert.ok(caller.calls.every((call) => call.actor === 'lead'));
});

test('unionDatasets stops if materialize does not return a datasetId', async () => {
  const caller = new FakeCaller(scriptedResponder([UNION_SCRIPT[0], UNION_SCRIPT[1], { match: 'materialize', status: 201, body: { rowCount: 0 } }]));
  await assert.rejects(() => unionDatasets(caller, { projectId: 'p', datasetIds: ['a'], name: 'pooled' }), StopRun);
});

const DELTA_REQ = { workspaceId: 'ws', projectId: 'p', datasetId: 'd', measurement: 'homa_ir', referentTimepoint: 'baseline', comparedTimepoint: 'week8' };

// UT-STAGE-384 (round 2): the annotate-mode Delta body the analysis page sends (ProjectViewAnalysisDetail.tsx:731-763).
test('UT-STAGE-384: deltaRunBody is a DELTA difference run in annotate mode on the baseline referent', () => {
  const body = deltaRunBody(DELTA_REQ, 'rule-delta', { viewAnalysisId: 'va-d', snapshotId: 'snap-d' });
  assert.equal(body.ruleId, 'rule-delta');
  assert.equal(body.runKind, 'DELTA');
  assert.equal(body.formula, 'difference');
  assert.equal(body.outputMode, 'annotate');
  assert.deepEqual(body.ordering, { levelFrom: 'baseline', levelTo: 'week8' });
  assert.deepEqual(body.pivot, { valueColumn: 'homa_ir', valueColumns: ['homa_ir'] });
  assert.equal(body.snapshotId, 'snap-d');
  assert.equal(body.operationId, undefined, 'derive.subject_delta is not a submittable operation');
});

const DELTA_SCRIPT = [
  { match: '/api/v1/rules?search=Delta', status: 200, body: { data: [{ id: 'rule-delta', title: 'Delta', status: 'published', runKind: 'DELTA', runnable: true, operationId: 'delta.difference' }] } },
  { match: 'datasetId=d&origin=auto_default', status: 200, body: { data: [{ id: 'va-d' }], meta: {} } },
  { match: 'va-d/snapshots', status: 200, body: { data: [{ id: 'snap-d', datasetId: 'd', version: 1, origin: 'filter', ruleRunId: null, filters: [] }], meta: {} } },
  { match: '/api/v1/rule-runs', status: 201, body: { ruleRunId: 'rr-1', status: 'QUEUED' } },
  { match: '/api/v1/rule-runs/rr-1', status: 200, body: { id: 'rr-1', status: 'SUCCEEDED' } },
  {
    match: 'va-d/snapshots',
    status: 200,
    body: { data: [{ id: 'snap-r', datasetId: 'delta-out', version: 2, origin: 'rule_derived', ruleRunId: 'rr-1', filters: [] }, { id: 'snap-d', datasetId: 'd', version: 1, origin: 'filter', ruleRunId: null, filters: [] }], meta: {} },
  },
];

// UT-STAGE-424: runDeltaRule submits as lead, waits for SUCCEEDED and reads the result dataset off the rule_derived snapshot.
test('UT-STAGE-424: runDeltaRule returns the run id and the rule-derived snapshot dataset', async () => {
  const caller = new FakeCaller(scriptedResponder(DELTA_SCRIPT));
  const outcome = await runDeltaRule(caller, DELTA_REQ);
  assert.deepEqual(outcome, { runId: 'rr-1', outputDatasetId: 'delta-out' });
  assert.equal(caller.calls[3].actor, 'lead');
  assert.equal((caller.calls[3].body as { ruleId: string }).ruleId, 'rule-delta');
});

// UT-STAGE-425: a FAILED Delta run stops the run with the server's status message.
test('UT-STAGE-425: runDeltaRule stops on a FAILED run', async () => {
  const failed = [...DELTA_SCRIPT.slice(0, 4), { match: '/api/v1/rule-runs/rr-1', status: 200, body: { id: 'rr-1', status: 'FAILED', statusMessage: 'pairing axis unbound' } }];
  const error = await runDeltaRule(new FakeCaller(scriptedResponder(failed)), DELTA_REQ).catch((e) => e);
  assert.ok(error instanceof StopRun);
  assert.match(error.message, /pairing axis unbound/);
});

// UT-STAGE-385: assertExpectedN never filters silently (EC9) — it throws naming both values.
test('UT-STAGE-385: assertExpectedN stops on an n mismatch, naming expected and served', () => {
  assert.throws(() => assertExpectedN('Q1', 80, 79), StopRun);
  assert.doesNotThrow(() => assertExpectedN('Q1', 80, 80));
});

const QUERY_OK = {
  columns: [{ name: 'subject_id', type: 'string' }, { name: 'delta_homa_ir', type: 'number' }],
  rows: [
    { subject_id: 'KRK-001', timepoint: 'week8', delta_homa_ir: -0.21 },
    { subject_id: 'KRK-002', timepoint: 'week8', delta_homa_ir: 4.0 },
  ],
  totalCount: 2,
  offset: 0,
  limit: 1000,
};

// UT-STAGE-403 (round 2): the query body carries a FLAT filters array with the bio-compute `eq` token.
test('UT-STAGE-403: readDeltaValuesBySubject sends flat {column, operator: eq, value} filters and reads delta_homa_ir', async () => {
  const caller = new FakeCaller(() => ({ status: 200, body: QUERY_OK }));
  const bySubject = await readDeltaValuesBySubject(caller, 'ws', 'd-delta');
  assert.deepEqual(bySubject, { 'KRK-001': -0.21, 'KRK-002': 4.0 });
  assert.equal(caller.calls[0].path, '/api/v1/workspaces/ws/datasets/d-delta/query');
  assert.deepEqual((caller.calls[0].body as { filters: unknown }).filters, [{ column: 'timepoint', operator: 'eq', value: 'week8' }]);
});

// UT-STAGE-404: a row missing the delta column reads undefined — never coerced to 0 (EC9/FR28).
test('UT-STAGE-404: readDeltaValuesBySubject never defaults a missing delta column', async () => {
  const caller = new FakeCaller(() => ({ status: 200, body: { ...QUERY_OK, rows: [{ subject_id: 'KRK-003', timepoint: 'week8' }], totalCount: 1 } }));
  const bySubject = await readDeltaValuesBySubject(caller, 'ws', 'd-delta');
  assert.equal(bySubject['KRK-003'], undefined);
  assert.ok('KRK-003' in bySubject);
});

// UT-STAGE-426: a page holding fewer rows than totalCount stops — never compared on a truncated subset.
test('UT-STAGE-426: readDeltaValuesBySubject stops when totalCount exceeds the rows served', async () => {
  const caller = new FakeCaller(() => ({ status: 200, body: { ...QUERY_OK, totalCount: 80 } }));
  await assert.rejects(() => readDeltaValuesBySubject(caller, 'ws', 'd-delta'), StopRun);
});

// UT-STAGE-427: "No ready ingestion" (datasets.service.ts:1004-1006) is polled; a 400 of another kind stops at once.
test('UT-STAGE-427: queryDatasetRows polls a not-yet-ingested result, stops on any other 400', async () => {
  let n = 0;
  const later = new FakeCaller(() => (++n < 2 ? { status: 400, body: { message: 'No ready ingestion with parquet data found for this dataset' } } : { status: 200, body: QUERY_OK }));
  const body = await queryDatasetRows(later, 'ws', 'd-delta', [], 1, 5000, 1);
  assert.equal(body.totalCount, 2);
  assert.equal(later.calls.length, 2);
  const other = new FakeCaller(() => ({ status: 400, body: { message: 'filters[0] must be an object' } }));
  await assert.rejects(() => queryDatasetRows(other, 'ws', 'd-delta', [], 1, 5000, 1), StopRun);
  assert.equal(other.calls.length, 1);
});

// UT-STAGE-495 (round 3): unlinkDataset is the lead's DELETE of the project link (projects.controller.ts:443-468, 204); anything else stops.
test('UT-STAGE-495: unlinkDataset sends DELETE .../datasets/:d as lead, accepts 204 and stops otherwise', async () => {
  const ok = new FakeCaller(() => ({ status: 204, body: undefined }));
  await unlinkDataset(ok, 'p-1', 'd-1');
  assert.deepEqual(ok.calls, [{ actor: 'lead', method: 'DELETE', path: '/api/v1/projects/p-1/datasets/d-1', body: undefined }]);
  await assert.rejects(() => unlinkDataset(new FakeCaller(() => ({ status: 404, body: undefined })), 'p-1', 'd-1'), StopRun);
});
