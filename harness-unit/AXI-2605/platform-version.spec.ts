import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchPlatformVersion } from '../../tests/AXI-2598/harness/platform-version';

/**
 * UT-PLATVER-2605-001 .. UT-PLATVER-2605-004 (epic AXI-2598 — AXI-2605, FR33/AC16). Covers
 * `fetchPlatformVersion` against a stubbed `global.fetch` — no real network call. Run via
 * `npm run harness:unit`. See `UT.md`.
 */

function withFetch<T>(impl: typeof fetch, body: () => Promise<T>): Promise<T> {
  const original = global.fetch;
  (global as any).fetch = impl;
  return body().finally(() => {
    (global as any).fetch = original;
  });
}

test('UT-PLATVER-2605-001 — fetchPlatformVersion reports the composed version and hash on 200', async () => {
  const res = await withFetch(
    (async () => ({ ok: true, json: async () => ({ platform: { version: '1.2.3+bc.0.4', hash: 'abcdef' }, back: { service: 'axiome-back', version: '1.2.3', buildSha: 'deadbee', reachable: true }, biocompute: { service: 'axiome-bio-compute', version: '0.4', buildSha: null, reachable: true } }) })) as any,
    () => fetchPlatformVersion('http://localhost:3000'),
  );
  assert.equal(res.ok, true);
  assert.equal(res.platformVersion, '1.2.3+bc.0.4');
  assert.equal(res.platformHash, 'abcdef');
  assert.equal(res.back?.buildSha, 'deadbee');
});

test('UT-PLATVER-2605-002 — fetchPlatformVersion names the HTTP status when the endpoint answers non-200', async () => {
  const res = await withFetch((async () => ({ ok: false, status: 503, json: async () => ({}) })) as any, () => fetchPlatformVersion('http://localhost:3000'));
  assert.equal(res.ok, false);
  assert.match(res.reason ?? '', /503/);
});

test('UT-PLATVER-2605-003 — fetchPlatformVersion names the cause when the target is unreachable, never throws', async () => {
  const res = await withFetch((async () => {
    throw new TypeError('fetch failed');
  }) as any, () => fetchPlatformVersion('http://localhost:3000'));
  assert.equal(res.ok, false);
  assert.match(res.reason ?? '', /unreachable/);
});

test('UT-PLATVER-2605-004 — fetchPlatformVersion always names the frontend-build gap (FR33 scope)', async () => {
  const res = await withFetch((async () => ({ ok: true, json: async () => ({ platform: { version: 'v', hash: 'h' }, back: {}, biocompute: {} }) })) as any, () => fetchPlatformVersion('http://localhost:3000'));
  assert.match(res.note, /frontend/);
});
