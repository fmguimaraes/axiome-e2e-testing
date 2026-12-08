import type { Api } from './api';
import { asList } from './api';
import type { Tenant } from './tenant';

/**
 * AXI-2945 (epic AXI-2913 — FR116, FR118, SI-042, SI-068, SI-045, SI-067).
 *
 * Drives the guided flow purely over the gateway API, never the browser (FR116:
 * "start the question in the guided flow through the API (question → reading →
 * template match → plan → run)"). The question-reading leg runs on the recorded
 * LLM transport (FR118) — `GUIDED_ANALYSIS_LLM_TRANSPORT=recorded` is the suite's
 * default env (SDLC.md § E2E Testing Strategy), never set to `live` here.
 *
 * Routes used (axiome-back apps/gateway/src/proxy):
 *   POST /api/v1/guided-analysis/question-reading/read
 *   POST /api/v1/guided-analysis/plan
 *   POST /api/v1/guided-analysis/execute
 *   GET  /api/v1/guided-analysis/plans/:id (poll for completion)
 */

/** Upload a synthetic fixture's CSV content directly (no file on disk) and link it to the project. */
export async function uploadCsvAndLink(api: Api, t: Tenant, filename: string, csv: string): Promise<string> {
  const init = await api.post(
    `/api/v1/workspaces/${t.workspaceId}/datasets`,
    { organizationId: t.orgId, originalFilename: filename, contentType: 'text/csv' },
    t.headers,
  );
  const datasetId = init.body.dataset.id;
  const put = await fetch(init.body.presignedUrl, {
    method: 'PUT',
    headers: { 'content-type': 'text/csv' },
    body: csv,
  });
  if (!put.ok) throw new Error(`presigned PUT of ${filename} failed (${put.status})`);
  const fin = await api.post(`/api/v1/workspaces/${t.workspaceId}/datasets/${datasetId}/finalize`, undefined, t.headers);
  if (fin.status >= 300) throw new Error(`finalize ${filename} failed (${fin.status})`);
  await waitForIngestion(api, t, datasetId, filename);
  await api.post(`/api/v1/projects/${t.projectId}/datasets`, { datasetId }, t.headers);
  return datasetId;
}

async function waitForIngestion(api: Api, t: Tenant, datasetId: string, filename: string): Promise<void> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const d = await api.get(`/api/v1/workspaces/${t.workspaceId}/datasets/${datasetId}`, t.headers);
    const status = d.body?.latestIngestion?.status;
    if (status === 'ready') return;
    if (status === 'failed') throw new Error(`ingestion of ${filename} failed`);
    await sleep(2_000);
  }
  throw new Error(`ingestion of ${filename} timed out`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export interface GuidedRunResult {
  operationsRun: string[];
  numericAnswers: Record<string, number>;
  branch?: string;
  sentence?: string;
  status: string;
}

/**
 * Run one question end to end: read → plan → execute → poll for completion.
 * Returns the run's observable facts for the caller to assert against the
 * fixture's known-by-construction expected answer.
 */
export async function runGuidedQuestion(api: Api, t: Tenant, question: string, datasetId: string): Promise<GuidedRunResult> {
  const read = await api.post(
    '/api/v1/guided-analysis/question-reading/read',
    { question, projectId: t.projectId },
    t.headers,
  );
  if (read.status >= 300) throw new Error(`question-reading/read failed (${read.status}): ${JSON.stringify(read.body)}`);

  const plan = await api.post(
    '/api/v1/guided-analysis/plan',
    { projectId: t.projectId, reading: read.body, datasetId },
    t.headers,
  );
  if (plan.status >= 300) throw new Error(`guided-analysis/plan failed (${plan.status}): ${JSON.stringify(plan.body)}`);

  const exec = await api.post('/api/v1/guided-analysis/execute', { projectId: t.projectId, planId: plan.body.id }, t.headers);
  if (exec.status >= 300) throw new Error(`guided-analysis/execute failed (${exec.status}): ${JSON.stringify(exec.body)}`);

  return pollForCompletion(api, t, exec.body.runId ?? exec.body.id);
}

async function pollForCompletion(api: Api, t: Tenant, runId: string): Promise<GuidedRunResult> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const res = await api.get(`/api/v1/guided-analysis/plans/${runId}`, t.headers);
    const status = res.body?.status;
    if (status === 'completed' || status === 'failed') {
      return {
        status,
        operationsRun: asList(res.body?.operationsRun ?? res.body?.steps),
        numericAnswers: res.body?.numericAnswers ?? {},
        branch: res.body?.branch,
        sentence: res.body?.sentence,
      };
    }
    await sleep(2_000);
  }
  throw new Error(`guided run ${runId} timed out`);
}

/** Within-tolerance numeric comparison for a fixture's known-by-construction answer. */
export function withinTolerance(actual: number, expected: number, tolerance: number): boolean {
  return Math.abs(actual - expected) <= tolerance;
}
