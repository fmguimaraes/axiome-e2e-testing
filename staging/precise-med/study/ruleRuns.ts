/**
 * AXI-2904 rework (review round 2 — class "request body shaped against a contract the route
 * rejects / reader keyed on a field the backend never emits"). The ONE governed rule-run path the
 * Area C data operations (Delta rule, Governed Join) go through. Every shape below is derived
 * from the backend source, never assumed:
 *
 *  - `ruleId` is REQUIRED: `RuleRunsService.execute` calls `validateRule(request.ruleId, ...)`
 *    (`axiome-back/apps/organization-service/src/rule-runs/rule-runs.service.ts:1577`), and a
 *    RuleRun is a run of an OPERATION whose `ruleId` is the seeded system rule carrying it
 *    (`axiome-back/CLAUDE.md`, "A RuleRun is a run of an operation"). It is resolved off
 *    `GET /api/v1/rules?search=&page=1&limit=` — the list the rule picker reads
 *    (`axiome-front/src/lib/api/rules.ts:517-551`), whose items carry `runnable`, `runKind` and
 *    `operationId` (`rules.ts:167-175`).
 *  - `POST /api/v1/rule-runs` carries `InvestigatorDenyGuard`
 *    (`apps/gateway/src/proxy/rule-runs.controller.ts:277`), so it is ALWAYS sent as `lead` — FR19
 *    puts every data operation on the lead anyway.
 *  - Its response is `ExecuteRuleRunResponse` = `{ ruleRunId, status, deduped?, dedupedFromRunId?,
 *    existingViewAnalysisId? }` (`libs/contracts/src/rule-run/rule-run.patterns.ts:991-1016`) —
 *    there is NO `id` and NO `outputDatasetId` on it.
 *  - `GET /api/v1/rule-runs/:id` (`rule-runs.controller.ts:552`) returns the run row; `status` is a
 *    `RuleRunStatus` (`organization-service/src/prisma/schema.prisma:4230-4237`), a DEDUPED row
 *    names `dedupedFromRunId` (`schema.prisma:4551`).
 *  - The result dataset is never on the run row: a successful Delta / Join registers a Dataset and a
 *    `rule_derived` `ViewAnalysisSnapshot` carrying `datasetId` + `ruleRunId`
 *    (`rule-runs.service.ts:9417-9475` delta, `:5519-5560` join; model `schema.prisma:6242-6296`)
 *    in the run's analysis, listed by `GET /api/v1/view-analyses/:id/snapshots?page=&limit=`
 *    (`view-analyses.controller.ts:796`, `{data, meta}` via `createPaginatedResult`).
 *  - A run's referent is the dataset's `auto_default` analysis v1 baseline snapshot, filters `[]`
 *    (`schema.prisma:6253` default `"[]"`, never `null`), seeded on link
 *    (`axiome-back/CLAUDE.md`, AXI-1474-validation: "A rule execution ALWAYS derives from a snapshot").
 */
import { pollUntil } from '../../../tests/AXI-2598/harness/poll';
import { stopBlocked, stopMismatch } from './errors';
import type { Caller } from './types';

export interface ListedRule {
  id: string;
  title?: string;
  status?: string;
  runKind?: string | null;
  runnable?: boolean;
  operationId?: string | null;
}

/** PURE — the runnable rule carrying `operationId` under `runKind`; a published one first. */
export function pickOperationRule(rules: readonly ListedRule[], operationId: string, runKind: string): ListedRule | undefined {
  const carriers = rules.filter((r) => r.operationId === operationId && r.runKind === runKind && r.runnable === true);
  return carriers.find((r) => r.status === 'published') ?? carriers[0];
}

/** The `ruleId` a run of `operationId` cites; none offered to the lead = the stack refuses the step (exit 3). */
export async function resolveOperationRuleId(caller: Caller, search: string, operationId: string, runKind: string): Promise<string> {
  const res = await caller.get<{ data?: ListedRule[] }>('lead', `/api/v1/rules?search=${encodeURIComponent(search)}&page=1&limit=100`);
  if (res.status !== 200) throw stopMismatch('rule lookup', `GET /rules?search=${search} expected 200, got ${res.status}`);
  const rule = pickOperationRule(res.body?.data ?? [], operationId, runKind);
  if (!rule) throw stopBlocked('rule lookup', `no runnable ${runKind} rule carrying ${operationId} is offered to the lead`);
  return rule.id;
}

export interface SnapshotRow {
  id: string;
  datasetId?: string;
  version?: number;
  origin?: string;
  ruleRunId?: string | null;
  filters?: unknown;
}

interface Envelope<T> {
  data?: T[];
}

const isEmptyFilterList = (filters: unknown): boolean => Array.isArray(filters) && filters.length === 0;

/** PURE — the v1, unfiltered, non-rule-derived baseline; never "the newest row" as a fallback. */
export function pickBaselineSnapshot(snapshots: readonly SnapshotRow[]): SnapshotRow | undefined {
  return snapshots.find((s) => s.version === 1 && s.origin !== 'rule_derived' && isEmptyFilterList(s.filters));
}

export interface BaselineReferent {
  viewAnalysisId: string;
  snapshotId: string;
}

/** A linked dataset's `auto_default` analysis and its baseline snapshot (EC12: `page=1` on both reads). */
export async function resolveBaselineReferent(caller: Caller, projectId: string, datasetId: string): Promise<BaselineReferent> {
  const analyses = await caller.get<Envelope<{ id: string }>>('lead', `/api/v1/view-analyses?projectId=${projectId}&datasetId=${datasetId}&origin=auto_default&page=1`);
  if (analyses.status !== 200) throw stopMismatch('baseline snapshot', `GET /view-analyses?datasetId=${datasetId} expected 200, got ${analyses.status}`);
  const viewAnalysisId = analyses.body?.data?.[0]?.id;
  if (!viewAnalysisId) throw stopMismatch('baseline snapshot', `dataset ${datasetId} has no auto_default view-analysis — is it linked to project ${projectId}?`);
  const snapshots = await caller.get<Envelope<SnapshotRow>>('lead', `/api/v1/view-analyses/${viewAnalysisId}/snapshots?page=1&limit=100`);
  if (snapshots.status !== 200) throw stopMismatch('baseline snapshot', `GET .../snapshots?page=1 expected 200, got ${snapshots.status}`);
  const baseline = pickBaselineSnapshot(snapshots.body?.data ?? []);
  if (!baseline) throw stopMismatch('baseline snapshot', `dataset ${datasetId}'s analysis ${viewAnalysisId} has no v1 unfiltered baseline snapshot`);
  return { viewAnalysisId, snapshotId: baseline.id };
}

export interface SubmittedRun {
  ruleRunId: string;
  existingViewAnalysisId?: string;
}

/** `POST /rule-runs` as lead; a non-2xx or a body without `ruleRunId` stops the run naming the step. */
export async function submitRuleRun(caller: Caller, step: string, body: Record<string, unknown>): Promise<SubmittedRun> {
  const res = await caller.post<{ ruleRunId?: string; existingViewAnalysisId?: string; code?: string; message?: unknown }>('lead', '/api/v1/rule-runs', body);
  if (![200, 201].includes(res.status) || !res.body?.ruleRunId) {
    throw stopMismatch(step, `POST /rule-runs expected 201 with a ruleRunId, got ${res.status} ${JSON.stringify(res.body?.code ?? res.body?.message ?? '')}`);
  }
  return { ruleRunId: res.body.ruleRunId, existingViewAnalysisId: res.body.existingViewAnalysisId };
}

export interface RuleRunRow {
  id: string;
  status: string;
  dedupedFromRunId?: string | null;
  statusMessage?: string | null;
  summaryJson?: unknown;
}

const TERMINAL_FAILURES = ['FAILED', 'CANCELED'];

/** Polls the run to SUCCEEDED/DEDUPED; FAILED/CANCELED stops the run with the server's own message. */
export async function waitForRuleRun(caller: Caller, step: string, ruleRunId: string, timeoutMs = 300_000, intervalMs = 2000): Promise<RuleRunRow> {
  const polled = await pollUntil({
    timeoutMs,
    intervalMs,
    what: `${step} run ${ruleRunId}`,
    read: () => caller.get<RuleRunRow>('lead', `/api/v1/rule-runs/${ruleRunId}`),
    fatal: (res) => (TERMINAL_FAILURES.includes(res.body?.status ?? '') ? `status ${res.body?.status}: ${res.body?.statusMessage ?? ''}` : null),
    done: (res) => res.status === 200 && ['SUCCEEDED', 'DEDUPED'].includes(res.body?.status ?? ''),
  }).catch((error: Error) => {
    throw stopMismatch(step, error.message);
  });
  return polled.value.body!;
}

/** The run ids a result snapshot may carry: this run, and (DEDUPED) the canonical run it reused. */
export function resultRunIds(run: RuleRunRow): string[] {
  return run.dedupedFromRunId ? [run.id, run.dedupedFromRunId] : [run.id];
}

/** PURE — the dataset of the `rule_derived` snapshot stamped with one of `runIds`. */
export function resultDatasetIdOf(snapshots: readonly SnapshotRow[], runIds: readonly string[]): string | undefined {
  const hit = snapshots.find((s) => s.origin === 'rule_derived' && !!s.ruleRunId && runIds.includes(s.ruleRunId));
  return hit?.datasetId;
}

/** Polls the analysis' snapshot list until the run's rule-derived result snapshot (and its dataset) appears. */
export async function waitForResultDatasetId(caller: Caller, step: string, viewAnalysisId: string, runIds: readonly string[], timeoutMs = 120_000, intervalMs = 2000): Promise<string> {
  const polled = await pollUntil({
    timeoutMs,
    intervalMs,
    what: `${step} result snapshot`,
    read: () => caller.get<Envelope<SnapshotRow>>('lead', `/api/v1/view-analyses/${viewAnalysisId}/snapshots?page=1&limit=100`),
    done: (res) => res.status === 200 && !!resultDatasetIdOf(res.body?.data ?? [], runIds),
  }).catch((error: Error) => {
    throw stopMismatch(step, error.message);
  });
  return resultDatasetIdOf(polled.value.body?.data ?? [], runIds)!;
}
