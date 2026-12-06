import assert from 'node:assert/strict';
import { test } from 'node:test';
import { g2OutcomeFromFile, resolveG2Outcome } from './g2Outcome';

// UT-STAGE-361: a well-formed "adjusted" first line is read as adjusted.
test('UT-STAGE-361: g2OutcomeFromFile reads G2-OUTCOME: adjusted', () => {
  assert.equal(g2OutcomeFromFile('G2-OUTCOME: adjusted\n\nevidence...'), 'adjusted');
});

test('g2OutcomeFromFile reads G2-OUTCOME: per_centre', () => {
  assert.equal(g2OutcomeFromFile('G2-OUTCOME: per_centre\n'), 'per_centre');
});

// UT-STAGE-362: a missing file (undefined text) defaults to per_centre, never adjusted.
test('UT-STAGE-362: g2OutcomeFromFile defaults to per_centre when the file is missing', () => {
  assert.equal(g2OutcomeFromFile(undefined), 'per_centre');
});

// UT-STAGE-363: a malformed first line also defaults to per_centre, never throws.
test('UT-STAGE-363: g2OutcomeFromFile defaults to per_centre on a malformed first line', () => {
  assert.equal(g2OutcomeFromFile('F verification still running\n'), 'per_centre');
});

// UT-STAGE-364: PRECISE_MED_G2 override wins over the file, in either direction.
test('UT-STAGE-364: resolveG2Outcome lets the override win over the file', () => {
  assert.equal(resolveG2Outcome('G2-OUTCOME: adjusted\n', 'per_centre'), 'per_centre');
  assert.equal(resolveG2Outcome('G2-OUTCOME: per_centre\n', 'adjusted'), 'adjusted');
});

test('resolveG2Outcome falls back to the file when there is no override', () => {
  assert.equal(resolveG2Outcome('G2-OUTCOME: adjusted\n', null), 'adjusted');
});
