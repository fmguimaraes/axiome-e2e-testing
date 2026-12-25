import { expect } from '@playwright/test';
import { asList, sleep, workspaceHeader, type Api } from '../../AXI-1400/harness/api';
import { ensureAnalysis, ingestFixture, type Analysis, type Tenant } from '../../AXI-1400/harness/seed';

/**
 * AXI-2760 / AXI-2761 (epic AXI-2733, RBRC) — a fresh, self-contained QC scope per scenario.
 *
 * A governed limit is per WORKSPACE (`AnalysisPolicy`, append-only, latest version applies), so
 * every scenario gets its own workspace, project, ingested dataset and referent snapshot. A fresh
 * dataset is also a fresh dataset version, so a QC run never dedups onto another scenario's run
 * (the QC fingerprint keys on the referent's ingestion).
 *
 * Fixture: the AXI-1400 `grouped_comparisons.csv` — three arms (`arm` A/B/C) of 12 rows each, one
 * row per subject (`row_id`). So IMM-QC-12's per-arm distinct-subject count is 12 on every arm:
 * it passes the seeded floor of 10 and fails a governed floor of 15.
 */

export const FIXTURE = 'grouped_comparisons.csv';
export const QC_OPERATION = 'qc.rule_gate';
export const SUBJECTS_PER_ARM = 12;
/** IMM-QC-12's per-arm subject bindings (`<attributeKey>.<role>`, the AXI-1692 map). */
export const ARM_BINDINGS = Object.freeze({
  'min_arm_subjects.grouping': 'arm',
  'min_arm_subjects.subject': 'row_id',
});

const TERMINAL = new Set(['SUCCEEDED', 'FAILED', 'CANCELED', 'DEDUPED']);

export interface QcScope extends Tenant {
  datasetId: string;
  analysis: Analysis;
}

const unique = (label: string) => `${label} ${Date.now()}-${Math.floor(Math.random() * 100000)}`;

export async function ok<T = any>(res: Promise<{ status: number; body: T }>, label: string): Promise<T> {
  const r = await res;
  expect(r.status, `${label}: ${JSON.stringify(r.body)}`).toBeLessThan(300);
  return r.body;
}

/** The organization every scope is created under (reused by name). */
export async function ensureOrg(api: Api, name: string): Promise<string> {
  const orgs = asList((await api.get('/api/v1/organizations?limit=100')).body);
  const found = orgs.find((o: any) => o.name === name)?.id;
  return found ?? (await ok(api.post('/api/v1/organizations', { name, type: 'biotech' }), 'org')).id;
}

/** A fresh workspace + project with the fixture ingested, linked and given a referent snapshot. */
export async function makeQcScope(api: Api, orgId: string, label: string): Promise<QcScope> {
  const ws = await ok(api.post('/api/v1/workspaces', { name: unique(label), type: 'internal', ownerOrganizationId: orgId }), 'workspace');
  const workspaceId = ws.id as string;
  const headers = workspaceHeader(workspaceId);
  const project = await ok(api.post('/api/v1/projects', { name: unique(`${label} project`), workspaceId }, headers), 'project');
  const tenant: Tenant = { orgId, workspaceId, projectId: project.id, headers };
  const datasetId = await ingestFixture(api, tenant, FIXTURE);
  const analysis = await ensureAnalysis(api, tenant, unique(`${label} analysis`), datasetId);
  return { ...tenant, datasetId, analysis };
}

/** Append a policy version stating `qc.rule_gate` parameters as project defaults (unlocked). */
export async function stateQcPolicy(api: Api, scope: QcScope, values: Record<string, number>): Promise<void> {
  const entries = Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value, locked: false }]));
  await ok(api.post(`/api/v1/workspaces/${scope.workspaceId}/analysis-policy`, { entries: { [QC_OPERATION]: entries } }, scope.headers), 'author policy');
}

/** The body of a direct single-rule QC run on the scope's referent snapshot. */
export function qcRunBody(scope: QcScope, ruleId: string, operationParams: Record<string, unknown>) {
  return {
    ruleId,
    runKind: 'QC',
    operationId: QC_OPERATION,
    operationParams,
    projectId: scope.projectId,
    workspaceId: scope.workspaceId,
    datasetId: scope.datasetId,
    snapshotId: scope.analysis.snapshotId,
    viewAnalysisId: scope.analysis.analysisId,
  };
}

/** Submit a QC run, retrying only while the fresh referent is still being profiled. */
export async function submitQcRun(api: Api, scope: QcScope, body: Record<string, unknown>): Promise<string> {
  for (let attempt = 0; attempt < 30; attempt++) {
    const res = await api.post('/api/v1/rule-runs', body, scope.headers);
    if (res.status < 300) return (res.body.ruleRunId ?? res.body.id) as string;
    if (!(res.status === 400 && /profil/i.test(JSON.stringify(res.body)))) {
      throw new Error(`QC submit refused (${res.status}): ${JSON.stringify(res.body)}`);
    }
    await sleep(2000);
  }
  throw new Error('the referent never finished profiling');
}

/** Poll a run to a terminal status and return the row that holds the verdict (canonical for a DEDUPED row). */
export async function verdictRun(api: Api, scope: QcScope, ruleRunId: string): Promise<any> {
  for (let i = 0; i < 90; i++) {
    const rr = await api.get(`/api/v1/rule-runs/${ruleRunId}`, scope.headers);
    if (TERMINAL.has(rr.body?.status)) return canonical(api, scope, rr.body);
    await sleep(2000);
  }
  throw new Error(`run ${ruleRunId} did not reach a terminal status`);
}

async function canonical(api: Api, scope: QcScope, row: any): Promise<any> {
  if (row.status !== 'DEDUPED') return row;
  return ok(api.get(`/api/v1/rule-runs/${row.dedupedFromRunId}`, scope.headers), 'canonical run');
}

/** The QC summary a run stamped (`summaryJson.qc`, written by the in-process QC executor). */
export function qcSummaryOf(run: any): any {
  const qc = run?.summaryJson?.qc;
  expect(qc, `run ${run?.id} carries no QC summary: ${JSON.stringify(run?.summaryJson)}`).toBeTruthy();
  return qc;
}
