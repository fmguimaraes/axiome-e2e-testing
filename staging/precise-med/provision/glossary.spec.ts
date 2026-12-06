import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importDictionary } from './glossary';
import type { ActingClient } from './httpActor';

// UT-STAGE-450 (review round 1, finding 1) — `POST /workspaces/:id/glossary/
// import` is `WorkspaceGuard`-guarded (`glossary.controller.ts:86-88`) and
// needs `X-Workspace-Id`.
test('importDictionary sends X-Workspace-Id on the import call', async () => {
  let seenHeaders: Record<string, string> | undefined;
  const client = {
    async as(_identity: string, _method: string, _path: string, _body?: unknown, headers?: Record<string, string>) {
      seenHeaders = headers;
      return { status: 200, ok: true, body: undefined, raw: '' };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  const count = await importDictionary(client, 'lead', 'ws-1', [{ column_name: 'age', label: 'Age', description: 'Age in years', category: 'clinical' }]);
  assert.equal(count, 1);
  assert.deepEqual(seenHeaders, { 'X-Workspace-Id': 'ws-1' });
});

// UT-STAGE-467 (live-run finding, beyond the original 7) —
// `data-dictionary.import.json` is `{terms: [...]}`, never a bare array
// (`fixtureLoader.ts`'s pre-fix cast silently produced `dictionaryTerms.
// length === undefined` and a double-wrapped `{terms: {terms: [...]}}}`
// POST body); this pins that the body sent to the real route is the single-
// wrapped `{terms: GlossaryTermImport[]}` `ImportGlossaryTermsBodyDto`
// expects (`glossary-write.dto.ts`), with real snake_case `column_name`
// rows (`ImportGlossaryTermEntry`, `glossary.patterns.ts:116-123`).
test('importDictionary sends a single-wrapped {terms: [...]} body with column_name rows', async () => {
  let seenBody: unknown;
  const client = {
    async as(_identity: string, _method: string, _path: string, body?: unknown) {
      seenBody = body;
      return { status: 200, ok: true, body: undefined, raw: '' };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  await importDictionary(client, 'lead', 'ws-1', [{ column_name: 'age', label: 'Age', description: 'Age in years', category: 'clinical' }]);
  assert.deepEqual(seenBody, { terms: [{ column_name: 'age', label: 'Age', description: 'Age in years', category: 'clinical' }] });
});
