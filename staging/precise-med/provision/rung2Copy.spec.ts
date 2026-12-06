import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyPromotedDatasetToConsortium } from './rung2Copy';
import { ProvisionError } from './types';
import type { ActingClient } from './httpActor';
import type { OriginPointer } from './rung2';

const ORIGINAL_FETCH = globalThis.fetch;

// sha256('a,b\n1,2\n') — the download test's actual downloaded bytes;
// `uploadDataset`'s reuse path hashes what it just downloaded (never the
// pre-existing dataset's stored hash), so the fixture's fileHash must match it.
const ORIGIN: OriginPointer = {
  organizationId: 'org-krk',
  workspaceId: 'ws-krk',
  datasetId: 'ds-krk',
  version: 3,
  fileHash: '492d5ea496056f1a6a6592241032fab764c321596317930b4fa0e1e8bc3b7470',
  sharedBy: 'user-lead',
  sharedAt: '2026-12-06T10:00:00.000Z',
};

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

// UT-STAGE-446 (review round 1, finding 3 + finding 1; live-run finding on
// WHERE the dedup 409 lands) — the download response is `{url, expiresIn}`
// (`datasets.service.ts:624-648`), not `downloadUrl`, the GET needs
// `X-Workspace-Id`, and EC3's `DUPLICATE_DATASET_CONTENT` 409 is thrown by
// FINALIZE (`datasets.service.ts:246-300`), never by initiate.
test('copyPromotedDatasetToConsortium downloads via the real {url} field with X-Workspace-Id', async () => {
  globalThis.fetch = (async (input: unknown) => {
    if (input === 'https://s3.example/get') return { ok: true, arrayBuffer: async () => Buffer.from('a,b\n1,2\n') } as unknown as Response;
    if (input === 'https://s3.example/put') return { ok: true } as unknown as Response;
    return { ok: true, arrayBuffer: async () => Buffer.alloc(0) } as unknown as Response;
  }) as unknown as typeof fetch;
  try {
    const { client, calls } = scriptedClient({
      'GET /api/v1/workspaces/ws-krk/datasets/ds-krk/download': { status: 200, ok: true, body: { url: 'https://s3.example/get', expiresIn: 900 } },
      'GET /api/v1/workspaces/ws-con/datasets?search=krakow-promoted-v3.csv&page=1&limit=100': { status: 200, ok: true, body: { data: [] } },
      'POST /api/v1/workspaces/ws-con/datasets': { status: 201, ok: true, body: { dataset: { id: 'ds-pending' }, presignedUrl: 'https://s3.example/put' } },
      'PATCH /api/v1/workspaces/ws-con/datasets/ds-pending/finalize': {
        status: 409,
        ok: false,
        body: { errorCode: 'DUPLICATE_DATASET_CONTENT', details: { existingDatasetId: 'ds-copy' } },
      },
    });
    const result = await copyPromotedDatasetToConsortium(client, 'lead', 'krakow', 'ws-con', ORIGIN, 'krakow-promoted-v3.csv', 'site-consortium-krk');
    assert.equal(result.datasetId, 'ds-copy');
    assert.equal(result.action, 'reused');
    const downloadCall = calls.find((c) => c.path.includes('/download'));
    assert.deepEqual(downloadCall?.headers, { 'X-Workspace-Id': 'ws-krk' });
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
  }
});

// UT-STAGE-447 — the copy hash check still refuses a mismatch (unchanged
// decision logic, re-pinned through the fixed download/upload path).
test('copyPromotedDatasetToConsortium refuses when the copy hash does not match the origin', async () => {
  globalThis.fetch = (async () => ({ ok: true, arrayBuffer: async () => Buffer.from('different-bytes') }) as unknown as Response) as unknown as typeof fetch;
  try {
    const { client } = scriptedClient({
      'GET /api/v1/workspaces/ws-krk/datasets/ds-krk/download': { status: 200, ok: true, body: { url: 'https://s3.example/get', expiresIn: 900 } },
      'GET /api/v1/workspaces/ws-con/datasets?search=krakow-promoted-v3.csv&page=1&limit=100': { status: 200, ok: true, body: { data: [] } },
      'POST /api/v1/workspaces/ws-con/datasets': { status: 201, ok: true, body: { dataset: { id: 'ds-copy' }, presignedUrl: 'https://s3.example/put' } },
      'PATCH /api/v1/workspaces/ws-con/datasets/ds-copy/finalize': { status: 200, ok: true, body: undefined },
    });
    await assert.rejects(
      () => copyPromotedDatasetToConsortium(client, 'lead', 'krakow', 'ws-con', ORIGIN, 'krakow-promoted-v3.csv', 'site-consortium-krk'),
      ProvisionError,
    );
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
  }
});
