import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parseExpectedResults, parseSeedManifest, validateExpectedResults, validateSeedManifest } from './contracts';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const seedManifestSample = () => readFileSync(path.join(FIXTURES, 'seed-manifest.sample.json'), 'utf8');
const expectedResultsSample = () => readFileSync(path.join(FIXTURES, 'expected-results.json'), 'utf8');

// UT-STAGE-370: the sample seed-manifest fixture validates clean against §10.3.
test('UT-STAGE-370: parseSeedManifest accepts the §10.3 sample fixture with no problems', () => {
  const { problems } = parseSeedManifest(seedManifestSample());
  assert.deepEqual(problems, []);
});

// UT-STAGE-371: a missing required section (e.g. consortium.copies) is named, and a wrong schemaVersion too.
test('UT-STAGE-371: validateSeedManifest names a wrong schemaVersion and a missing consortium.copies', () => {
  assert.match(validateSeedManifest({ schemaVersion: 2 })[0].detail, /schemaVersion must be 1/);
  const problems = validateSeedManifest({ schemaVersion: 1, users: {}, organizations: {}, workspaces: {}, consortium: {} });
  assert.ok(problems.some((p) => p.detail.includes('consortium.copies')));
  assert.ok(problems.some((p) => p.detail.includes('consortium.partnerDatasets')));
});

// UT-STAGE-372: the sample expected-results fixture validates clean against §10.2.
test('UT-STAGE-372: parseExpectedResults accepts the real §10.2 file (verbatim copy) with no problems', () => {
  const { problems } = parseExpectedResults(expectedResultsSample());
  assert.deepEqual(problems, []);
});

// UT-STAGE-373: a missing question (e.g. Q4 dropped) is named by key.
test('UT-STAGE-373: validateExpectedResults names each missing question', () => {
  const problems = validateExpectedResults({ schemaVersion: 1, population: {}, delta: {}, questions: { Q1: {}, Q2: {}, Q3: {}, Q5: {} }, centre: { CQ1: {}, CQ2: {} } });
  assert.deepEqual(problems, [{ file: 'expected-results.json', detail: 'missing question "Q4"' }]);
});

// UT-STAGE-470: a file without `centre.CQ2` (pre-AXI-2904 expected results) is named, never silently compared as absent.
test('UT-STAGE-470: validateExpectedResults names a missing centre.CQ2', () => {
  const problems = validateExpectedResults({ schemaVersion: 1, population: {}, delta: {}, questions: { Q1: {}, Q2: {}, Q3: {}, Q4: {}, Q5: {} }, centre: { CQ1: {} } });
  assert.deepEqual(problems, [{ file: 'expected-results.json', detail: 'missing centre question "centre.CQ2"' }]);
});

test('validateSeedManifest and validateExpectedResults report a non-object value, never throw', () => {
  assert.deepEqual(validateSeedManifest(null), [{ file: 'seed-manifest.json', detail: 'is not an object' }]);
  assert.deepEqual(validateExpectedResults(undefined), [{ file: 'expected-results.json', detail: 'is not an object' }]);
});
