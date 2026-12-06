import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureTimepoints } from './timepoints';
import type { ActingClient } from './httpActor';

// UT-STAGE-451 (review round 1, finding 1) — `/workspaces/:id/subject-
// timepoints` is `WorkspaceGuard`-guarded (`subject-timepoints.controller.ts:67-69`)
// and needs `X-Workspace-Id` on both the list and create calls.
test('ensureTimepoints sends X-Workspace-Id on list and create', async () => {
  const headersSeen: (Record<string, string> | undefined)[] = [];
  let created = 0;
  const client = {
    async as(_identity: string, method: string, _path: string, _body?: unknown, headers?: Record<string, string>) {
      headersSeen.push(headers);
      if (method === 'GET') return { status: 200, ok: true, body: { timepoints: [], total: 0 }, raw: '' };
      created++;
      return { status: 201, ok: true, body: { id: `tp-${created}` }, raw: '' };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  const result = await ensureTimepoints(client, 'lead', 'ws-1');
  assert.deepEqual(result, { baseline: 'tp-1', week8: 'tp-2' });
  assert.ok(headersSeen.every((h) => h?.['X-Workspace-Id'] === 'ws-1'));
});

// UT-STAGE-462 (review round 1 live-run finding) — the real list response is
// `{timepoints, total}` (`subject-timepoint.patterns.ts:51-54`), never a bare
// array; a pre-existing timepoint must be found inside `.timepoints` and
// reused, never recreated.
test('ensureTimepoints reuses existing timepoints from the wrapped {timepoints,total} envelope', async () => {
  let createCalls = 0;
  const client = {
    async as(_identity: string, method: string) {
      if (method === 'GET') {
        return {
          status: 200,
          ok: true,
          body: {
            timepoints: [
              { id: 'tp-existing-baseline', name: 'baseline', ordinal: 0 },
              { id: 'tp-existing-week8', name: 'week8', ordinal: 1 },
            ],
            total: 2,
          },
          raw: '',
        };
      }
      createCalls++;
      return { status: 201, ok: true, body: { id: 'should-not-be-created' }, raw: '' };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  const result = await ensureTimepoints(client, 'lead', 'ws-1');
  assert.deepEqual(result, { baseline: 'tp-existing-baseline', week8: 'tp-existing-week8' });
  assert.equal(createCalls, 0);
});
