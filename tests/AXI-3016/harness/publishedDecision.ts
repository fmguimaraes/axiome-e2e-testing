import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { approveSeededRules } from '../../AXI-1762/seeded-rule-approval';
import { type StoredFiles, storedFiles } from './objectStore';
import { addApprover, administrator, type ApiCaller, type Study } from './study';

const COMPARISON = { rule: 'STAT-MANN-WHITNEY-U', operationId: 'stats.mann_whitney_u' };
const SETTLED = /^(SUCCEEDED|DEDUPED|FAILED|CANCELED)$/;

/** One analysis step that ran for real, and where its result is stored. */
export interface ComparisonRun {
  analysisId: string;
  datasetId: string;
  runId: string;
  resultSnapshotId: string;
  /** The rows Axiome stored for the run, straight from the result dataset. */
  storedRows: Record<string, unknown>[];
}

export interface DecisionText {
  label: string;
  description: string;
}

interface Snapshot {
  id: string;
  origin: string;
  ruleRunId: string | null;
}

const settle = async <T>(read: () => Promise<T>, isReady: (value: T) => boolean): Promise<T> => {
  let latest = await read();
  await expect.poll(async () => isReady((latest = await read())), { timeout: 120_000 }).toBe(true);
  return latest;
};

/** Uploads a CSV file to the study's project and waits until it is ingested. */
async function ingestCsv({ api, workspaceId, organizationId, projectId }: Study, path: string): Promise<string> {
  const root = `/workspaces/${workspaceId}/datasets`;
  const file = { organizationId, originalFilename: `${randomUUID().slice(0, 8)}.csv`, contentType: 'text/csv' };
  const { dataset, presignedUrl } = await api.expectOk<{ dataset: { id: string }; presignedUrl: string }>('POST', root, file);
  const body = new Uint8Array(readFileSync(path));
  const upload = await fetch(presignedUrl, { method: 'PUT', headers: { 'content-type': 'text/csv' }, body });
  expect(upload.ok, `upload of ${path}: ${upload.status}`).toBe(true);
  await api.expectOk('PATCH', `${root}/${dataset.id}/finalize`);
  const status = () => api.expectOk<{ latestIngestion?: { status: string } }>('GET', `${root}/${dataset.id}`);
  const read = await settle(status, ({ latestIngestion }) => /^(ready|failed)$/.test(latestIngestion?.status ?? ''));
  expect(read.latestIngestion?.status).toBe('ready');
  await api.expectOk('POST', `/projects/${projectId}/datasets`, { datasetId: dataset.id });
  return dataset.id;
}

/** Compares two groups of the file with a Mann-Whitney test, the way the web app starts it. */
export async function compareGroups(study: Study, path: string, name: string): Promise<ComparisonRun> {
  const { api, projectId, workspaceId } = study;
  const rules = await approveSeededRules([COMPARISON.rule]);
  const datasetId = await ingestCsv(study, path);
  const { id: analysisId } = await api.expectOk<{ id: string }>('POST', '/view-analyses', { projectId, datasetId, name });
  const { id: snapshotId } = await api.expectOk<{ id: string }>('POST', '/view-analyses/snapshots', {
    viewAnalysisId: analysisId,
    filters: [],
  });
  // A new workspace has no right to the system rules yet, so the administrator runs the step.
  const admin = await administrator(study);
  const { ruleRunId } = await admin.expectOk<{ ruleRunId: string }>('POST', '/rule-runs', {
    ruleId: rules[COMPARISON.rule],
    runKind: 'STATISTICAL',
    operationId: COMPARISON.operationId,
    roleBindings: { groupColumn: 'arm' },
    pivot: { valueColumns: ['crp_mg_l'] },
    operationParams: { groupFrom: 'placebo', groupTo: 'axiomab' },
    scope: 'FILTERED',
    ...{ projectId, workspaceId, datasetId, snapshotId, viewAnalysisId: analysisId },
  });
  const readRun = () => admin.expectOk<{ status: string }>('GET', `/rule-runs/${ruleRunId}`);
  const run = await settle(readRun, ({ status }) => SETTLED.test(status));
  expect(run.status, JSON.stringify(run)).toBe('SUCCEEDED');
  return { analysisId, datasetId, runId: ruleRunId, ...(await storedResult(admin, analysisId, ruleRunId)) };
}

async function storedResult(api: ApiCaller, analysisId: string, runId: string) {
  const list = () =>
    api.expectOk<{ data: Snapshot[] }>('GET', `/view-analyses/${analysisId}/snapshots?page=1&limit=100`);
  const isResult = ({ origin, ruleRunId }: Snapshot) => origin === 'rule_derived' && ruleRunId === runId;
  const { data } = await settle(list, (page) => page.data.some(isResult));
  const result = data.find(isResult)!;
  const { rows } = await api.expectOk<{ rows: Record<string, unknown>[] }>('GET', `/rule-runs/${runId}/table?limit=50`);
  return { resultSnapshotId: result.id, storedRows: rows };
}

/** What holds the rows of the run. */
export const resultFiles = ({ workspaceId }: Study, { runId }: ComparisonRun): Promise<StoredFiles> =>
  storedFiles(workspaceId, (key) => key.includes(`/rule-runs/${runId}/`) && key.endsWith('.parquet'));

export interface CitedDecision {
  decisionId: string;
  evidenceVersionId: string;
}

/** A draft decision of the writer that cites the stored result of the run. */
export async function draftDecision(study: Study, run: ComparisonRun, text: DecisionText): Promise<CitedDecision> {
  const { api, projectId, workspaceId } = study;
  const evidence = await api.expectOk<{ id: string; currentVersionId: string }>('POST', '/view-analyses/evidences', {
    viewAnalysisId: run.analysisId,
    chartEntries: [chartOf(run)],
    title: text.label,
    createdBy: 'e2e-axi-3208',
  });
  const evidenceVersionId = evidence.currentVersionId;
  const { id } = await api.expectOk<{ id: string }>('POST', `/workspaces/${workspaceId}/decisions`, {
    ...text,
    type: 'biomarker_threshold',
    projectId,
    context: { intendedUse: 'RUO' },
    evidenceLinks: [{ evidenceId: evidence.id, evidenceVersionId }],
    evidenceValues: [],
  });
  return { decisionId: id, evidenceVersionId };
}

function chartOf({ datasetId, resultSnapshotId }: ComparisonRun) {
  const chartArtifactId = `spec-${randomUUID()}`;
  const frozenRender = {
    dataviewSpecId: chartArtifactId,
    datasetVersionId: datasetId,
    templateId: 'scatter_v1',
    templateVersion: '1',
    bindings: { x: 'arm', y: 'crp_mg_l' },
    params: {},
    payloadJson: { data: [{ type: 'scatter', x: [1, 2], y: [3, 4] }], layout: {} },
  };
  return { chartArtifactId, snapshotId: resultSnapshotId, datasetVersionId: datasetId, frozenRender };
}

/** Another member reviews the writer's decision, then approves it. */
export const approveDecision = (study: Study, cited: CitedDecision): Promise<void> => approveDecisions(study, [cited]);

export async function approveDecisions(study: Study, cited: CitedDecision[]): Promise<void> {
  const approver = await addApprover(study);
  for (const { decisionId } of cited) {
    const path = `/workspaces/${study.workspaceId}/decisions/${decisionId}/transition`;
    for (const targetStatus of ['reviewed', 'approved']) await approver.expectOk('POST', path, { targetStatus });
  }
}

/** A member who may approve takes the approval back. */
export async function withdrawDecision(study: Study, { decisionId }: CitedDecision): Promise<void> {
  const path = `/workspaces/${study.workspaceId}/decisions/${decisionId}/transition`;
  await (await addApprover(study)).expectOk('POST', path, { targetStatus: 'deprecated' });
}

/** Publishes the analysis with these approved decisions. Writers may not publish. */
export async function publishAnalysis(study: Study, run: ComparisonRun, cited: CitedDecision[]): Promise<void> {
  await (await administrator(study)).expectOk('POST', '/view-analyses/publish', {
    viewAnalysisId: run.analysisId,
    evidenceVersionIds: cited.map(({ evidenceVersionId }) => evidenceVersionId),
    decisionIds: cited.map(({ decisionId }) => decisionId),
    publishedBy: 'e2e-axi-3208',
  });
}

/** Takes the analysis back: what it published is no longer a source. */
export async function unpublishAnalysis(study: Study, { analysisId }: ComparisonRun): Promise<void> {
  const admin = await administrator(study);
  const path = `/view-analyses/${analysisId}/published-versions?page=1&limit=20&status=published`;
  const { data } = await admin.expectOk<{ data: { id: string }[] }>('GET', path);
  expect(data).toHaveLength(1);
  await admin.expectOk('PATCH', `/view-analyses/published-versions/${data[0]!.id}/unpublish`);
}
