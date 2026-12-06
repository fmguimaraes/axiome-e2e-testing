/**
 * AXI-2904 (FR24, EC12). Launches Q1-Q5 and CQ1 once each, polls verdicts until every one reaches
 * `finished`, and reads each result page (EC12: always `page=1` — the listing 500s without it).
 * Mirrors MAG4's `runQuestions`/`readResultPage` (`tests/AXI-2630/reproduction/procedure.ts:333-390`),
 * read-only precedent, not imported directly (different SAP version path here).
 *
 * Routes: `POST /api/v1/projects/:p/saps/:s/versions/:v/questions/:q/launch`,
 * `GET .../versions/:v/verdicts`, `GET /api/v1/projects/:p/runs/:runId/result-page`.
 */
import { pollUntil } from '../../../tests/AXI-2598/harness/poll';
import { stopMismatch } from './errors';
import type { Caller } from './types';

export interface LaunchContext {
  projectId: string;
  sapId: string;
  sapVersionId: string;
}

export async function launchQuestion(caller: Caller, ctx: LaunchContext, questionId: string): Promise<string> {
  const url = `/api/v1/projects/${ctx.projectId}/saps/${ctx.sapId}/versions/${ctx.sapVersionId}/questions/${questionId}/launch`;
  const res = await caller.post<{ launched?: Array<{ runId: string }>; refused?: unknown[] }>('investigator', url, {});
  if ((res.body?.refused ?? []).length > 0) throw stopMismatch('launch', `question ${questionId} refused: ${JSON.stringify(res.body?.refused)}`);
  if (res.status !== 201 || (res.body?.launched ?? []).length !== 1) throw stopMismatch('launch', `POST .../launch expected 201 with one launched run, got ${res.status}`);
  return res.body!.launched![0].runId;
}

/**
 * AXI-2904 rework (review round 2, sweep). `GET .../versions/:v/verdicts` answers
 * `GetSapQuestionVerdictsResponse {sapVersionId, familyVerdicts, questions: SapQuestionVerdictView[]}`
 * (`axiome-back/libs/contracts/src/sap/sap-question-verdicts.contract.ts:56-84`): per question its
 * run `state` (`not_launched|running|failed|finished`), the PLAN `verdict`
 * (`met|not_met|not_tested|failed_to_run|pending|withheld`) and the linked `viewAnalysisId`.
 * FR24's "Q1 reads met, Q4 not_tested" is THIS verdict — not the result page's `verdicts[]`, which
 * are interpretation readings (`unbound|refused|proposed|accepted`, `result-page.contract.ts`
 * `ResultPageVerdict`), the field round 1 wrongly asserted on.
 */
export interface SapQuestionVerdictView {
  questionId: string;
  state: string;
  verdict: string;
  viewAnalysisId: string | null;
  governedRunId: string | null;
  mainPValue: number | null;
}

export interface VerdictsBody {
  familyVerdicts?: string;
  questions?: SapQuestionVerdictView[];
}

function failedQuestion(body: VerdictsBody | undefined): string | null {
  const failed = (body?.questions ?? []).filter((q) => q.state === 'failed');
  return failed.length > 0 ? `failed question(s): ${JSON.stringify(failed)}` : null;
}

/** PURE — every launched question finished AND the family verdicts computed (no `pending` left). */
export function verdictsSettled(body: VerdictsBody | undefined, questionCount: number): boolean {
  const questions = body?.questions ?? [];
  // Zero launched questions is nothing to wait for — never a vacuous "settled" (round 2, item 4's class).
  if (questionCount <= 0 || questions.length !== questionCount || !questions.every((q) => q.state === 'finished')) return false;
  return body?.familyVerdicts !== 'pending' && questions.every((q) => q.verdict !== 'pending');
}

/** FR24: waits until every launched question reaches `finished` with its verdict settled; returns the views. */
export async function waitForVerdicts(caller: Caller, ctx: LaunchContext, questionCount: number, timeoutMs = 900_000, intervalMs = 3000): Promise<SapQuestionVerdictView[]> {
  const url = `/api/v1/projects/${ctx.projectId}/saps/${ctx.sapId}/versions/${ctx.sapVersionId}/verdicts`;
  const polled = await pollUntil({
    timeoutMs,
    intervalMs,
    what: 'verdicts',
    read: () => caller.get<VerdictsBody>('investigator', url),
    fatal: (res) => failedQuestion(res.body),
    done: (res) => res.status === 200 && verdictsSettled(res.body, questionCount),
  });
  return polled.value.body?.questions ?? [];
}

/**
 * The served result page — `ResultPageResponse` (`libs/contracts/src/result-page/result-page.contract.ts`),
 * only the fields this module reads. Round 2: `results[].evidence` is `ResultPageEvidence` (method,
 * groupNs, ...), it carries NO evidence id/version (round 1 typed it `{id, version}`); the
 * evidence id is read from the run's analysis (`readAnalysisEvidence`). `analysisId` is the run's
 * view-analysis id, from its own `RunCreated` (`organization-service/src/result-page/result-page-run.reader.ts:49-50,136-140`).
 */
export interface ResultPageResult {
  operationId: string;
  ruleRunId?: string;
  rows?: Array<Record<string, unknown>>;
  run?: { snapshotId?: string | null; workspaceId?: string; operationParams?: unknown };
}

export interface ResultPage {
  runId?: string;
  state: string;
  analysisId?: string | null;
  results?: ResultPageResult[];
}

/** EC12: the snapshot/result listing 500s without `page`; every call here carries it explicitly. */
export function readResultPage(caller: Caller, projectId: string, runId: string, timeoutMs = 180_000, intervalMs = 2000) {
  const url = `/api/v1/projects/${projectId}/runs/${runId}/result-page?page=1`;
  return pollUntil({
    timeoutMs,
    intervalMs,
    what: 'result page',
    read: () => caller.get<ResultPage>('investigator', url),
    fatal: (res) => (['failed', 'source_no_access'].includes(res.body?.state ?? '') ? `page state ${res.body?.state}` : null),
    done: (res) => res.status === 200 && res.body?.state === 'ready',
  });
}

/** FR24: the question's own PLAN verdict, off `waitForVerdicts`' views, matched by question id. */
export function assertVerdict(questionKey: string, expected: string, questionId: string | undefined, verdicts: readonly SapQuestionVerdictView[]): void {
  const served = verdicts.find((v) => v.questionId === questionId)?.verdict;
  if (served !== expected) throw stopMismatch(`verdict ${questionKey}`, `expected plan verdict "${expected}", served "${String(served)}"`);
}

export interface AnalysisEvidence {
  id: string;
  version: number;
}

interface EvidenceListEnvelope {
  data?: Array<{ id: string; currentVersion?: { versionNumber?: number } | null }>;
}

/**
 * The analysis' first (oldest) evidence — what the result page's "Save as workflow" button cites
 * (`axiome-front/src/lib/resultPage/useResultEvidences.ts:16-29`, `components/resultPage/ResultEvidenceSection.tsx:95`):
 * `GET /api/v1/view-analyses/:id/evidences?page=1&limit=100` (`view-analyses.controller.ts:444`),
 * `{data, meta}`; version = `currentVersion.versionNumber` (`schema.prisma` `EvidenceVersion.versionNumber`).
 */
export async function readAnalysisEvidence(caller: Caller, analysisId: string): Promise<AnalysisEvidence | null> {
  const res = await caller.get<EvidenceListEnvelope>('investigator', `/api/v1/view-analyses/${analysisId}/evidences?page=1&limit=100`);
  if (res.status !== 200) throw stopMismatch('evidence list', `GET .../evidences?page=1 expected 200, got ${res.status}`);
  const first = res.body?.data?.[0];
  const version = first?.currentVersion?.versionNumber;
  return first && typeof version === 'number' ? { id: first.id, version } : null;
}
