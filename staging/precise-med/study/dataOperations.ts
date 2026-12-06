/**
 * AXI-2904 (FR19, FR22, EC3, EC9). Links the two rung-2 consortium copies into a project, unions them
 * with the Data Explorer, and runs the Delta rule (annotate mode) on the pooled dataset and on each
 * centre copy. Every call is the LEAD's (FR19: "lead for ... data operations"); the investigator is
 * refused on these routes anyway (`InvestigatorDenyGuard`, see below).
 *
 * AXI-2904 rework (review round 2 — "request body shaped against a contract the route rejects").
 * Every body and every response field below is derived from the backend source:
 *
 *  - Link: `POST /api/v1/projects/:p/datasets` `{datasetId}` (`apps/gateway/src/proxy/projects.controller.ts:417-440`,
 *    `LinkDatasetBodyDto`); idempotent — an existing link is returned (`projects.service.ts` `linkDataset`).
 *  - Union (`apps/gateway/src/proxy/cross-dataset.controller.ts:56` — `InvestigatorDenyGuard` on the class):
 *    `query/preview` body `CrossDatasetPreviewDto {datasetIds, mode}` (`dto/cross-dataset*.dto.ts`), response
 *    `{queryId, totalCount, ...}` (`libs/contracts/src/cross-dataset/cross-dataset.patterns.ts:177-185`);
 *    `query/save` body `{querySpec: QuerySpec}` — `QuerySpec = {projectId, datasetVersionIds, mode, filters,
 *    limit, offset}` (`cross-dataset.patterns.ts:46-56`), response `{queryId, status}`
 *    (`cross-dataset.service.ts:292-307`); `query/:queryId/materialize` body `CrossDatasetMaterializeDto
 *    {name, outputStrategy}` (both required), response `{materializedDatasetId, datasetId,
 *    datasetVersionId, rowCount}` (`cross-dataset.patterns.ts:187-192`, `cross-dataset.service.ts:282-287`).
 *    None of these POSTs declares `@HttpCode`, so Nest answers 201; 200 is also accepted.
 *  - Delta rule: `POST /api/v1/rule-runs` as the analysis page sends it
 *    (`axiome-front/src/pages/ProjectViewAnalysisDetail.tsx:731-763`; e2e precedent
 *    `tests/AXI-1400/harness/runAndAssert.ts:49-69` + `operationMatrix.ts:159`): `ruleId` of the system
 *    `delta.difference` carrier, `runKind: 'DELTA'`, `formula: 'difference'`, `outputMode: 'annotate'`,
 *    `ordering: {levelFrom, levelTo}`, `pivot: {valueColumn, valueColumns}`, `snapshotId`, `viewAnalysisId`,
 *    `scope` — every field declared on `RuleRunSubmissionDto` (`dto/execute-rule-run.dto.ts:58-210`).
 *    `derive.subject_delta` (the round-1 body) is a guided-plan node outside `OPERATION_REGISTRY`
 *    (`kernel/delta-operation.ts:1-10`) and was never submittable here. In annotate mode the output
 *    column is `delta_{measurement}` on the `levelTo` row (`kernel/operation-registry.ts:541-545`), i.e.
 *    `delta_homa_ir` on the week-8 row for measurement `homa_ir` (FR4).
 *  - Delta values: `POST /api/v1/workspaces/:ws/datasets/:id/query` (`datasets.controller.ts:459-477`).
 *    `filters` is a FLAT ARRAY of `{column, operator, value}` (`assertQueryFiltersWellFormed`,
 *    `datasets.controller.ts:92-112`; `QueryFilterCondition`, `libs/contracts/src/dataset/dataset.patterns.ts:306-310`);
 *    the equality token is `eq` — the bio-compute DuckDB builder's vocabulary
 *    (`axiome-bio-compute/src/api/filter_where.py:112-126`; an unknown operator is silently DROPPED,
 *    `filter_where.py:129-137`, so the token matters). Response `QueryDataResponse {columns, rows,
 *    totalCount, offset, limit}` (`dataset.patterns.ts:359-365`, mapped in `datasets.service.ts:1049-1056`).
 *    A result dataset whose ingestion is not ready yet answers 400 "No ready ingestion"
 *    (`datasets.service.ts:1004-1006`) — polled, never treated as an empty result.
 */
import { pollUntil } from '../../../tests/AXI-2598/harness/poll';
import { stopMismatch } from './errors';
import { resolveBaselineReferent, resolveOperationRuleId, resultRunIds, submitRuleRun, waitForResultDatasetId, waitForRuleRun } from './ruleRuns';
import type { Caller } from './types';

export async function linkDataset(caller: Caller, projectId: string, datasetId: string): Promise<void> {
  const res = await caller.post<unknown>('lead', `/api/v1/projects/${projectId}/datasets`, { datasetId });
  if (res.status === 403) throw stopMismatch('link dataset', `403 linking ${datasetId}: uploaded/owned by another user (EC3)`);
  if (![200, 201].includes(res.status)) throw stopMismatch('link dataset', `POST .../datasets expected 200/201, got ${res.status}`);
}

/**
 * AXI-2904 rework (review round 3). `DELETE /api/v1/projects/:p/datasets/:d` (lead; gateway
 * `projects.controller.ts:443-468`, `InvestigatorDenyGuard`; 204) removes the project's LINK row
 * only — `projects.service.ts:648-676` deletes the `projectDatasetLink` and writes an audit row; the
 * dataset, its versions, snapshots and lineage are untouched (never a purge). It is the platform's
 * own answer to `data_ambiguous` ("several linked datasets carry its fields — choose one first",
 * `axiome-front/src/lib/projectSap/questionLaunch.ts:83`): a question resolves to exactly ONE
 * live-linked dataset carrying its bound fields (`question-data.resolver.ts:103-114`), never chosen.
 */
export async function unlinkDataset(caller: Caller, projectId: string, datasetId: string): Promise<void> {
  const res = await caller.delete<unknown>('lead', `/api/v1/projects/${projectId}/datasets/${datasetId}`);
  if (![200, 204].includes(res.status)) throw stopMismatch('unlink dataset', `DELETE .../datasets/${datasetId} expected 204, got ${res.status}`);
}

export interface UnionSources {
  projectId: string;
  datasetIds: readonly string[];
  /** The materialized dataset's name (`CrossDatasetMaterializeDto.name`, required). */
  name: string;
}

export interface UnionResult {
  datasetId: string;
  rowCount: number | undefined;
}

const created = (status: number) => status === 200 || status === 201;

/** FR22: pools both consortium copies — `query/preview` -> `query/save` -> `query/:id/materialize`. */
export async function unionDatasets(caller: Caller, union: UnionSources): Promise<UnionResult> {
  const base = `/api/v1/projects/${union.projectId}/data-explorer`;
  const datasetIds = [...union.datasetIds];
  const preview = await caller.post<{ queryId?: string }>('lead', `${base}/query/preview`, { datasetIds, mode: 'union', limit: 1 });
  if (!created(preview.status) || !preview.body?.queryId) throw stopMismatch('union preview', `POST .../query/preview expected 201 with a queryId, got ${preview.status}`);
  const querySpec = { projectId: union.projectId, datasetVersionIds: datasetIds, mode: 'union', filters: [], limit: 50, offset: 0 };
  const saved = await caller.post<{ queryId?: string }>('lead', `${base}/query/save`, { querySpec });
  if (!created(saved.status) || !saved.body?.queryId) throw stopMismatch('union save', `POST .../query/save expected 201 with a queryId, got ${saved.status}`);
  const materialized = await caller.post<{ datasetId?: string; rowCount?: number }>('lead', `${base}/query/${saved.body.queryId}/materialize`, { name: union.name, outputStrategy: 'all_columns' });
  if (!created(materialized.status) || !materialized.body?.datasetId) {
    throw stopMismatch('union materialize', `POST .../materialize expected 201 with a datasetId, got ${materialized.status}`);
  }
  return { datasetId: materialized.body.datasetId, rowCount: materialized.body.rowCount };
}

export interface DeltaRunRequest {
  workspaceId: string;
  projectId: string;
  /** A dataset already LINKED to `projectId` (its `auto_default` baseline is the run's referent). */
  datasetId: string;
  /** FR4: the stored measure the Delta rule differences (`homa_ir`). */
  measurement: string;
  referentTimepoint: string;
  comparedTimepoint: string;
}

export interface DeltaRunResult {
  runId: string;
  outputDatasetId: string;
}

/** PURE — the `POST /rule-runs` body of an annotate-mode Delta (`difference`) run. */
export function deltaRunBody(req: DeltaRunRequest, ruleId: string, referent: { viewAnalysisId: string; snapshotId: string }): Record<string, unknown> {
  return {
    ruleId,
    datasetId: req.datasetId,
    projectId: req.projectId,
    workspaceId: req.workspaceId,
    runKind: 'DELTA',
    formula: 'difference',
    outputMode: 'annotate',
    ordering: { levelFrom: req.referentTimepoint, levelTo: req.comparedTimepoint },
    pivot: { valueColumn: req.measurement, valueColumns: [req.measurement] },
    snapshotId: referent.snapshotId,
    viewAnalysisId: referent.viewAnalysisId,
    scope: 'FILTERED',
  };
}

/** FR22: Delta rule, annotate mode, reference visit `baseline` — submit, wait, then find its result dataset. */
export async function runDeltaRule(caller: Caller, req: DeltaRunRequest): Promise<DeltaRunResult> {
  const ruleId = await resolveOperationRuleId(caller, 'Delta', 'delta.difference', 'DELTA');
  const referent = await resolveBaselineReferent(caller, req.projectId, req.datasetId);
  const submitted = await submitRuleRun(caller, 'delta rule', deltaRunBody(req, ruleId, referent));
  const run = await waitForRuleRun(caller, 'delta rule', submitted.ruleRunId);
  const analysisId = submitted.existingViewAnalysisId ?? referent.viewAnalysisId;
  const outputDatasetId = await waitForResultDatasetId(caller, 'delta rule', analysisId, resultRunIds(run));
  return { runId: run.id, outputDatasetId };
}

/** EC9 — a served n that differs from the expected week-8 n stops the run; nothing is filtered silently. */
export function assertExpectedN(step: string, expectedN: number, servedN: number): void {
  if (servedN !== expectedN) throw stopMismatch(step, `served n ${servedN} differs from expected week-8 n ${expectedN} (EC9)`);
}

export interface DatasetQueryResponse {
  columns?: Array<{ name: string; type: string }>;
  rows?: Array<Record<string, unknown>>;
  totalCount?: number;
  message?: unknown;
}

export interface QueryFilter {
  column: string;
  operator: 'eq';
  value: string;
}

const NOT_INGESTED = /No ready ingestion/i;
const isNotIngestedYet = (res: { status: number; body?: DatasetQueryResponse }) => res.status === 400 && NOT_INGESTED.test(String(res.body?.message ?? ''));

/**
 * One page of a dataset's rows through the workspace query route, polled while the dataset's
 * ingestion is still being registered; any other refusal stops at once. `limit` is clamped to
 * 100 000 server-side (`datasets.service.ts:39,1091-1094`).
 */
export async function queryDatasetRows(caller: Caller, workspaceId: string, datasetId: string, filters: readonly QueryFilter[], limit: number, timeoutMs = 120_000, intervalMs = 2000) {
  const url = `/api/v1/workspaces/${workspaceId}/datasets/${datasetId}/query`;
  const polled = await pollUntil({
    timeoutMs,
    intervalMs,
    what: `query dataset ${datasetId}`,
    read: () => caller.post<DatasetQueryResponse>('lead', url, { filters: [...filters], limit, offset: 0 }),
    fatal: (res) => (res.status !== 200 && !isNotIngestedYet(res) ? `POST .../datasets/:id/query expected 200, got ${res.status}` : null),
    done: (res) => res.status === 200,
  }).catch((error: Error) => {
    throw stopMismatch('dataset query', error.message);
  });
  return polled.value.body ?? {};
}

/** PURE — subject -> served delta; a row missing either column reads `undefined`, never 0 (EC9/FR28). */
export function deltaValuesBySubject(rows: ReadonlyArray<Record<string, unknown>>, deltaColumn: string): Record<string, number | undefined> {
  const bySubject: Record<string, number | undefined> = {};
  for (const row of rows) {
    const subjectId = typeof row.subject_id === 'string' ? row.subject_id : undefined;
    if (!subjectId) continue;
    const value = row[deltaColumn];
    bySubject[subjectId] = typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  }
  return bySubject;
}

/**
 * Finding 1a (round 1) + round 2: reads the Delta rule's own `delta_<measurement>` column back off
 * its result dataset, week-8 rows only (annotate mode writes the delta on the `levelTo` row). A
 * page that does not hold every matching row (`totalCount` > rows served) stops — never compared
 * on a silently truncated subset.
 */
export async function readDeltaValuesBySubject(caller: Caller, workspaceId: string, datasetId: string, measurement = 'homa_ir'): Promise<Record<string, number | undefined>> {
  const week8: QueryFilter = { column: 'timepoint', operator: 'eq', value: 'week8' };
  const body = await queryDatasetRows(caller, workspaceId, datasetId, [week8], 1000);
  const rows = body.rows ?? [];
  if (typeof body.totalCount !== 'number' || body.totalCount !== rows.length) {
    throw stopMismatch('delta values', `query served ${rows.length} of ${String(body.totalCount)} week-8 rows — never compared on a partial page`);
  }
  return deltaValuesBySubject(rows, `delta_${measurement}`);
}
