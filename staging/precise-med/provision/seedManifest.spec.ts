import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertNoSecrets, serializeSeedManifest } from './seedManifest';

// UT-STAGE-338
test('assertNoSecrets passes a payload with no credential-shaped key', () => {
  assert.doesNotThrow(() => assertNoSecrets('{"users":{"lead":{"id":"u1","roles":["editor"]}}}'));
});

// UT-STAGE-339
test('assertNoSecrets throws on a "password" key anywhere in the payload (AC11/NFR4)', () => {
  assert.throws(() => assertNoSecrets('{"password":"x"}'), /forbidden key/);
});

// UT-STAGE-340
test('assertNoSecrets throws on an "email" key', () => {
  assert.throws(() => assertNoSecrets('{"email":"lead@axiome.example"}'), /forbidden key/);
});

// UT-STAGE-341
test('serializeSeedManifest refuses to serialize a manifest someone mistakenly widened with a token field', () => {
  const manifest = { schemaVersion: 1, token: 'abc' } as unknown as Parameters<typeof serializeSeedManifest>[0];
  assert.throws(() => serializeSeedManifest(manifest), /forbidden key/);
});
