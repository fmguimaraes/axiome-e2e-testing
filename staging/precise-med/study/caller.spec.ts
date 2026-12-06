import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DryRunCaller } from './caller';
import type { CallResult } from './types';

class FakeReader {
  readonly calls: Array<{ actor: string; path: string }> = [];
  get<T = unknown>(actor: 'lead' | 'investigator', path: string): Promise<CallResult<T>> {
    this.calls.push({ actor, path });
    return Promise.resolve({ status: 200, body: { ok: true } as unknown as T });
  }
}

// UT-STAGE-358: DryRunCaller delegates every GET to the reader unchanged.
test('UT-STAGE-358: DryRunCaller.get delegates to the injected reader', async () => {
  const reader = new FakeReader();
  const caller = new DryRunCaller(reader);
  const res = await caller.get('investigator', '/api/v1/projects/p1');
  assert.deepEqual(reader.calls, [{ actor: 'investigator', path: '/api/v1/projects/p1' }]);
  assert.deepEqual(res.body, { ok: true });
});

// UT-STAGE-359: a POST never reaches the network; it is recorded and answered with a synthetic 200.
test('UT-STAGE-359: DryRunCaller.post is a no-op that records what it would send', async () => {
  const caller = new DryRunCaller(new FakeReader());
  const res = await caller.post('lead', '/api/v1/projects', { name: 'x' });
  assert.equal(res.status, 200);
  assert.deepEqual(caller.wouldHaveWritten, [{ actor: 'lead', method: 'POST', path: '/api/v1/projects', body: { name: 'x' } }]);
});

test('DryRunCaller.dryRun reads true', () => {
  assert.equal(new DryRunCaller(new FakeReader()).dryRun, true);
});

// UT-STAGE-360: PUT and PATCH are both no-ops too, each recorded with its own method (no write ever reaches the stack).
test('UT-STAGE-360: DryRunCaller.put and .patch are no-ops recorded with their method', async () => {
  const caller = new DryRunCaller(new FakeReader());
  await caller.put('investigator', '/api/v1/x', { a: 1 });
  await caller.patch('lead', '/api/v1/y');
  assert.deepEqual(
    caller.wouldHaveWritten.map((w) => w.method),
    ['PUT', 'PATCH'],
  );
});

// UT-STAGE-496 (round 3): DELETE (the unlink) is a dry-run no-op too, recorded, never sent.
test('UT-STAGE-496: DryRunCaller.delete is a no-op recorded with its method', async () => {
  const reader = new FakeReader();
  const caller = new DryRunCaller(reader);
  const res = await caller.delete('lead', '/api/v1/projects/p/datasets/d');
  assert.equal(res.status, 200);
  assert.deepEqual(caller.wouldHaveWritten, [{ actor: 'lead', method: 'DELETE', path: '/api/v1/projects/p/datasets/d', body: undefined }]);
  assert.equal(reader.calls.length, 0);
});
