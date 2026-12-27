import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { apiUrl } from '../../../config/env';
import { asList, sleep, workspaceHeader, type Api } from '../../AXI-1400/harness/api';
import type { Tenant } from '../../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../../AXI-1604/harness/anchor-dataset';
import { drainGoverned } from '../../AXI-2308/harness/opening-templates';
import { QC_OPERATION, ok } from './qc-run-scope';

/**
 * AXI-2761 (epic AXI-2733, area R-H — RBRC FR5, FR6, FR7, FR17, FR22; design note AXI-2759 §3, §8):
 * helpers for launching an opening template (T1) whose declared QC checks become `qc_check` plan
 * nodes, then reading back the checks' QC runs.
 *
 * Every scenario gets a FRESH workspace + project + dataset: a fresh dataset version never dedups
 * onto another scenario's (or an earlier run's) QC or statistical run, so "the QC run of THIS launch"
 * is simply "the IMM-QC-12 run in this project". The project is given the `immuno_oncology` semantic
 * profile so the fixture's `patient_id` column maps to the subject key (`SubjectKeyColumnResolver`),
 * which is what binds IMM-QC-12's per-arm subject count on a fresh launch.
 *
 * Fixtures (synthetic, `tests/AXI-2733/fixtures/`): 24 rows, `patient_id` P01..P24 (one row per
 * subject), `arm` A/B (12 subjects each), `batch` B1/B2, `score` continuous. The `-qc-collision`
 * variant also carries `qc_include`/`qc_fail_reasons`, which a QC run produces — so every QC run on it
 * is refused at submit (edge case E8), a deterministic way to fail the check's step.
 *
 * Condition polls live here, never in a `*.spec.ts` (AXI-1265/NFR4).
 */

const FIXTURES_DIR = join(process.cwd(), 'tests', 'AXI-2733', 'fixtures');
const PROFILE_ID = 'immuno_oncology';
const WIZARD_RUNS = '/api/v1/guided-analysis/wizard-runs';
const POLL_MS = 2_000;
const TERMINAL_RUN = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

export const SUBJECT_COLUMN = 'patient_id';
export const T1_QUESTION = 'Does score differ between A and B?';

export interface TemplateScope extends Tenant {
  datasetId: string;
  dataset: AnchoredDataset;
}

export interface Launch {
  runId: string;
  planId: string;
  viewAnalysisId: string;
  status: any;
}

const unique = (label: string) => `${label} ${Date.now()}-${Math.floor(Math.random() * 100000)}`;

/** A fresh workspace + project, the fixture ingested and linked, the subject key mapped, the dataset anchored. */
export async function makeTemplateScope(api: Api, orgId: string, label: string, fixture: string): Promise<TemplateScope> {
  const ws = await ok(api.post('/api/v1/workspaces', { name: unique(label), type: 'internal', ownerOrganizationId: orgId }), 'workspace');
  const headers = workspaceHeader(ws.id);
  const project = await ok(api.post('/api/v1/projects', { name: unique(`${label} project`), workspaceId: ws.id }, headers), 'project');
  const tenant: Tenant = { orgId, workspaceId: ws.id, projectId: project.id, headers };
  const datasetId = await upload(api, tenant, fixture);
  await ok(api.post(`/api/v1/projects/${tenant.projectId}/datasets`, { datasetId }, headers), 'link dataset');
  await ok(api.patch(`/api/v1/projects/${tenant.projectId}/profile`, { profileId: PROFILE_ID }, headers), 'assign profile');
  await waitForSubjectMapping(api, tenant, datasetId);
  const dataset = await anchorDataset(api, tenant.workspaceId, tenant.projectId, { datasetId });
  if (!dataset) throw new Error(`fixture ${fixture} could not be anchored`);
  return { ...tenant, datasetId, dataset };
}

async function upload(api: Api, t: Tenant, filename: string): Promise<string> {
  const bytes = readFileSync(join(FIXTURES_DIR, filename));
  const init = await api.post(`/api/v1/workspaces/${t.workspaceId}/datasets`, {
    organizationId: t.orgId, originalFilename: filename, contentType: 'text/csv',
  }, t.headers);
  const datasetId = init.body?.dataset?.id;
  if (!datasetId) throw new Error(`upload init of ${filename} returned no dataset (${init.status}): ${JSON.stringify(init.body)}`);
  const put = await fetch(init.body.presignedUrl, { method: 'PUT', headers: { 'content-type': 'text/csv' }, body: new Uint8Array(bytes) });
  if (!put.ok) throw new Error(`presigned PUT of ${filename} failed (${put.status})`);
  await ok(api.patch(`/api/v1/workspaces/${t.workspaceId}/datasets/${datasetId}/finalize`, undefined, t.headers), 'finalize');
  for (let i = 0; i < 45; i++) {
    const status = (await api.get(`/api/v1/workspaces/${t.workspaceId}/datasets/${datasetId}`, t.headers)).body?.latestIngestion?.status;
    if (status === 'ready') return datasetId;
    if (status === 'failed') throw new Error(`ingestion of ${filename} failed`);
    await sleep(POLL_MS);
  }
  throw new Error(`ingestion of ${filename} timed out`);
}

async function waitForSubjectMapping(api: Api, t: Tenant, datasetId: string): Promise<void> {
  for (let i = 0; i < 30; i++) {
    const mappings = asList((await api.get(`/api/v1/projects/${t.projectId}/datasets/${datasetId}/field-mappings`, t.headers)).body);
    const subject = mappings.find((m: any) => m.canonicalField === 'patient_id' && m.status === 'matched');
    if (subject?.sourceField === SUBJECT_COLUMN) return;
    await sleep(POLL_MS);
  }
  throw new Error(`the ${PROFILE_ID} profile did not map ${SUBJECT_COLUMN} as the subject key of ${datasetId}`);
}

/** Declare `batch` as the dataset's batch partition (FR22's trigger for IMM-QC-02). */
export async function declareBatchPartition(api: Api, scope: TemplateScope): Promise<void> {
  const declaration = {
    scopeRoles: [{ column: 'batch', levels: ['B1', 'B2'], kind: 'batch_partition', comparableAcrossLevels: true }],
  };
  // The AXI-1400 `Api` carries no `put`; the same authenticated context, same base URL (AXI-2410 precedent).
  const res = await api.ctx.put(apiUrl(`/api/v1/discovery/datasets/${scope.datasetId}/semantic-declaration`), {
    data: { declaration },
    headers: scope.headers,
  });
  expect(res.status(), `declare batch partition: ${await res.text()}`).toBeLessThan(300);
}

/** The wizard's T1 Run body: score compared between arms A and B, every answer decided. */
export function t1Body(scope: TemplateScope) {
  const answeredAt = new Date().toISOString();
  const slots = [
    { slot: 'groupingColumn', value: 'arm' },
    { slot: 'groups', value: ['A', 'B'] },
    { slot: 'outcome', value: 'score' },
  ];
  return {
    projectId: scope.projectId, dataset: scope.dataset, question: T1_QUESTION, intent: 'compare_groups', intentSource: 'chosen',
    templateId: 'T1', slots: slots.map((s) => ({ ...s, provenance: 'decided', answeredAt })),
  };
}

/** A saved-workflow replay body: the saved template id, no answers (every step is recorded). */
export function replayBody(scope: TemplateScope, savedTemplateId: string) {
  return {
    projectId: scope.projectId, dataset: scope.dataset, question: T1_QUESTION, intent: 'compare_groups', intentSource: 'chosen',
    templateId: savedTemplateId, slots: [],
  };
}

/** Launch through the wizard's own request and wait for every node to settle. */
export async function launchAndSettle(api: Api, scope: TemplateScope, body: unknown): Promise<Launch> {
  const res = await api.post(WIZARD_RUNS, body, scope.headers);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
  const status = await drainGoverned(api, scope, res.body.runId);
  return { runId: res.body.runId, planId: res.body.planId, viewAnalysisId: res.body.viewAnalysisId, status };
}

/**
 * Sign the run's interpretation off, then wait for the RUN itself to end. A guided run parks at
 * `AWAITING_APPROVAL` on its `<runId>__interpretation` node until a person decides, so it never
 * completes on its own. The terminal state is the governed `status` (`COMPLETED|FAILED|CANCELLED`);
 * `runStatus` is a different field (the page badge: `declared|running|ok|degraded|failed`).
 */
export async function signOffAndComplete(api: Api, scope: TemplateScope, launch: Launch): Promise<any> {
  await ok(api.post('/api/v1/governed-execution/resolve', {
    projectId: scope.projectId, runId: launch.runId, nodeId: `${launch.runId}__interpretation`, approved: true, note: 'AXI-2761 e2e',
  }, scope.headers), 'sign off the interpretation');
  const url = `/api/v1/governed-execution/status?projectId=${scope.projectId}&runId=${launch.runId}`;
  let body: any = null;
  for (let i = 0; i < 60; i++) {
    body = (await api.get(url, scope.headers)).body;
    if (TERMINAL_RUN.has(body?.status)) return body;
    await sleep(POLL_MS);
  }
  throw new Error(`governed run ${launch.runId} never reached a terminal status: ${JSON.stringify(body)}`);
}

/**
 * The QC checks this launch ran, keyed by rule code: the full rule-run record of every
 * `qc.rule_gate` run whose snapshot belongs to the launch's own analysis.
 *
 * Read from the runs, not from the plan: no route serves a wizard launch's compiled nodes. The launch
 * stores no `GuidedAnalysisPlan` row, so `GET /guided-analysis/plans` never lists it, and
 * `POST /opening-templates/compile` compiles a plan with a different `planId`. A run records what
 * its check node bound (`operationParams.columnBindings`) and the snapshot it read.
 */
export async function qcChecksOf(api: Api, scope: TemplateScope, launch: Launch): Promise<Record<string, any>> {
  const snapshots = asList((await ok(api.get(`/api/v1/view-analyses/${launch.viewAnalysisId}/snapshots?page=1&limit=100`, scope.headers), 'snapshots of the launch')));
  const snapshotIds = new Set(snapshots.map((s: any) => s.id));
  const runs = await projectRuns(api, scope, { operationId: QC_OPERATION });
  const own = runs.filter((r) => snapshotIds.has(r.snapshotId));
  const byCode: Record<string, any> = {};
  for (const run of own) {
    const { ruleCode } = await qcSummaryOfRun(api, scope, run);
    expect(byCode[ruleCode], `${ruleCode} ran once in this launch`).toBeUndefined();
    byCode[ruleCode] = run;
  }
  return byCode;
}

/** Every rule run in the scope's project for this rule (or operation), newest first, as full records. */
export async function projectRuns(api: Api, scope: TemplateScope, filter: { ruleId?: string; operationId?: string }): Promise<any[]> {
  const query = new URLSearchParams({ projectId: scope.projectId, workspaceId: scope.workspaceId, limit: '200' });
  if (filter.ruleId) query.set('ruleId', filter.ruleId);
  if (filter.operationId) query.set('operationIds', filter.operationId);
  const res = await api.get(`/api/v1/rule-runs?${query.toString()}`, scope.headers);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const rows = (res.body?.ruleRuns ?? asList(res.body)) as any[];
  const matching = rows.filter((r) => (!filter.ruleId || r.ruleId === filter.ruleId) && (!filter.operationId || r.operationId === filter.operationId));
  matching.sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
  return Promise.all(matching.map(async (r) => (await api.get(`/api/v1/rule-runs/${r.id}`, scope.headers)).body));
}

/** The QC summary a run stamped — read off the canonical run when the row itself DEDUPED. */
export async function qcSummaryOfRun(api: Api, scope: TemplateScope, run: any): Promise<any> {
  const holder = run.status === 'DEDUPED' ? (await api.get(`/api/v1/rule-runs/${run.dedupedFromRunId}`, scope.headers)).body : run;
  const qc = holder?.summaryJson?.qc;
  expect(qc, `run ${holder?.id} carries no QC summary: ${JSON.stringify(holder?.summaryJson)}`).toBeTruthy();
  return qc;
}

/** Save the launch's analysis as a workflow (from the evidence it minted); returns the saved template id. */
export async function saveAsWorkflow(api: Api, scope: TemplateScope, viewAnalysisId: string): Promise<string> {
  let evidenceId: string | undefined;
  for (let i = 0; i < 60 && !evidenceId; i++) {
    const list = asList((await api.get(`/api/v1/view-analyses/${viewAnalysisId}/evidences`, scope.headers)).body);
    evidenceId = list[0]?.id;
    if (!evidenceId) await sleep(POLL_MS);
  }
  if (!evidenceId) throw new Error(`no evidence was minted on ${viewAnalysisId}`);
  const saved = await api.post('/api/v1/workflows', { source: { kind: 'evidence', id: evidenceId } }, scope.headers);
  expect(saved.body.ok, JSON.stringify(saved.body)).toBe(true);
  return saved.body.templateId as string;
}
