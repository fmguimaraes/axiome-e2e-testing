import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensurePromotion, verifyPromotedFileShape } from './promotion';
import { ProvisionError } from './types';
import type { ActingClient } from './httpActor';

function scriptedClient(script: Record<string, { status: number; ok: boolean; body: unknown }>): { client: ActingClient; calls: { method: string; path: string; headers?: Record<string, string> }[] } {
  const calls: { method: string; path: string; headers?: Record<string, string> }[] = [];
  const client = {
    async as(_identity: string, method: string, path: string, _body?: unknown, headers?: Record<string, string>) {
      calls.push({ method, path, headers });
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
  return { client, calls };
}

// UT-STAGE-442 (review round 1, finding 7) — no `GET .../subjects/
// promotions?limit=1` route exists; the real mechanism is a dataset-list
// search on the promoted file's constant name, ordered `createdAt desc` by
// the service's own default (`datasets.service.ts:538-543`), with
// `X-Workspace-Id` on every call. Also pins the live-run G23 gap fallback:
// a non-null list `fileHash` is trusted as-is, no download needed.
test('ensurePromotion reuses the latest promoted dataset found via the dataset list, not a promotions list route', async () => {
  const { client, calls } = scriptedClient({
    'GET /api/v1/workspaces/ws-1/datasets?search=subjects_promotion.csv&limit=1': {
      status: 200,
      ok: true,
      body: { data: [{ id: 'ds-1', createdAt: '2026-12-01T00:00:00.000Z', version: 1, fileHash: 'hash-1' }] },
    },
  });
  const result = await ensurePromotion(client, 'lead', 'ws-1', ['subj-1'], undefined);
  assert.deepEqual(result, { promotionId: 'ds-1', datasetId: 'ds-1', version: 1, fileHash: 'hash-1', action: 'reused' });
  assert.ok(calls.every((c) => c.headers?.['X-Workspace-Id'] === 'ws-1'));
  assert.ok(calls.every((c) => !c.path.includes('/subjects/promotions')));
});

// UT-STAGE-443 (review round 1, finding 4) — the promotion CREATE response
// (`SubjectPromotionResponse`, `subject-promotion.service.ts:547-567`) has
// no `datasetVersion`/`fileHash`; both must be read back off the dataset.
test('ensurePromotion reads version/fileHash off the dataset after a fresh promotion (no reuse available)', async () => {
  const { client, calls } = scriptedClient({
    'GET /api/v1/workspaces/ws-1/datasets?search=subjects_promotion.csv&limit=1': { status: 200, ok: true, body: { data: [] } },
    'POST /api/v1/workspaces/ws-1/subjects/promotions': { status: 201, ok: true, body: { id: 'promo-1', datasetId: 'ds-new' } },
    'GET /api/v1/workspaces/ws-1/datasets/ds-new': { status: 200, ok: true, body: { version: 1, fileHash: 'hash-new' } },
  });
  const result = await ensurePromotion(client, 'lead', 'ws-1', ['subj-1'], '2026-12-06T00:00:00.000Z');
  assert.deepEqual(result, { promotionId: 'promo-1', datasetId: 'ds-new', version: 1, fileHash: 'hash-new', action: 'created' });
  assert.ok(calls.every((c) => c.headers?.['X-Workspace-Id'] === 'ws-1'));
});

// UT-STAGE-465 (live-run finding, proposed gap G23) — `Dataset.fileHash` is
// never computed for a promotion-created dataset (`subject-promotion.
// service.ts`'s `datasetData` never sets it, `datasets.service.ts:261-297`
// is the only writer); a `null` list/get value falls back to downloading
// the bytes and hashing them locally, never surfacing `fileHash: null`.
test('ensurePromotion downloads and hashes the bytes when the server fileHash is null (fresh promotion)', async () => {
  const bytes = 'subject_id,timepoint,timestamp,age\nKRK-001,baseline,2026-01-01,40\n';
  const { createHash } = await import('node:crypto');
  const expectedHash = createHash('sha256').update(bytes).digest('hex');
  const client = {
    async as(_identity: string, method: string, path: string) {
      if (method === 'GET' && path.includes('?search=')) return { status: 200, ok: true, body: { data: [] }, raw: '' };
      if (method === 'POST') return { status: 201, ok: true, body: { id: 'promo-1', datasetId: 'ds-new' }, raw: '' };
      if (method === 'GET' && path.endsWith('/datasets/ds-new')) return { status: 200, ok: true, body: { version: 1, fileHash: null }, raw: '' };
      if (method === 'GET' && path.endsWith('/download')) return { status: 200, ok: true, body: { url: 'https://example.local/blob', expiresIn: 60 }, raw: '' };
      throw new Error(`unscripted call ${method} ${path}`);
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => ({ ok: true, arrayBuffer: async () => Buffer.from(bytes) })) as unknown as typeof fetch;
  try {
    const result = await ensurePromotion(client, 'lead', 'ws-1', ['subj-1'], '2026-12-06T00:00:00.000Z');
    assert.equal(result.fileHash, expectedHash);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// UT-STAGE-444 — `verifyPromotedFileShape` (unchanged pure check), kept
// alongside the new HTTP-shape tests so the module's one pure export stays
// covered beside the rewritten orchestration.
test('verifyPromotedFileShape accepts the exact declared row count and header prefix', () => {
  const csv = 'subject_id,timepoint,timestamp,age\nKRK-001,baseline,2026-01-01,40\n';
  assert.equal(verifyPromotedFileShape(csv, 1), true);
  assert.throws(() => verifyPromotedFileShape(csv, 2), ProvisionError);
});
