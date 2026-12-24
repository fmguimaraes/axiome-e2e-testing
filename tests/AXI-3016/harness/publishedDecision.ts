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
  /** Where the file of the dataset was put, and a corrected one goes. */
  uploadUrl: string;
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

/** Puts the file of a dataset, the first or a corrected one, and waits until it is ingested. */
async function ingest({ api, workspaceId }: Study, datasetId: string, uploadUrl: string, csv: string): Promise<void> {
  const root = `/workspaces/${workspaceId}/datasets/${datasetId}`;
  const read = () => api.expectOk<{ latestIngestion?: { id: string; status: string } }>('GET', root);
  const before = (await read()).latestIngestion?.id;
  const upload = await fetch(uploadUrl, { method: 'PUT', headers: { 'content-type': 'text/csv' }, body: csv });
  expect(upload.ok, `upload to ${datasetId}: ${upload.status}`).toBe(true);
  await api.expectOk('PATCH', `${root}/finalize`);
  const { latestIngestion } = await settle(
    read,
    ({ latestIngestion: now }) => now?.id !== before && /^(ready|failed)$/.test(now?.status ?? ''),
  );
  expect(latestIngestion?.status).toBe('ready');
}

/** Uploads a CSV file to the study's project. */
async function uploadCsv(study: Study, csv: string): Promise<{ datasetId: string; uploadUrl: string }> {
  const { api, workspaceId, organizationId, projectId } = study;
  const file = { organizationId, originalFilename: `${randomUUID().slice(0, 8)}.csv`, contentType: 'text/csv' };
  const { dataset, presignedUrl: uploadUrl } = await api.expectOk<{ dataset: { id: string }; presignedUrl: string }>(
    ...(['POST', `/workspaces/${workspaceId}/datasets`, file] as const),
  );
  await ingest(study, dataset.id, uploadUrl, csv);
  await api.expectOk('POST', `/projects/${projectId}/datasets`, { datasetId: dataset.id });
  return { datasetId: dataset.id, uploadUrl };
}

/** Compares two groups of the file with a Mann-Whitney test, the way the web app starts it. */
export async function compareGroups(study: Study, path: string, name: string, change = (csv: string) => csv): Promise<ComparisonRun> {
  const { api, projectId } = study;
  const uploaded = await uploadCsv(study, change(readFileSync(path, 'utf8')));
  const { datasetId } = uploaded;
  const { id: analysisId } = await api.expectOk<{ id: string }>('POST', '/view-analyses', { projectId, datasetId, name });
  return compare(study, { ...uploaded, analysisId });
}

/** The same comparison in the same analysis, of a corrected file of the same dataset. */
export async function compareCorrected(study: Study, run: ComparisonRun, csv: string, filters: object[]): Promise<ComparisonRun> {
  await ingest(study, run.datasetId, run.uploadUrl, csv);
  return compareSlice(study, run, filters);
}

/** Another comparison of the same groups in the same analysis: Axiome gives it the same title. */
export const compareTheOtherWay = (study: Study, run: ComparisonRun): Promise<ComparisonRun> =>
  compare(study, run, { groupFrom: 'axiomab', groupTo: 'placebo' });

/** The same comparison in the same analysis, of these rows only. */
export const compareSlice = (study: Study, run: ComparisonRun, filters: object[]): Promise<ComparisonRun> =>
  compare(study, run, PLACEBO_FIRST, filters);

const PLACEBO_FIRST = { groupFrom: 'placebo', groupTo: 'axiomab' };
type Compared = Pick<ComparisonRun, 'analysisId' | 'datasetId' | 'uploadUrl'>;

async function compare(
  study: Study,
  { analysisId, datasetId, uploadUrl }: Compared,
  operationParams = PLACEBO_FIRST,
  filters: object[] = [],
): Promise<ComparisonRun> {
  const { api, projectId, workspaceId } = study;
  const rules = await approveSeededRules([COMPARISON.rule]);
  const { id: snapshotId } = await api.expectOk<{ id: string }>('POST', '/view-analyses/snapshots', {
    viewAnalysisId: analysisId,
    filters,
  });
  // A new workspace has no right to the system rules yet, so the administrator runs the step.
  const admin = await administrator(study);
  const { ruleRunId } = await admin.expectOk<{ ruleRunId: string }>('POST', '/rule-runs', {
    ruleId: rules[COMPARISON.rule],
    runKind: 'STATISTICAL',
    operationId: COMPARISON.operationId,
    roleBindings: { groupColumn: 'arm' },
    pivot: { valueColumns: ['crp_mg_l'] },
    operationParams,
    scope: 'FILTERED',
    ...{ projectId, workspaceId, datasetId, snapshotId, viewAnalysisId: analysisId },
  });
  const readRun = () => admin.expectOk<{ status: string }>('GET', `/rule-runs/${ruleRunId}`);
  const run = await settle(readRun, ({ status }) => SETTLED.test(status));
  expect(run.status, JSON.stringify(run)).toBe('SUCCEEDED');
  return { analysisId, datasetId, uploadUrl, runId: ruleRunId, ...(await storedResult(admin, analysisId, ruleRunId)) };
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

/** A version of an evidence. */
export interface Citation {
  evidenceId: string;
  evidenceVersionId: string;
}

/** Evidence of the writer that cites the stored result of the run. */
export async function citeResult({ api }: Study, run: ComparisonRun, title: string): Promise<Citation> {
  const evidence = await api.expectOk<{ id: string; currentVersionId: string }>('POST', '/view-analyses/evidences', {
    viewAnalysisId: run.analysisId,
    chartEntries: [chartOf(run)],
    title,
    createdBy: 'e2e-axi-3208',
  });
  return { evidenceId: evidence.id, evidenceVersionId: evidence.currentVersionId };
}

/** The next version of that evidence, which cites this run instead. */
export async function citeInstead({ api }: Study, { evidenceId }: Citation, run: ComparisonRun): Promise<Citation> {
  const change = { chartEntries: [chartOf(run)] };
  const { currentVersionId } = await api.expectOk<{ currentVersionId: string }>(
    ...(['PATCH', `/view-analyses/evidences/${evidenceId}`, change] as const),
  );
  return { evidenceId, evidenceVersionId: currentVersionId };
}

/** A draft decision of the writer that cites the stored result of the run. */
export async function draftDecision(study: Study, run: ComparisonRun, text: DecisionText): Promise<CitedDecision> {
  const [cited] = await draftDecisionOn(study, [await citeResult(study, run, text.label)], text);
  return cited!;
}

/** One draft decision on all these citations, given once with each of them. */
export async function draftDecisionOn(study: Study, evidenceLinks: Citation[], text: DecisionText): Promise<CitedDecision[]> {
  const { api, projectId, workspaceId } = study;
  const { id: decisionId } = await api.expectOk<{ id: string }>('POST', `/workspaces/${workspaceId}/decisions`, {
    ...text,
    type: 'biomarker_threshold',
    projectId,
    context: { intendedUse: 'RUO' },
    evidenceLinks,
    evidenceValues: [],
  });
  return evidenceLinks.map(({ evidenceVersionId }) => ({ decisionId, evidenceVersionId }));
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
    evidenceVersionIds: [...new Set(cited.map(({ evidenceVersionId }) => evidenceVersionId))],
    decisionIds: [...new Set(cited.map(({ decisionId }) => decisionId))],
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
