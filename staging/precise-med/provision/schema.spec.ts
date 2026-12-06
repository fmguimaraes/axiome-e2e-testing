import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensurePublishedSchema, schemaMatches } from './schema';
import type { ActingClient } from './httpActor';
import type { SubjectSchemaColumn } from './types';

const COLUMNS: SubjectSchemaColumn[] = [{ key: 'site', label: 'Site', type: 'enum', required: true, enumValues: ['Krakow', 'Malaga'] }];

// UT-STAGE-346
test('schemaMatches is false when there is no active published schema yet', () => {
  assert.equal(schemaMatches(undefined, COLUMNS), false);
});

// UT-STAGE-347
test('schemaMatches is true when the active columns are byte-identical to the desired ones', () => {
  assert.equal(schemaMatches({ columns: COLUMNS }, COLUMNS), true);
});

// UT-STAGE-348
test('schemaMatches is false when a column differs', () => {
  const changed: SubjectSchemaColumn[] = [{ ...COLUMNS[0], required: false }];
  assert.equal(schemaMatches({ columns: COLUMNS }, changed), false);
});

// UT-STAGE-468 (live-run finding, beyond the original 7) — the server
// echoes a column's fields back in ITS OWN insertion order (verified
// against the real `GET .../subject-schema`: `key, type, min, max, label,
// category, required` for a number column), never the local
// `data/subject-schema.json` file's key order. A raw `JSON.stringify`
// comparison (the pre-fix check) never matched byte-identical content
// across insertion orders, so a second provisioning run always republished
// a new schema version — the one idempotency gap the live run's second
// pass caught.
test('schemaMatches is true for the same columns in a different key order (server echo order)', () => {
  const desired: SubjectSchemaColumn[] = [{ key: 'age', label: 'Age', type: 'number', unit: 'years', min: 18, max: 65, category: 'clinical', required: true }];
  const serverEchoed = [{ key: 'age', max: 65, min: 18, type: 'number', unit: 'years', label: 'Age', category: 'clinical', required: true }] as SubjectSchemaColumn[];
  assert.equal(schemaMatches({ columns: serverEchoed }, desired), true);
});

/** Captures every call's path + headers; `handlers` maps `METHOD PATH` to a body. */
function capturingClient(handlers: Record<string, unknown>): { client: ActingClient; calls: { method: string; path: string; body?: unknown; headers?: Record<string, string> }[] } {
  const calls: { method: string; path: string; body?: unknown; headers?: Record<string, string> }[] = [];
  const client = {
    async as(_identity: string, method: string, path: string, body?: unknown, headers?: Record<string, string>) {
      calls.push({ method, path, body, headers });
      const key = `${method} ${path}`;
      if (!(key in handlers)) throw new Error(`unexpected call ${key}`);
      return { status: 200, ok: true, body: handlers[key], raw: JSON.stringify(handlers[key]) };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  return { client, calls };
}

// UT-STAGE-438 — review round 1, finding 1 + finding 5. Real shape per
// `SubjectSchemaCurrentResponse` (`subject-schema.patterns.ts:82-87`):
// `activeVersion`, not `active`; reuse reads `schemaId` for the id.
test('ensurePublishedSchema reuses the published schema and sends X-Workspace-Id on the GET (finding 1/5)', async () => {
  const { client, calls } = capturingClient({
    'GET /api/v1/workspaces/ws-1/subject-schema': { workspaceId: 'ws-1', schemaId: 'schema-1', activeVersion: { version: 2, columns: COLUMNS }, draft: null },
  });
  const result = await ensurePublishedSchema(client, 'lead', 'ws-1', COLUMNS);
  assert.deepEqual(result, { id: 'schema-1', version: 2, action: 'reused' });
  assert.deepEqual(calls[0].headers, { 'X-Workspace-Id': 'ws-1' });
});

// UT-STAGE-439 — finding 1/5: a changed schema saves the draft with the
// server's own `draft.version` token (0 when no draft exists, EC3's own
// doc comment) and publishes with that value + 1, both carrying the header.
test('ensurePublishedSchema saves and publishes with the real draft-version token and X-Workspace-Id', async () => {
  const { client, calls } = capturingClient({
    'GET /api/v1/workspaces/ws-1/subject-schema': { workspaceId: 'ws-1', schemaId: null, activeVersion: null, draft: null },
    'PUT /api/v1/workspaces/ws-1/subject-schema/draft': { workspaceId: 'ws-1', schemaId: 'schema-1', draft: { version: 1, columns: COLUMNS } },
    'POST /api/v1/workspaces/ws-1/subject-schema/publish': { workspaceId: 'ws-1', schemaId: 'schema-1', activeVersion: { version: 1, columns: COLUMNS } },
  });
  const result = await ensurePublishedSchema(client, 'lead', 'ws-1', COLUMNS);
  assert.deepEqual(result, { id: 'schema-1', version: 1, action: 'published' });
  assert.ok(calls.every((c) => c.headers?.['X-Workspace-Id'] === 'ws-1'));
  assert.equal((calls[1].body as { expectedDraftVersion: number }).expectedDraftVersion, 0);
  assert.equal((calls[2].body as { expectedDraftVersion: number }).expectedDraftVersion, 1);
});
