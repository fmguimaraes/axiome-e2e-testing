import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isForbiddenWrite, noBindNoRun, StructuralTripwireError } from '../../tests/AXI-2598/harness/write-guard';
import type { HandoverClient } from '../../tests/AXI-2598/harness/http';

/**
 * UT-WRITEGUARD-2605-001 .. UT-WRITEGUARD-2605-012 (epic AXI-2598 — AXI-2605/AXI-2606, FR37,
 * requirement 4: "a fail-closed tripwire in all modes"). Pure coverage of `isForbiddenWrite`
 * and the client wrapper `noBindNoRun`. The forbidden shapes are the REAL, CURRENT routes read
 * through ADR-002 (no `SapRun`, no `SapDataBinding`): a dataset link/upload/mapping-columns under
 * `/datasets`, the `/normalize` recompute trigger, and a per-version question `/launch` (never the
 * removed `/saps/:id/runs`). No network, no live endpoint call. Run via `npm run harness:unit`.
 * See `UT.md`.
 */

function fakeClient(): HandoverClient {
  const calls: string[] = [];
  const ok = async (method: string, path: string) => {
    calls.push(`${method} ${path}`);
    return { status: 200, body: {} };
  };
  return {
    label: 'fake',
    get: (p) => ok('GET', p),
    post: (p) => ok('POST', p),
    put: (p) => ok('PUT', p),
    patch: (p) => ok('PATCH', p),
    delete: (p) => ok('DELETE', p),
    download: async () => ({ status: 200, contentType: '', filename: null, bytes: Buffer.alloc(0), headers: {} }),
    forbid: () => undefined,
  };
}

test('UT-WRITEGUARD-2605-001 — isForbiddenWrite blocks a dataset upload init path', () => {
  assert.equal(isForbiddenWrite('/api/v1/workspaces/ws1/datasets'), true);
});

test('UT-WRITEGUARD-2605-002 — isForbiddenWrite blocks a dataset finalize path', () => {
  assert.equal(isForbiddenWrite('/api/v1/workspaces/ws1/datasets/d1/finalize'), true);
});

test('UT-WRITEGUARD-2605-003 — isForbiddenWrite blocks the mapping/normalisation recompute trigger', () => {
  assert.equal(isForbiddenWrite('/api/v1/semantic-profiles/projects/p1/normalize'), true);
});

test('UT-WRITEGUARD-2605-004 — isForbiddenWrite blocks "Start run" (per-version question launch, ADR-002)', () => {
  assert.equal(isForbiddenWrite('/api/v1/projects/p1/saps/s1/versions/1/questions/q1/launch'), true);
});

test('UT-WRITEGUARD-2605-005 — isForbiddenWrite blocks a project-level run sub-resource (e.g. sign-off)', () => {
  assert.equal(isForbiddenWrite('/api/v1/projects/p1/runs/r1/sign-off'), true);
});

test('UT-WRITEGUARD-2605-006 — isForbiddenWrite does NOT block the plan/protocol/draft/finalise paths provisioning needs', () => {
  for (const path of [
    '/api/v1/projects/p1/study/protocol',
    '/api/v1/projects/p1/saps/draft',
    '/api/v1/projects/p1/saps/s1/draft/question-stubs',
    '/api/v1/projects/p1/saps/s1/draft/finalise',
    '/api/v1/semantic-profiles/projects/p1/variables/additions-profile',
    '/api/v1/projects',
  ]) {
    assert.equal(isForbiddenWrite(path), false, path);
  }
});

test('UT-WRITEGUARD-2605-007 — noBindNoRun lets a GET to a forbidden-looking path through (read-only is never blocked)', async () => {
  const client = noBindNoRun(fakeClient(), 'test');
  const res = await client.get('/api/v1/projects/p1/saps/s1/versions/1/questions/q1/launch');
  assert.equal(res.status, 200);
});

test('UT-WRITEGUARD-2605-008 — noBindNoRun throws on POST to a run-launch path, never reaching the wrapped client', async () => {
  const client = noBindNoRun(fakeClient(), 'test');
  await assert.rejects(() => client.post('/api/v1/projects/p1/saps/s1/versions/1/questions/q1/launch', {}), StructuralTripwireError);
});

test('UT-WRITEGUARD-2605-009 — noBindNoRun throws on DELETE to a forbidden path', async () => {
  const client = noBindNoRun(fakeClient(), 'test');
  await assert.rejects(() => client.delete('/api/v1/workspaces/ws1/datasets/d1'), StructuralTripwireError);
});

test('UT-WRITEGUARD-2605-010 — noBindNoRun lets a POST to an allowed provisioning path through', async () => {
  const client = noBindNoRun(fakeClient(), 'test');
  const res = await client.post('/api/v1/projects/p1/saps/draft', {});
  assert.equal(res.status, 200);
});

test('UT-WRITEGUARD-2605-011 — isForbiddenWrite blocks ADR-002\'s real "bind": POST /projects/:id/datasets (link)', () => {
  assert.equal(isForbiddenWrite('/api/v1/projects/p1/datasets'), true);
});

test('UT-WRITEGUARD-2605-012 — isForbiddenWrite does NOT block a plan question edit (PUT …/draft/questions/:id) — no false positive against /launch', () => {
  assert.equal(isForbiddenWrite('/api/v1/projects/p1/saps/s1/draft/questions/q1'), false);
});
