import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { Comparison } from './compare';
import { buildRunTrace, NO_VALUES_COMPARED, verdictOf, writeRunTrace } from './trace';

const BASE_INPUT = {
  seedManifestSha256: 'a',
  expectedResultsSha256: 'b',
  g2Outcome: 'per_centre' as const,
  study: { projectId: 'p1', deepLink: '/x', sap: { id: 's1', versionId: 'v1', planTiming: 'before_data' } },
  centreStudy: { projectId: 'p2', deepLink: '/y', sap: { id: 's2', versionId: 'v2', planTiming: 'before_data' } },
  datasets: {},
  ruleRuns: { delta: { pooled: { id: 'r1' }, krakow: { id: 'r2' }, malaga: { id: 'r3' } }, join: { id: 'r4' } },
  questions: [],
  workflows: {},
  partnerInput: { viewAnalysisId: 'va', snapshotId: 'snap', snapshotVersion: 2, datasetId: 'joined' },
  primaryEvidence: { projectId: 'p1', viewAnalysisId: 'va-q1', evidenceId: 'ev-1', version: 1 },
};

const MATCHED: Comparison = { results: [{ id: 'Q1.rho', kind: 'statistic', expected: 0.6, actual: 0.6, match: true }], firstMismatch: null };

// UT-STAGE-396 (round 2, item 4): "ALL VALUES MATCH" only when values were compared and none differs;
// a null or EMPTY comparison is no evidence (round 1 pinned the vacuous pass this story exists to stop).
test('UT-STAGE-396: verdictOf reads ALL VALUES MATCH only for a non-empty comparison with no mismatch', () => {
  assert.equal(verdictOf(MATCHED), 'ALL VALUES MATCH');
  assert.equal(verdictOf({ results: [], firstMismatch: null }), NO_VALUES_COMPARED);
  assert.equal(verdictOf(null), NO_VALUES_COMPARED);
});

// UT-STAGE-397: a mismatch names the value id, expected and actual, never a generic message.
test('UT-STAGE-397: verdictOf names the first mismatch by id, expected and actual', () => {
  const mismatch = { id: 'Q1.rho', kind: 'statistic' as const, expected: 0.42, actual: 0.5, match: false };
  const comparison: Comparison = { results: [mismatch], firstMismatch: mismatch };
  assert.equal(verdictOf(comparison), 'Stopped at Q1.rho: expected 0.42, actual 0.5');
});

test('buildRunTrace stamps schemaVersion 1 and a generatedAt timestamp', () => {
  const trace = buildRunTrace(BASE_INPUT, MATCHED, () => '2026-12-06T00:00:00.000Z');
  assert.equal(trace.schemaVersion, 1);
  assert.equal(trace.generatedAt, '2026-12-06T00:00:00.000Z');
  assert.equal(trace.verdict, 'ALL VALUES MATCH');
});

// UT-STAGE-398: writeRunTrace refuses to write a trace holding secret-shaped text (NFR4).
test('UT-STAGE-398: writeRunTrace refuses a trace that holds a secret shape', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'precise-med-trace-'));
  try {
    const trace = buildRunTrace(
      { ...BASE_INPUT, datasets: { leaky: { id: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.secret-looking-jwt-signature-value', deepLink: '/x' } } },
      null,
      () => '2026-01-01T00:00:00.000Z',
    );
    assert.throws(() => writeRunTrace(dir, trace), /secret-shaped/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// UT-STAGE-399: writeRunTrace writes run/run-trace.json under the precise-med dir (§10.4).
test('UT-STAGE-399: writeRunTrace writes run/run-trace.json under the precise-med dir', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'precise-med-trace-'));
  try {
    const trace = buildRunTrace(BASE_INPUT, MATCHED, () => '2026-01-01T00:00:00.000Z');
    const file = writeRunTrace(dir, trace);
    assert.equal(file, path.join(dir, 'run', 'run-trace.json'));
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).verdict, 'ALL VALUES MATCH');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
