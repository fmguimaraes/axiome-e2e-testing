import { rowToCellsPayload, rowUnchanged } from './decisions';
import { requireOk, workspaceHeaders, type ActingClient, type IdentityKey } from './httpActor';
import { ExitCode, ProvisionError } from './types';
import type { ParticipantRecordRow, SubjectSchemaColumn } from './types';
import type { TimepointIds } from './timepoints';

/**
 * FR13 — "create the 40 subjects by code, and write the 80 records with
 * `PUT .../subjects/:id/rows/:timepointId`, skipping a record whose stored
 * values already equal the file". Routes:
 * `GET/POST /api/v1/workspaces/:id/subjects` (`subjects.controller.ts:74-76`),
 * `GET/PUT /api/v1/workspaces/:id/subjects/:subjectId/rows/:timepointId`
 * (`subject-rows.controller.ts:60-62`) — both class-guarded `WorkspaceGuard`
 * + `@RequireWorkspace()`, needing `X-Workspace-Id` (review round 1).
 */
interface SubjectSummary {
  id: string;
  code: string;
}

export interface SubjectAndRowCounts {
  subjectCount: number;
  recordCount: number;
  subjectIds: string[];
  /** FR14's "no record changed since it" fact, for `ensurePromotion` — true
   *  only when at least one row was actually written this run (a new
   *  subject was created or `upsertRowIfChanged` found a real diff), never
   *  "now" on every run (which would defeat NFR6 reuse on a second run). */
  anyRecordChanged: boolean;
}

export async function ensureSubjectsAndRows(
  client: ActingClient,
  actor: IdentityKey,
  workspaceId: string,
  timepoints: TimepointIds,
  rows: ParticipantRecordRow[],
  schemaColumns: SubjectSchemaColumn[],
): Promise<SubjectAndRowCounts> {
  const columnsByKey = new Map(schemaColumns.map((c) => [c.key, c]));
  const codes = [...new Set(rows.map((r) => r.subject_id))];
  const { byCode: subjectIdByCode, anyCreated } = await ensureSubjects(client, actor, workspaceId, codes);
  let recordCount = 0;
  let anyRowChanged = false;
  for (const row of rows) {
    const subjectId = subjectIdByCode.get(row.subject_id);
    if (!subjectId) throw new ProvisionError(ExitCode.ContractMismatch, `row for unknown subject code "${row.subject_id}"`);
    const timepointId = row.timepoint === 'baseline' ? timepoints.baseline : timepoints.week8;
    if (await upsertRowIfChanged(client, actor, workspaceId, subjectId, timepointId, row, columnsByKey)) anyRowChanged = true;
    recordCount++;
  }
  return { subjectCount: subjectIdByCode.size, recordCount, subjectIds: [...subjectIdByCode.values()], anyRecordChanged: anyCreated || anyRowChanged };
}

async function ensureSubjects(client: ActingClient, actor: IdentityKey, workspaceId: string, codes: string[]): Promise<{ byCode: Map<string, string>; anyCreated: boolean }> {
  const existing = await listSubjects(client, actor, workspaceId);
  const byCode = new Map(existing.map((s) => [s.code, s.id]));
  let anyCreated = false;
  for (const code of codes) {
    if (byCode.has(code)) continue;
    byCode.set(code, await createSubject(client, actor, workspaceId, code));
    anyCreated = true;
  }
  return { byCode, anyCreated };
}

/**
 * Live-run finding (beyond the original 7) — `ListSubjectsResponse`
 * (`libs/contracts/src/subject/subject.patterns.ts:100-103`) is
 * `{subjects, total}`, never `{data}`; reading `.data` silently got `[]`
 * every time and re-POSTed every already-existing subject (409).
 */
async function listSubjects(client: ActingClient, actor: IdentityKey, workspaceId: string): Promise<SubjectSummary[]> {
  const res = await client.as<{ subjects: SubjectSummary[]; total: number }>(actor, 'GET', `/api/v1/workspaces/${workspaceId}/subjects?limit=200`, undefined, workspaceHeaders(workspaceId));
  return res.body?.subjects ?? [];
}

async function createSubject(client: ActingClient, actor: IdentityKey, workspaceId: string, code: string): Promise<string> {
  const res = await client.as<{ id: string }>(
    actor,
    'POST',
    `/api/v1/workspaces/${workspaceId}/subjects`,
    { code, reason: 'PRECISE-MED demo provisioning (AXI-2903)' },
    workspaceHeaders(workspaceId),
  );
  return requireOk(res, `creating subject "${code}"`).id;
}

/** Returns whether a write was actually sent (false = skipped, unchanged). */
async function upsertRowIfChanged(
  client: ActingClient,
  actor: IdentityKey,
  workspaceId: string,
  subjectId: string,
  timepointId: string,
  row: ParticipantRecordRow,
  columnsByKey: Map<string, SubjectSchemaColumn>,
): Promise<boolean> {
  const stored = await currentRow(client, actor, workspaceId, subjectId, timepointId);
  if (stored !== undefined && rowUnchanged(row, stored.cells, columnsByKey)) return false;
  const cells = rowToCellsPayload(row, columnsByKey);
  const res = await client.as(
    actor,
    'PUT',
    `/api/v1/workspaces/${workspaceId}/subjects/${subjectId}/rows/${timepointId}`,
    { cells, reason: 'PRECISE-MED demo provisioning (AXI-2903)', expectedVersion: stored?.currentVersion ?? 0 },
    workspaceHeaders(workspaceId),
  );
  if (res.status === 400) {
    // EC8 — a schema/record type mismatch is named, never silently coerced.
    throw new ProvisionError(ExitCode.ContractMismatch, `row upsert rejected for subject ${subjectId} / timepoint ${timepointId} (status 400): ${res.raw}`);
  }
  if (!res.ok) throw new Error(`row upsert failed for subject ${subjectId} / timepoint ${timepointId} (status ${res.status})`);
  return true;
}

interface StoredRow {
  cells: Record<string, { state: string; value?: unknown }>;
  currentVersion: number;
}

/**
 * Live-run finding (beyond the original 7) — `ListSubjectRowsResponse`
 * (`libs/contracts/src/subject/subject-row.patterns.ts:75-78`) is
 * `{rows: SubjectDataRowResponse[], total: number}`, never a bare array;
 * each row's `cells` is `{key: {state, value}}` (never flat strings), and
 * `currentVersion` is the EC3 `expectedVersion` token the next PUT must echo
 * (0 = "I expect no row yet", `UpsertSubjectRowDto`).
 */
async function currentRow(
  client: ActingClient,
  actor: IdentityKey,
  workspaceId: string,
  subjectId: string,
  timepointId: string,
): Promise<StoredRow | undefined> {
  const res = await client.as<{ rows: { timepointId: string; cells: Record<string, { state: string; value?: unknown }>; currentVersion: number }[]; total: number }>(
    actor,
    'GET',
    `/api/v1/workspaces/${workspaceId}/subjects/${subjectId}/rows`,
    undefined,
    workspaceHeaders(workspaceId),
  );
  const row = (res.body?.rows ?? []).find((r) => r.timepointId === timepointId);
  return row ? { cells: row.cells, currentVersion: row.currentVersion } : undefined;
}
