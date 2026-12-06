import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureSite } from './sites';
import type { ActingClient } from './httpActor';

// UT-STAGE-457 (review round 1 live-run finding) — `GET /sites` forwards
// `{sites, total}` (`sites.service.ts:127-163`), never `{data: [...]}`.
test('ensureSite reuses an existing site found under the real {sites: [...]} envelope', async () => {
  let postCalled = false;
  const client = {
    async as(_identity: string, method: string, path: string) {
      if (method === 'GET' && path.startsWith('/api/v1/sites?search=')) {
        return { status: 200, ok: true, body: { sites: [{ id: 'site-1', name: 'Krakow' }], total: 1 }, raw: '' };
      }
      postCalled = true;
      return { status: 201, ok: true, body: { id: 'site-new' }, raw: '' };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  const result = await ensureSite(client, 'provisioner', 'org-1', 'Krakow');
  assert.deepEqual(result, { id: 'site-1', action: 'reused' });
  assert.equal(postCalled, false);
});

// UT-STAGE-458 — no match: creates, sending the organization scope via the
// `x-organization-id` header, never a body/query field.
test('ensureSite creates when no site matches, scoping the org via the header', async () => {
  const headersSeen: (Record<string, string> | undefined)[] = [];
  const client = {
    async as(_identity: string, method: string, path: string, _body?: unknown, headers?: Record<string, string>) {
      headersSeen.push(headers);
      if (method === 'GET') return { status: 200, ok: true, body: { sites: [], total: 0 }, raw: '' };
      return { status: 201, ok: true, body: { id: 'site-new' }, raw: '' };
    },
    async login() {},
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  const result = await ensureSite(client, 'provisioner', 'org-1', 'Malaga');
  assert.deepEqual(result, { id: 'site-new', action: 'created' });
  assert.ok(headersSeen.every((h) => h?.['x-organization-id'] === 'org-1'));
});
