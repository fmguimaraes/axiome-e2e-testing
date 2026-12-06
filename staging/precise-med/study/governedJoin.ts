/**
 * AXI-2904 (FR23, EC10). ONE Governed Join (D3 — the demo's partner grain decision): anchor =
 * pooled Delta output, sources = the three consortium-level partner datasets, key
 * `[subject_id, timepoint]`, one-to-one, `unmatchedRowPolicy: 'null_fill'` (keep unmatched anchor
 * rows, FR23). Then the semantic-alias declaration, `normalize`, and the question-data poll (same
 * shape as MAG4's `waitForQuestionData`, reused read-only: `tests/AXI-2630/reproduction/procedure.ts`).
 *
 * AXI-2904 rework (review round 2, class sweep). The submission now goes through `ruleRuns.ts`
 * (backend-derived, see its header): as LEAD (`InvestigatorDenyGuard` on `POST /rule-runs`,
 * `rule-runs.controller.ts:277`; FR19), with the `join.attach` carrier's `ruleId` (required,
 * `rule-runs.service.ts:1577`), `runKind: 'JOIN'`, the anchor's `viewAnalysisId`, and the
 * operation's own SNAKE_CASE parameter keys `output_grain` / `join_cardinality` /
 * `unmatched_row_policy` (`kernel/join-operation.ts:145-149`, values `join-operation.ts:168-180`)
 * — the round-1 camelCase keys named parameters the operation does not declare. The response is
 * `{ruleRunId}` (never `{id, outputDatasetId}`); the run is polled to SUCCEEDED, a guard refusal
 * is an OUTPUT (`summaryJson.join.verdict === 'blocked'`, no result dataset — `axiome-back/CLAUDE.md`
 * "A refusal is an OUTPUT"; `rule-runs.service.ts:5524-5530`) and stops the run (EC10); otherwise
 * the joined Dataset is read off the run's `rule_derived` snapshot (`rule-runs.service.ts:5532-5560`).
 * The baseline snapshot pick no longer treats `filters: []` as "filtered" (`schema.prisma:6253`
 * defaults it to `[]`, never `null`) and never falls back to the newest row.
 *
 * Routes:
 *  - `POST /api/v1/rule-runs` with `operationId: 'join.attach'`, `referentSources` —
 *    `apps/gateway/src/proxy/rule-runs.controller.ts:278`,
 *    `apps/organization-service/src/rule-runs/kernel/join-operation.ts:102` (`JOIN_OPERATION_ID`),
 *    guards at `join-guards.ts:351-364` (EC10: duplicate column / non-unique key / row cap).
 *  - `POST /api/v1/semantic-profiles/projects/:p/normalize` (lead).
 *
 * AXI-2904 rework (review round 1, finding 3). `join.attach`'s plural referent set travels as
 * SNAPSHOTS, never dataset ids: `execute-rule-run.dto.ts:191` declares `referentSources:
 * RuleRunReferentSource[]`, and `rule-run.patterns.ts:607-612` pins the entry shape to
 * `{ snapshotId, key[] }` — there is no `datasetId` field on it. `rule-run.patterns.ts:505-529`
 * (AXI-1506) requires entry 0 to be the ANCHOR and to equal the request's own top-level
 * `snapshotId` (the result's PLACEMENT, never the derivation claim). Before this fix
 * `runGovernedJoin` sent `{datasetId, key}` per source and no top-level `snapshotId` at all — a
 * shape the DTO does not declare, so `forbidNonWhitelisted` would 400 it rather than run a join.
 * `resolveBaselineSnapshotId` is the resolution step: each dataset's `auto_default` view-analysis
 * (materialized on `linkDataset`, `axiome-back/CLAUDE.md` AXI-1482) carries a v1, unfiltered
 * baseline snapshot — "the exact rows the run reads" — found via
 * `GET /api/v1/view-analyses?projectId=&datasetId=&page=1` then
 * `GET /api/v1/view-analyses/:id/snapshots?page=1` (both paginated `{data, meta}` envelopes, 500
 * without `page` — the same EC12 shape `workflows.ts`'s `ensureWeek8Snapshot` already follows).
 */
import { stopBlocked, stopMismatch } from './errors';
import { pollUntil } from '../../../tests/AXI-2598/harness/poll';
import { queryDatasetRows } from './dataOperations';
import { resolveBaselineReferent, resolveOperationRuleId, resultRunIds, submitRuleRun, waitForResultDatasetId, waitForRuleRun, type RuleRunRow } from './ruleRuns';
import type { Caller } from './types';

export interface JoinRequest {
  workspaceId: string;
  projectId: string;
  anchorDatasetId: string;
  partnerDatasetIds: readonly string[];
  key: readonly string[];
}

/** §10.1 — every partner column the joined result must carry (FR23). */
export const PARTNER_COLUMNS: readonly string[] = Object.freeze([
  'met_c2_acetylcarnitine', 'met_c3_propionylcarnitine', 'met_c5_isovalerylcarnitine', 'met_c8_octanoylcarnitine',
  'met_c16_palmitoylcarnitine', 'met_leucine', 'met_isoleucine', 'met_valine', 'met_phenylalanine', 'met_tyrosine',
  'met_glutamate', 'met_glycine', 'met_alanine', 'met_cholic_acid', 'met_glycocholic_acid', 'met_taurocholic_acid',
  'mrs_naa_cr_bl', 'mrs_glx_cr_bl', 'mrs_cho_cr_bl', 'mrs_mi_cr_bl', 'pgx_cyp1a2_pheno', 'pgx_cyp2d6_pheno',
]);

/** Kept for callers of round 1: the baseline snapshot id only (now `ruleRuns.ts:resolveBaselineReferent`). */
export async function resolveBaselineSnapshotId(caller: Caller, projectId: string, datasetId: string): Promise<string> {
  return (await resolveBaselineReferent(caller, projectId, datasetId)).snapshotId;
}

/** PURE — EC10: a join refusal is the run's own OUTPUT (`summaryJson.join.verdict = 'blocked'`). */
export function joinRefusalOf(run: RuleRunRow): string | null {
  const join = (run.summaryJson as { join?: { verdict?: string; reasons?: unknown } } | null | undefined)?.join;
  return join?.verdict === 'blocked' ? JSON.stringify(join.reasons ?? []) : null;
}

/** PURE — the `POST /rule-runs` body of the one Governed Join (FR23, D3). */
export function joinRunBody(req: JoinRequest, ruleId: string, anchor: { viewAnalysisId: string; snapshotId: string }, partnerSnapshotIds: readonly string[]): Record<string, unknown> {
  return {
    ruleId,
    datasetId: req.anchorDatasetId,
    projectId: req.projectId,
    workspaceId: req.workspaceId,
    runKind: 'JOIN',
    operationId: 'join.attach',
    // Entry 0 is the anchor and MUST equal the top-level `snapshotId` (AXI-1506).
    snapshotId: anchor.snapshotId,
    viewAnalysisId: anchor.viewAnalysisId,
    referentSources: [anchor.snapshotId, ...partnerSnapshotIds].map((snapshotId) => ({ snapshotId, key: [...req.key] })),
    // `output_grain` is a free, required, non-empty string (`join-operation.ts:218-229` declares it
    // `type: 'string'` with no closed vocabulary; `grainReasons` :768-774 only refuses an empty one),
    // so `subject_visit` is accepted; cardinality and policy ARE closed vocabularies (:166-180).
    operationParams: { output_grain: 'subject_visit', join_cardinality: 'one_to_one', unmatched_row_policy: 'null_fill' },
  };
}

export async function runGovernedJoin(caller: Caller, req: JoinRequest): Promise<{ runId: string; outputDatasetId: string }> {
  const ruleId = await resolveOperationRuleId(caller, 'join', 'join.attach', 'JOIN');
  const anchor = await resolveBaselineReferent(caller, req.projectId, req.anchorDatasetId);
  // Resolved one at a time (never Promise.all): order is identity-bearing (entry 0 is the anchor, AXI-1506).
  const partnerSnapshotIds: string[] = [];
  for (const id of req.partnerDatasetIds) partnerSnapshotIds.push((await resolveBaselineReferent(caller, req.projectId, id)).snapshotId);
  const submitted = await submitRuleRun(caller, 'governed join', joinRunBody(req, ruleId, anchor, partnerSnapshotIds));
  const run = await waitForRuleRun(caller, 'governed join', submitted.ruleRunId);
  const refusal = joinRefusalOf(run);
  if (refusal) throw stopBlocked('governed join', `refused by a join guard (EC10): ${refusal}`);
  const outputDatasetId = await waitForResultDatasetId(caller, 'governed join', submitted.existingViewAnalysisId ?? anchor.viewAnalysisId, resultRunIds(run));
  return { runId: run.id, outputDatasetId };
}

/** FR23: reads the joined dataset's served row count and columns, then checks them. */
export async function verifyJoinedDataset(caller: Caller, workspaceId: string, datasetId: string, expectedRows: number): Promise<void> {
  const body = await queryDatasetRows(caller, workspaceId, datasetId, [], 1);
  verifyJoinResultShape(expectedRows, body.totalCount ?? -1, PARTNER_COLUMNS, (body.columns ?? []).map((c) => c.name));
}

export function verifyJoinResultShape(expectedRows: number, actualRows: number, expectedColumns: readonly string[], actualColumns: readonly string[]): void {
  if (actualRows !== expectedRows) throw stopMismatch('governed join', `result has ${actualRows} rows, expected ${expectedRows} (FR23)`);
  const missing = expectedColumns.filter((c) => !actualColumns.includes(c));
  if (missing.length > 0) throw stopMismatch('governed join', `result is missing partner column(s): ${missing.join(', ')} (FR23)`);
}

export async function normalizeProject(caller: Caller, projectId: string): Promise<void> {
  const res = await caller.post<unknown>('lead', `/api/v1/semantic-profiles/projects/${projectId}/normalize`);
  if (![200, 201].includes(res.status)) throw stopMismatch('normalize', `POST .../normalize expected 200/201, got ${res.status}`);
}

const unresolved = (body: { questions?: Array<{ resolution?: { kind?: string } }> } | undefined) =>
  (body?.questions ?? []).filter((q) => q?.resolution?.kind !== 'resolved');

/** FR23: every question's data resolution `resolved` within 3 minutes. */
export function waitForResolution(caller: Caller, projectId: string, sapId: string, versionId: string, timeoutMs = 180_000, intervalMs = 2000) {
  const url = `/api/v1/projects/${projectId}/saps/${sapId}/versions/${versionId}/question-data`;
  return pollUntil({
    timeoutMs,
    intervalMs,
    what: 'governed join resolution',
    read: () => caller.get('investigator', url) as Promise<{ status: number; body?: { questions?: Array<{ resolution?: { kind?: string } }> } }>,
    done: (res) => res.status === 200 && (res.body?.questions?.length ?? 0) > 0 && unresolved(res.body).length === 0,
  });
}
