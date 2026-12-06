import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureSubjectsAndRows } from './subjectsAndRows';
import type { ActingClient } from './httpActor';
import type { ParticipantRecordRow, SubjectSchemaColumn } from './types';

const TIMEPOINTS = { baseline: 'tp-baseline', week8: 'tp-week8' };
const ROWS: ParticipantRecordRow[] = [{ subject_id: 'KRK-001', timepoint: 'baseline', age: '40' }];
const SCHEMA_COLUMNS: SubjectSchemaColumn[] = [{ key: 'age', label: 'Age', type: 'number', required: true }];

function scriptedClient(script: Record<string, { status: number; ok: boolean; body: unknown }>): { client: ActingClient; headersSeen: (Record<string, string> | undefined)[] } {
  const headersSeen: (Record<string, string> | undefined)[] = [];
  const client = {
    async as(_identity: string, method: string, path: string, _body?: unknown, headers?: Record<string, string>) {
      headersSeen.push(headers);
      const key = `${method} ${path}`;
      const res = script[key];
      if (!res) throw new Error(`unscripted call ${key}`);
      return { ...res, raw: JSON.stringify(res.body) };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  return { client, headersSeen };
}

// UT-STAGE-448 (review round 1, finding 1 + live-run finding) — every
// subjects/rows call needs `X-Workspace-Id` (`subjects.controller.ts:74-76`,
// `subject-rows.controller.ts:60-62`, both `WorkspaceGuard`-guarded); the
// real list envelope is `{rows, total}` with `{state, value}` cells
// (`subject-row.patterns.ts:75-78`, `subject-row-validation.patterns.ts:46-57`).
// Also pins the NFR6 fix: no row changed -> `anyRecordChanged` is false, so
// `ensurePromotion` can take the reuse branch instead of "now" on every run.
test('ensureSubjectsAndRows sends X-Workspace-Id on every call and reports no change when rows are already stored', async () => {
  const { client, headersSeen } = scriptedClient({
    'GET /api/v1/workspaces/ws-1/subjects?limit=200': { status: 200, ok: true, body: { subjects: [{ id: 'subj-1', code: 'KRK-001' }], total: 1 } },
    'GET /api/v1/workspaces/ws-1/subjects/subj-1/rows': {
      status: 200,
      ok: true,
      body: { rows: [{ timepointId: 'tp-baseline', cells: { age: { state: 'present', value: 40 } }, currentVersion: 1 }], total: 1 },
    },
  });
  const result = await ensureSubjectsAndRows(client, 'lead', 'ws-1', TIMEPOINTS, ROWS, SCHEMA_COLUMNS);
  assert.equal(result.anyRecordChanged, false);
  assert.ok(headersSeen.every((h) => h?.['X-Workspace-Id'] === 'ws-1'));
});

// UT-STAGE-449 — creating a new subject (not just a changed cell) also
// counts as a change for FR14's reuse decision.
test('ensureSubjectsAndRows reports a change when a new subject had to be created', async () => {
  const { client } = scriptedClient({
    'GET /api/v1/workspaces/ws-1/subjects?limit=200': { status: 200, ok: true, body: { subjects: [], total: 0 } },
    'POST /api/v1/workspaces/ws-1/subjects': { status: 201, ok: true, body: { id: 'subj-new' } },
    'GET /api/v1/workspaces/ws-1/subjects/subj-new/rows': { status: 200, ok: true, body: { rows: [], total: 0 } },
    'PUT /api/v1/workspaces/ws-1/subjects/subj-new/rows/tp-baseline': { status: 200, ok: true, body: undefined },
  });
  const result = await ensureSubjectsAndRows(client, 'lead', 'ws-1', TIMEPOINTS, ROWS, SCHEMA_COLUMNS);
  assert.equal(result.anyRecordChanged, true);
});

// UT-STAGE-463 — the PUT body carries the EC3 `expectedVersion` token
// (`UpsertSubjectRowDto` — required, `Min(0)`) and `{state,value}` cells,
// never the pre-fix flat-string `cells` shape.
test('ensureSubjectsAndRows sends {state,value} cells and expectedVersion on the row PUT', async () => {
  let seenBody: unknown;
  const client = {
    async as(_identity: string, method: string, path: string, body?: unknown) {
      if (method === 'GET' && path.endsWith('/subjects?limit=200')) return { status: 200, ok: true, body: { subjects: [{ id: 'subj-1', code: 'KRK-001' }], total: 1 }, raw: '' };
      if (method === 'GET') return { status: 200, ok: true, body: { rows: [], total: 0 }, raw: '' };
      seenBody = body;
      return { status: 200, ok: true, body: undefined, raw: '' };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  await ensureSubjectsAndRows(client, 'lead', 'ws-1', TIMEPOINTS, ROWS, SCHEMA_COLUMNS);
  assert.deepEqual(seenBody, {
    cells: { age: { state: 'present', value: 40 } },
    reason: 'PRECISE-MED demo provisioning (AXI-2903)',
    expectedVersion: 0,
  });
});

// UT-STAGE-464 (review round 1 live-run finding) — `ListSubjectsResponse`
// (`subject.patterns.ts:100-103`) is `{subjects, total}`, never `{data}`;
// reading `.data` always got `[]` and re-POSTed every pre-existing subject,
// 409ing on a second run. A subject found by code is reused, never recreated.
test('ensureSubjectsAndRows reuses an existing subject found under {subjects: [...]}, never re-creates it', async () => {
  let createCalls = 0;
  const client = {
    async as(_identity: string, method: string, path: string) {
      if (method === 'GET' && path.endsWith('/subjects?limit=200')) return { status: 200, ok: true, body: { subjects: [{ id: 'subj-1', code: 'KRK-001' }], total: 1 }, raw: '' };
      if (method === 'GET') return { status: 200, ok: true, body: { rows: [{ timepointId: 'tp-baseline', cells: { age: { state: 'present', value: 40 } }, currentVersion: 1 }], total: 1 }, raw: '' };
      createCalls++;
      return { status: 201, ok: true, body: { id: 'should-not-be-created' }, raw: '' };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  const result = await ensureSubjectsAndRows(client, 'lead', 'ws-1', TIMEPOINTS, ROWS, SCHEMA_COLUMNS);
  assert.equal(createCalls, 0);
  assert.deepEqual(result.subjectIds, ['subj-1']);
  assert.equal(result.anyRecordChanged, false);
});
