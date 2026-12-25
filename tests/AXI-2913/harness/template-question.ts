import { test } from '@playwright/test';
import { asList, sleep, type Api } from '../../AXI-1400/harness/api';
import type { Tenant } from '../../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../../AXI-1604/harness/anchor-dataset';
import {
  OPENING_TEMPLATES_PATH,
  compileTemplate,
  drainGoverned,
  submitGoverned,
} from '../../AXI-2308/harness/opening-templates';
import { serveCarriers } from './carriers';

/**
 * AXI-2945 (epic AXI-2913 — FR116, FR118; @SI-042, @SI-045, @SI-068). Drives ONE acceptance
 * question through a built-in guided ROUTE over the gateway, never the browser:
 *
 *   question → POST question-reading/read (recorded transport, FR118)
 *            → POST opening-templates/match  (the route's template must be eligible for the data)
 *            → POST opening-templates/compile (the declared template + parameters + the question)
 *            → POST governed-execution/submit → poll governed-execution/status until settled
 *            → GET  projects/:p/runs/:run/result-page (each operation's result rows and verdicts)
 *
 * The reading is RECORDED (no paid model call): `assertRecordedTransport` refuses to run the
 * suite against a backend whose own transport statement is not `recorded`. The reading does not
 * choose the template — the scenario declares it, the matcher must find it eligible, and the
 * compile is LLM-free (the B<n> routes are Guided-only template shapes).
 *
 * Built on the proven harnesses of the route specs (AXI-1400 api/tenant, AXI-1604 anchoring,
 * AXI-2308 compile/submit/drain); `ingestCsvContent` is AXI-2308's upload with generated content.
 */

const INGEST_TIMEOUT_MS = 90_000;
const POLL_MS = 2_000;
const TRANSPORT_PATH = '/api/v1/guided-analysis/llm-transport';
/** Annotation type carrying the question-reading status (`answered`, `recording_missing`, …). */
export const READING_ANNOTATION = 'question-reading';
const INTERPRETATION_NODE_SUFFIX = '__interpretation';

/** FR118: the serving backend states its own transport; anything but `recorded` stops the suite. */
export async function assertRecordedTransport(api: Api, t: Tenant): Promise<void> {
  const res = await api.get(TRANSPORT_PATH, t.headers);
  if (res.status >= 300 || res.body?.mode !== 'recorded') {
    throw new Error(`FR118: the backend LLM transport is ${JSON.stringify(res.body)}, not recorded — refusing to run`);
  }
}

/** Upload generated CSV content once per workspace (reused by filename), link it, return its id. */
export async function ingestCsvContent(api: Api, t: Tenant, filename: string, csv: string): Promise<string> {
  const existing = await api.get(`/api/v1/workspaces/${t.workspaceId}/datasets?search=${encodeURIComponent(filename)}`, t.headers);
  const prior = asList(existing.body).find(
    (d: any) => d.originalFilename === filename && d.availability === 'available' && d.latestIngestion?.status === 'ready',
  );
  const datasetId = prior ? (prior.id as string) : await uploadAndFinalize(api, t, filename, csv);
  const linked = asList((await api.get(`/api/v1/projects/${t.projectId}/datasets`, t.headers)).body).some(
    (l: any) => l.datasetId === datasetId,
  );
  if (!linked) await api.post(`/api/v1/projects/${t.projectId}/datasets`, { datasetId }, t.headers);
  return datasetId;
}

async function uploadAndFinalize(api: Api, t: Tenant, filename: string, csv: string): Promise<string> {
  const init = await api.post(`/api/v1/workspaces/${t.workspaceId}/datasets`, {
    organizationId: t.orgId, originalFilename: filename, contentType: 'text/csv',
  }, t.headers);
  const datasetId = init.body?.dataset?.id;
  if (!datasetId) throw new Error(`upload init of ${filename} returned no dataset (${init.status}): ${JSON.stringify(init.body)}`);
  const put = await fetch(init.body.presignedUrl, { method: 'PUT', headers: { 'content-type': 'text/csv' }, body: csv });
  if (!put.ok) throw new Error(`presigned PUT of ${filename} failed (${put.status})`);
  const fin = await api.patch(`/api/v1/workspaces/${t.workspaceId}/datasets/${datasetId}/finalize`, undefined, t.headers);
  // AXI-3194: the workspace refuses a byte-identical upload (409) and names the dataset that already
  // holds those bytes — two scenarios generating the same seeded table share that one dataset.
  const sameBytes = fin.status === 409 ? (fin.body?.details?.existingDatasetId as string | undefined) : undefined;
  if (sameBytes) return waitForReady(api, t, sameBytes, filename);
  if (fin.status >= 300) throw new Error(`finalize ${filename} failed (${fin.status}): ${JSON.stringify(fin.body)}`);
  return waitForReady(api, t, datasetId, filename);
}

async function waitForReady(api: Api, t: Tenant, datasetId: string, filename: string): Promise<string> {
  const deadline = Date.now() + INGEST_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const d = await api.get(`/api/v1/workspaces/${t.workspaceId}/datasets/${datasetId}`, t.headers);
    const status = d.body?.latestIngestion?.status;
    if (status === 'ready') return datasetId;
    if (status === 'failed') throw new Error(`ingestion of ${filename} failed`);
    await sleep(POLL_MS);
  }
  throw new Error(`ingestion of ${filename} timed out`);
}

export async function ingestAndAnchor(api: Api, t: Tenant, filename: string, csv: string): Promise<{ datasetId: string; dataset: AnchoredDataset }> {
  const datasetId = await ingestCsvContent(api, t, filename, csv);
  const dataset = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
  if (!dataset) throw new Error(`${filename} could not be anchored`);
  return { datasetId, dataset };
}

export interface TemplateQuestion {
  question: string;
  templateId: string;
  datasetId: string;
  dataset: AnchoredDataset;
  /** The template's slots, by name (the compile parameters); `datasetId` is added here. */
  parameters: Record<string, unknown>;
  /** AXI-2943 plan steps (derive / latent_class) placed before the template's own nodes. */
  planSteps?: unknown[];
  /** Operations whose boot-seeded carriers must be served (an owner act, D15) before the run. */
  operations: readonly string[];
}

export interface TemplateResult {
  operationId: string;
  ruleRunId: string;
  rows: Array<Record<string, unknown>>;
  summary: Record<string, unknown> | null;
}

export interface TemplateRun {
  reading: any;
  plannedOperations: string[];
  /** Every DETERMINISTIC governed node's final status (profile, plan steps, operations). */
  nodeStatuses: string[];
  /**
   * The interpretation node's status. A guided run ends with its interpretation AWAITING_APPROVAL
   * (the human sign-off gate) — never an operation that failed to run, so it is kept apart from
   * `nodeStatuses` (AXI-3194, found on the first isolated run).
   */
  interpretationStatus: string | null;
  /** The operation of every result the result page serves (one tab per operation run). */
  operationsRun: string[];
  results: TemplateResult[];
  /** The result page's verdict panel (AXI-3202): one entry per verdict the template declares. */
  verdicts: unknown[];
}

/** Run one question end to end; throws with the server's own body at the first refusal. */
export async function runTemplateQuestion(api: Api, t: Tenant, q: TemplateQuestion): Promise<TemplateRun> {
  // AXI-3194: the reading route requires the project datasets the question is read against
  // (`assertWellFormedQuestionRequest`: `datasets` must be a non-empty list of planner schemas).
  const read = await api.post(
    '/api/v1/guided-analysis/question-reading/read',
    { projectId: t.projectId, question: q.question, datasets: [q.dataset] },
    t.headers,
  );
  if (read.status >= 300) throw new Error(`question-reading/read refused (${read.status}): ${JSON.stringify(read.body)}`);
  // The reading never chooses the template (the scenario declares it), so a recorded-transport
  // miss does not stop the run — but it is never hidden: the run report lists every reading status.
  test.info().annotations.push({ type: READING_ANNOTATION, description: String(read.body?.status ?? 'none') });

  const match = await api.post(`${OPENING_TEMPLATES_PATH}/match`, { projectId: t.projectId, dataset: q.dataset }, t.headers);
  const offered = (asList(match.body) as any[]).find((m) => m.templateId === q.templateId);
  if (!offered?.eligible) throw new Error(`${q.templateId} is not eligible for this data: ${JSON.stringify(offered ?? match.body)}`);

  const parameters = { datasetId: q.datasetId, ...q.parameters };
  const compiled = q.planSteps
    ? await api.post(`${OPENING_TEMPLATES_PATH}/compile`, {
        projectId: t.projectId, dataset: q.dataset, templateId: q.templateId, parameters, question: q.question, planSteps: q.planSteps,
      }, t.headers)
    : await compileTemplate(api, t, q.dataset, q.templateId, parameters);
  if (compiled.status >= 300 || compiled.body?.ok !== true) {
    throw new Error(`${q.templateId} compile refused (${compiled.status}): ${JSON.stringify(compiled.body)}`);
  }
  const plan = compiled.body.plan;
  const plannedOperations = (plan.nodes as any[]).filter((n) => n.operation).map((n) => n.operation.operationId as string);

  await serveCarriers(q.operations); // D15: the scenario is skipped here, with its reason, when refused
  const runId = await submitGoverned(api, t, plan, q.datasetId);
  const settled = await drainGoverned(api, t, runId);
  const page = await api.get(`/api/v1/projects/${t.projectId}/runs/${runId}/result-page`, t.headers);
  if (page.status >= 300) throw new Error(`result-page refused (${page.status}): ${JSON.stringify(page.body)}`);
  const results: TemplateResult[] = (page.body?.results ?? []).map((r: any) => ({
    operationId: r.operationId,
    ruleRunId: r.ruleRunId,
    rows: r.rows ?? [],
    summary: r.summary ?? null,
  }));
  return {
    reading: read.body,
    plannedOperations,
    nodeStatuses: settled.nodes.filter((n) => !isInterpretationNode(n.nodeId)).map((n) => n.status),
    interpretationStatus: settled.nodes.find((n) => isInterpretationNode(n.nodeId))?.status ?? null,
    operationsRun: results.map((r) => r.operationId),
    results,
    verdicts: Array.isArray(page.body?.verdicts) ? page.body.verdicts : [],
  };
}

/** The result rows of the one result produced by `operationId` (empty when it did not run). */
export function rowsOf(run: TemplateRun, operationId: string): Array<Record<string, unknown>> {
  return run.results.find((r) => r.operationId === operationId)?.rows ?? [];
}

/** The governed interpretation (sign-off) node: `<runId>__interpretation`. */
export function isInterpretationNode(nodeId: string): boolean {
  return nodeId.endsWith(INTERPRETATION_NODE_SUFFIX);
}

/** Every node settled as run (a refusal or failure is a failed scenario, never a pass). */
export function allNodesRan(run: TemplateRun): boolean {
  return run.nodeStatuses.length > 0 && run.nodeStatuses.every((s) => s === 'SUCCEEDED' || s === 'REUSED');
}

/** Whether some numeric cell of `rows` equals one of `expected` within `tolerance` (naming-free oracle check). */
export function rowsCarry(rows: ReadonlyArray<Record<string, unknown>>, expected: readonly number[], tolerance: number): boolean {
  return rows.some((row) =>
    Object.values(row).some((v) => typeof v === 'number' && expected.some((e) => Math.abs(v - e) <= tolerance)),
  );
}

/** Whether some cell of `rows` is exactly `value` (a level, taxon, population or set name). */
export function rowsMention(rows: ReadonlyArray<Record<string, unknown>>, value: string): boolean {
  return rows.some((row) => Object.values(row).includes(value));
}

/**
 * For a derived column: every `{key, value}` expected pair appears as a row whose `keyColumn` is
 * `key` and whose `valueColumn` is within `tolerance`. Returns the keys that do not.
 */
export function missingDerived(
  rows: ReadonlyArray<Record<string, unknown>>,
  keyColumn: string,
  valueColumn: string,
  expected: ReadonlyArray<{ sample_id: string; value: number }>,
  tolerance: number,
): string[] {
  return expected
    .filter((e) => !rows.some((r) => r[keyColumn] === e.sample_id && typeof r[valueColumn] === 'number' && Math.abs((r[valueColumn] as number) - e.value) <= tolerance))
    .map((e) => e.sample_id);
}
