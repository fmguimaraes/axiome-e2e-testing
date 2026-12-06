import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadFixtures, verifyInputFiles } from './fixtureLoader';
import { sha256File } from './manifestVerify';

/** Builds a tiny §10.1-shaped fixture tree (not the real generator output —
 *  AXI-2902 lands that in parallel) so this file's own hash-verification
 *  logic (FR10) can be exercised against real files on disk. */
function buildFixtureTree(): string {
  const dir = mkdtempSync(join(tmpdir(), 'axi2903-'));
  mkdirSync(join(dir, 'data', 'krakow'), { recursive: true });
  mkdirSync(join(dir, 'data', 'malaga'), { recursive: true });
  mkdirSync(join(dir, 'data', 'partners'), { recursive: true });
  const krakowCsv = 'subject_id,timepoint,site,site_code,age\nKRK-001,baseline,Krakow,0,40\nKRK-001,week8,Krakow,0,40\n';
  const malagaCsv = 'subject_id,timepoint,site,site_code,age\nMLG-001,baseline,Malaga,1,41\nMLG-001,week8,Malaga,1,41\n';
  const schema = JSON.stringify([{ key: 'site', label: 'Site', type: 'enum', required: true, enumValues: ['Krakow', 'Malaga'] }]);
  const dictionary = JSON.stringify({ terms: [{ column_name: 'site', label: 'Site', description: 'Centre.', category: 'clinical' }] });
  writeFileSync(join(dir, 'data', 'krakow', 'participant-records.csv'), krakowCsv);
  writeFileSync(join(dir, 'data', 'malaga', 'participant-records.csv'), malagaCsv);
  writeFileSync(join(dir, 'data', 'subject-schema.json'), schema);
  writeFileSync(join(dir, 'data', 'data-dictionary.import.json'), dictionary);
  // Keys are relative to `data/`, NEVER prefixed with it — matching the
  // real `data/manifest.json` area A generates (verified on main,
  // `axiome-docs/demo/precise-med/data/manifest.json`: `"krakow/
  // participant-records.csv"`, not `"data/krakow/..."`). The pre-fix
  // fixture built its own self-consistent-but-wrong manifest with a
  // "data/" prefix, which masked `hashManifestFiles` joining the wrong
  // path until the live run hit the real artifact (review round 1).
  const manifest = {
    seed: 1,
    generator: 'test',
    files: {
      'krakow/participant-records.csv': sha256File(join(dir, 'data', 'krakow', 'participant-records.csv')),
      'malaga/participant-records.csv': sha256File(join(dir, 'data', 'malaga', 'participant-records.csv')),
      'subject-schema.json': sha256File(join(dir, 'data', 'subject-schema.json')),
      'data-dictionary.import.json': sha256File(join(dir, 'data', 'data-dictionary.import.json')),
    },
  };
  writeFileSync(join(dir, 'data', 'manifest.json'), JSON.stringify(manifest));
  return dir;
}

// Supplementary coverage (UT-STAGE-300..349 above already exercises every
// pure decision this story makes; these three exercise the same logic
// wired to real files on disk, with no new UT ID).
test('verifyInputFiles passes when every file hashes to the manifest value', () => {
  const dir = buildFixtureTree();
  assert.doesNotThrow(() => verifyInputFiles(dir));
});

test('verifyInputFiles throws naming the file when one has been edited since the manifest was written', () => {
  const dir = buildFixtureTree();
  writeFileSync(join(dir, 'data', 'krakow', 'participant-records.csv'), 'tampered');
  assert.throws(() => verifyInputFiles(dir), /krakow\/participant-records\.csv/);
});

test('loadFixtures parses both centres\' rows and the dictionary terms', () => {
  const dir = buildFixtureTree();
  const fixtures = loadFixtures(dir);
  assert.equal(fixtures.participantRows.krakow.length, 2);
  assert.equal(fixtures.participantRows.malaga.length, 2);
  assert.equal(fixtures.dictionaryTerms[0].column_name, 'site');
  assert.equal(fixtures.schemaColumns[0].key, 'site');
});
