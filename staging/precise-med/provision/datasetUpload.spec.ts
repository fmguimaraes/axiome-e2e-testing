import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uploadDataset } from './datasetUpload';
import type { ActingClient } from './httpActor';

const ORIGINAL_FETCH = globalThis.fetch;

function scriptedClient(script: Record<string, { status: number; ok: boolean; body: unknown }>): { client: ActingClient; calls: { method: string; path: string; body?: unknown; headers?: Record<string, string> }[] } {
  const calls: { method: string; path: string; body?: unknown; headers?: Record<string, string> }[] = [];
  const client = {
    async as(_identity: string, method: string, path: string, body?: unknown, headers?: Record<string, string>) {
      calls.push({ method, path, body, headers });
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

// UT-STAGE-445 (review round 1, finding 1 + finding 6) — initiate + finalize
// both need `X-Workspace-Id` (`datasets.controller.ts:116,125-126`,
// class-guarded `WorkspaceGuard`), and a `siteId` on the meta travels
// straight through onto the initiate body (`InitiateUploadBodyDto.siteId`,
// `dataset-write.dto.ts:31`) — no separate PATCH call.
test('uploadDataset sends X-Workspace-Id on initiate and finalize, and forwards siteId on initiate', async () => {
  globalThis.fetch = (async () => ({ ok: true })) as unknown as typeof fetch;
  try {
    const { client, calls } = scriptedClient({
      'POST /api/v1/workspaces/ws-con/datasets': { status: 201, ok: true, body: { dataset: { id: 'ds-copy' }, presignedUrl: 'https://s3.example/put' } },
      'PATCH /api/v1/workspaces/ws-con/datasets/ds-copy/finalize': { status: 200, ok: true, body: undefined },
    });
    const result = await uploadDataset(client, 'lead', 'ws-con', Buffer.from('a,b\n1,2\n'), {
      originalFilename: 'krakow-promoted-v1.csv',
      contentType: 'text/csv',
      sourceSystem: 'PRECISE-MED Krakow centre workspace',
      siteId: 'site-consortium-krk',
    });
    assert.equal(result.datasetId, 'ds-copy');
    assert.equal(result.reused, false);
    const initiateCall = calls.find((c) => c.method === 'POST');
    const finalizeCall = calls.find((c) => c.method === 'PATCH');
    assert.deepEqual(initiateCall?.headers, { 'X-Workspace-Id': 'ws-con' });
    assert.deepEqual(finalizeCall?.headers, { 'X-Workspace-Id': 'ws-con' });
    assert.equal((initiateCall?.body as { siteId?: string }).siteId, 'site-consortium-krk');
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
  }
});

// UT-STAGE-466 (live-run finding, beyond the original 7) — EC3's 409
// `DUPLICATE_DATASET_CONTENT` is thrown by FINALIZE (`datasets.service.ts:
// 246-300`'s content-hash check), never by initiate (which always 201s a
// fresh pending row); the pre-fix code checked for the 409 on the wrong
// call and crashed `requireSuccess`-ing a legitimate finalize dedup 409.
test('uploadDataset reuses the existing dataset on a finalize-time DUPLICATE_DATASET_CONTENT 409', async () => {
  globalThis.fetch = (async () => ({ ok: true })) as unknown as typeof fetch;
  try {
    const { client } = scriptedClient({
      'POST /api/v1/workspaces/ws-con/datasets': { status: 201, ok: true, body: { dataset: { id: 'ds-pending' }, presignedUrl: 'https://s3.example/put' } },
      'PATCH /api/v1/workspaces/ws-con/datasets/ds-pending/finalize': {
        status: 409,
        ok: false,
        body: { errorCode: 'DUPLICATE_DATASET_CONTENT', details: { existingDatasetId: 'ds-original' } },
      },
    });
    const result = await uploadDataset(client, 'lead', 'ws-con', Buffer.from('a,b\n1,2\n'), {
      originalFilename: 'krakow-promoted-v1.csv',
      contentType: 'text/csv',
      sourceSystem: 'PRECISE-MED Krakow centre workspace',
    });
    assert.equal(result.datasetId, 'ds-original');
    assert.equal(result.reused, true);
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
  }
});
