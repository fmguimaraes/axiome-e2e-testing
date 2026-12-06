import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requireOk, requireSuccess, withReauth } from './httpActor';
import type { ActingClient } from './httpActor';

// UT-STAGE-349
test('withReauth re-logs in once on a 401 and retries the same call (EC11)', async () => {
  const calls: string[] = [];
  let attempt = 0;
  const inner = {
    async as(identity: string, method: string, path: string) {
      attempt++;
      calls.push(`${method} ${path}`);
      if (attempt === 1) return { status: 401, ok: false, body: undefined, raw: '' };
      return { status: 200, ok: true, body: { ok: true }, raw: '{}' };
    },
    async login(identity: string) {
      calls.push(`login ${identity}`);
    },
    async probe() {
      return { status: 404, ok: false, body: undefined, raw: '' };
    },
  } as unknown as ActingClient;
  const wrapped = withReauth(inner, new Map([['lead', { email: 'lead@axiome.example', password: 'x' }]]));
  const res = await wrapped.as<{ ok: boolean }>('lead', 'GET', '/api/v1/auth/me');
  assert.equal(res.status, 200);
  assert.deepEqual(calls, ['GET /api/v1/auth/me', 'login lead', 'GET /api/v1/auth/me']);
});

test('requireOk throws naming the status on a non-ok result', () => {
  assert.throws(() => requireOk({ status: 500, ok: false, body: undefined, raw: '' }, 'doing X'), /doing X failed \(status 500\)/);
});

test('requireSuccess does not require a response body', () => {
  assert.doesNotThrow(() => requireSuccess({ status: 200, ok: true, body: undefined, raw: '' }, 'doing X'));
});
