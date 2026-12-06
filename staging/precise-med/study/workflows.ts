/**
 * AXI-2904 (FR25, FR26, FR27, EC12, EC17). Items 4 and 5: save a question's run as a workflow
 * (T6+), apply it to another dataset through the run-workflow path, and ensure the FR27 immutable
 * snapshot for the partner model.
 *
 * "Apply through the run-workflow path" (FR25) is TWO calls, the same two the front's
 * `/run-workflow` page makes: `apply-workflow` (must-contain check + pre-filled answers, writes
 * nothing) then the wizard-run `launch` (actually runs it) — never a single combined endpoint.
 *
 * Routes (verified on `axiome-back` 2026-12-06):
 *  - `POST /api/v1/workflows` — `apps/gateway/src/proxy/workflows.controller.ts:95`
 *    (`WorkflowSaveDto`: `source: { kind: 'evidence'|'decision', id }`, optional `name`).
 *  - `POST /api/v1/guided-analysis/wizard-runs/apply-workflow` —
 *    `apps/gateway/src/proxy/wizard-runs.controller.ts:73` (`WorkflowApplyDto`: exactly one of
 *    `datasetId` or `sapId`). EC17: a `WorkflowMustContainResult` with `ok: false` is the refusal
 *    this story stops on (exit 3) and records as a gap — never substituted.
 *  - `POST /api/v1/guided-analysis/wizard-runs` — `apps/gateway/src/proxy/wizard-runs.controller.ts:57`
 *    (the actual launch, with the pre-filled answers from `apply-workflow`).
 *  - `POST /api/v1/view-analyses/:viewAnalysisId/snapshots` (FR27), `GET .../snapshots?page=1`
 *    (EC12) — `apps/gateway/src/proxy/view-analyses.controller.ts:693,796`. The listing is a
 *    paginated `{data, meta}` envelope (story D finding, 2026-12-06), never a flat array.
 *
 * AXI-2904 rework (review round 2, class sweep) — shapes re-derived from the backend:
 *  - `POST /workflows` answers `WorkflowSaveResult = WorkflowSaved {ok: true, templateId, ...} |
 *    WorkflowRefused {ok: false, reasons}` (`libs/contracts/src/guided-analysis/workflow.ts:372-381`);
 *    a refusal is the stack refusing the step (exit 3).
 *  - `apply-workflow` answers `WorkflowApplyResult = {ok: true} & WorkflowPrefill | WorkflowApplyRefusal
 *    {ok: false, code, message, misses}` (`libs/contracts/src/guided-analysis/workflow-apply.ts:53-81`).
 *    The launch body is the prefill's own `launch` ("the whole WizardRunLaunchRequest minus the
 *    caller", `workflow-apply.ts:75-76`) — round 1 read an `answers` field that does not exist.
 *  - `POST /guided-analysis/wizard-runs` (`@HttpCode(200)`, `wizard-runs.controller.ts:54-70`) answers
 *    `WizardRunLaunched {ok: true, runId, viewAnalysisId, ...} | WizardRunRefusal {ok: false, code,
 *    messages}` (`libs/contracts/src/guided-analysis/wizard-run.ts:305-330`).
 *  - Snapshot create is `POST /api/v1/view-analyses/snapshots` (`view-analyses.controller.ts:692`)
 *    with `CreateSnapshotDto {viewAnalysisId, filters: SnapshotFilterDto[]}` — `filters` is an ARRAY
 *    of `{column, operator, value}` (`dto/create-snapshot.dto.ts:6-56`); round 1 posted to a
 *    `/:id/snapshots` path with an object `{timepoint: 'week8'}`. Listed snapshots carry the same
 *    array (`schema.prisma:6253`).
 */
import { stopBlocked, stopMismatch } from './errors';
import type { Caller } from './types';

export async function saveAsWorkflow(caller: Caller, evidenceId: string, name: string): Promise<string> {
  const body = { source: { kind: 'evidence', id: evidenceId }, name };
  const res = await caller.post<{ ok?: boolean; templateId?: string; reasons?: unknown }>('investigator', '/api/v1/workflows', body);
  if (res.body?.ok === false) throw stopBlocked('save workflow', `refused: ${JSON.stringify(res.body.reasons)}`);
  if (![200, 201].includes(res.status) || !res.body?.templateId) throw stopMismatch('save workflow', `POST /workflows expected 201 with a templateId, got ${res.status}`);
  return res.body.templateId;
}

export interface WorkflowApplyBody {
  ok: boolean;
  code?: string;
  message?: string;
  misses?: unknown[];
  launch?: Record<string, unknown> | null;
}

/** EC17: `ok: false` stops the run (exit 3) — no other path is substituted by script. Returns the prefilled launch request. */
export async function applyWorkflowToDataset(caller: Caller, projectId: string, templateId: string, datasetId: string): Promise<Record<string, unknown>> {
  const body = { projectId, templateId, datasetId };
  const res = await caller.post<WorkflowApplyBody>('investigator', '/api/v1/guided-analysis/wizard-runs/apply-workflow', body);
  if (res.status !== 200) throw stopMismatch('apply workflow', `POST .../apply-workflow expected 200, got ${res.status}`);
  if (res.body?.ok !== true) throw stopBlocked('apply workflow', `EC17: must-contain refused — ${res.body?.code ?? ''} ${res.body?.message ?? ''} ${JSON.stringify(res.body?.misses ?? [])}`);
  if (!res.body.launch) throw stopMismatch('apply workflow', 'a dataset target answered no prefilled `launch` request');
  return res.body.launch;
}

/** The actual re-run: the prefilled `launch` request `applyWorkflowToDataset` returned, sent unchanged. */
export async function launchAppliedWorkflow(caller: Caller, launch: Record<string, unknown>): Promise<string> {
  const res = await caller.post<{ ok?: boolean; runId?: string; code?: string; messages?: unknown }>('investigator', '/api/v1/guided-analysis/wizard-runs', launch);
  if (res.body?.ok === false) throw stopBlocked('run workflow', `refused ${res.body.code ?? ''}: ${JSON.stringify(res.body.messages ?? [])}`);
  if (res.status !== 200 || !res.body?.runId) throw stopMismatch('run workflow', `POST .../wizard-runs expected 200 with a runId, got ${res.status}`);
  return res.body.runId;
}

export interface SnapshotFilter {
  column: string;
  operator: string;
  value?: unknown;
}

interface SnapshotListEnvelope {
  data?: Array<{ id: string; version: number; origin?: string; filters?: unknown }>;
  meta?: unknown;
}

const WEEK8: SnapshotFilter = { column: 'timepoint', operator: 'eq', value: 'week8' };

/** PURE — a filter-origin snapshot whose filter list is exactly `timepoint eq week8`. */
export function isWeek8Snapshot(snapshot: { origin?: string; filters?: unknown }): boolean {
  const filters = snapshot.filters;
  if (snapshot.origin === 'rule_derived' || !Array.isArray(filters) || filters.length !== 1) return false;
  const only = filters[0] as Partial<SnapshotFilter>;
  return only.column === WEEK8.column && only.operator === WEEK8.operator && only.value === WEEK8.value;
}

/** FR27: one immutable snapshot of the join result, filtered to week8, in a view-analysis of the study project. */
export async function ensureWeek8Snapshot(caller: Caller, viewAnalysisId: string): Promise<{ id: string; version: number }> {
  const existing = await caller.get<SnapshotListEnvelope>('lead', `/api/v1/view-analyses/${viewAnalysisId}/snapshots?page=1&limit=100`);
  if (existing.status !== 200) throw stopMismatch('snapshot list', `GET .../snapshots?page=1 expected 200, got ${existing.status}`);
  const reusable = (existing.body?.data ?? []).find(isWeek8Snapshot);
  if (reusable) return { id: reusable.id, version: reusable.version };
  const created = await caller.post<{ id?: string; version?: number }>('lead', '/api/v1/view-analyses/snapshots', { viewAnalysisId, filters: [WEEK8] });
  if (![200, 201].includes(created.status) || !created.body?.id || typeof created.body.version !== 'number') {
    throw stopMismatch('snapshot create', `POST /view-analyses/snapshots expected 201 with id + version, got ${created.status}`);
  }
  return { id: created.body.id, version: created.body.version };
}
