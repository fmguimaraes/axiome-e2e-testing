import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashManifestFiles, sha256File, sha256Hex, verifyManifestHashes } from './manifestVerify';
import type { DataManifest } from './types';

// Keys are relative to `data/`, as the real area-A manifest declares them
// (verified against `axiome-docs/demo/precise-med/data/manifest.json` on
// main) — `verifyManifestHashes` itself is key-shape-agnostic (it just
// compares whatever keys it's handed), but the fixture now matches the
// real artifact instead of a self-consistent-but-wrong "data/"-prefixed
// shape (review round 1 live-run finding, `manifestVerify.ts:hashManifestFiles`).
const MANIFEST: DataManifest = {
  seed: 20261206,
  generator: 'generate_synthetic.py',
  files: { 'krakow/participant-records.csv': 'abc123', 'subject-schema.json': 'def456' },
};

// UT-STAGE-305
test('verifyManifestHashes returns no mismatch when every actual hash matches', () => {
  const mismatches = verifyManifestHashes(MANIFEST, {
    'krakow/participant-records.csv': 'abc123',
    'subject-schema.json': 'def456',
  });
  assert.deepEqual(mismatches, []);
});

// UT-STAGE-306
test('verifyManifestHashes names the file and both hashes on a mismatch', () => {
  const mismatches = verifyManifestHashes(MANIFEST, {
    'krakow/participant-records.csv': 'WRONG',
    'subject-schema.json': 'def456',
  });
  assert.deepEqual(mismatches, [{ file: 'krakow/participant-records.csv', expected: 'abc123', actual: 'WRONG' }]);
});

// UT-STAGE-307
test('verifyManifestHashes reports a missing file as "missing", not a thrown error', () => {
  const mismatches = verifyManifestHashes(MANIFEST, { 'krakow/participant-records.csv': 'abc123' });
  assert.deepEqual(mismatches, [{ file: 'subject-schema.json', expected: 'def456', actual: 'missing' }]);
});

// UT-STAGE-308
test('sha256Hex is deterministic for the same bytes', () => {
  const a = sha256Hex(Buffer.from('hello'));
  const b = sha256Hex(Buffer.from('hello'));
  assert.equal(a, b);
  assert.equal(a.length, 64);
});

// UT-STAGE-452 (review round 1 live-run finding) — `hashManifestFiles` must
// hash `dir/data/<key>`, never `dir/<key>`: the real manifest's keys are
// relative to the `data/` directory the manifest itself lives in
// (`loadManifest` reads `dir/data/manifest.json`), confirmed against
// `axiome-docs/demo/precise-med/data/manifest.json` on main.
test('hashManifestFiles hashes dir/data/<key>, not dir/<key>', () => {
  const dir = mkdtempSync(join(tmpdir(), 'axi2903-manifest-'));
  mkdirSync(join(dir, 'data', 'krakow'), { recursive: true });
  writeFileSync(join(dir, 'data', 'krakow', 'participant-records.csv'), 'content');
  const manifest: DataManifest = { seed: 1, generator: 'test', files: { 'krakow/participant-records.csv': 'ignored' } };
  const hashes = hashManifestFiles(dir, manifest);
  assert.equal(hashes['krakow/participant-records.csv'], sha256File(join(dir, 'data', 'krakow', 'participant-records.csv')));
});
