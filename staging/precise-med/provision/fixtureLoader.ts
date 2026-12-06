import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { asParticipantRows, readCsv } from './csv';
import { hashManifestFiles, loadManifest, sha256File, verifyManifestHashes, type ManifestMismatch } from './manifestVerify';
import { centreDataDir } from './naming';
import { ExitCode, ProvisionError } from './types';
import type { CentreKey, GlossaryTermImport, ParticipantRecordRow, SubjectSchemaColumn } from './types';

/**
 * FR10 — "verify every input file against `data/manifest.json` before its
 * first call", then load exactly the §10.1 files this story reads.
 */
export interface LoadedFixtures {
  schemaColumns: SubjectSchemaColumn[];
  dictionaryTerms: GlossaryTermImport[];
  participantRows: Record<CentreKey, ParticipantRecordRow[]>;
  dataManifestSha256: string;
}

export function verifyInputFiles(dir: string): { dataManifestSha256: string } {
  const manifest = loadManifest(dir);
  const mismatches = verifyManifestHashes(manifest, hashManifestFiles(dir, manifest));
  if (mismatches.length > 0) {
    throw new ProvisionError(ExitCode.ContractMismatch, `manifest verification failed: ${mismatches.map(describeMismatch).join('; ')}`);
  }
  return { dataManifestSha256: sha256File(join(dir, 'data', 'manifest.json')) };
}

function describeMismatch(m: ManifestMismatch): string {
  return `${m.file} expected ${m.expected}, got ${m.actual}`;
}

/**
 * Live-run finding (beyond the original 7) — `data-dictionary.import.json`
 * is `{terms: GlossaryTermImport[]}`, never a bare array; the pre-fix code
 * cast the whole `{terms: [...]}` object as `GlossaryTermImport[]`
 * (`.length` silently `undefined`, and `importDictionary`'s `{terms}` body
 * double-wrapped it as `{terms: {terms: [...]}}` — never caught by a unit
 * test because every mock supplied an already-correct bare array).
 */
function readDictionaryTerms(dir: string): GlossaryTermImport[] {
  const parsed = JSON.parse(readFileSync(join(dir, 'data', 'data-dictionary.import.json'), 'utf-8')) as { terms: GlossaryTermImport[] };
  return parsed.terms;
}

export function loadFixtures(dir: string): LoadedFixtures {
  const { dataManifestSha256 } = verifyInputFiles(dir);
  return {
    schemaColumns: JSON.parse(readFileSync(join(dir, 'data', 'subject-schema.json'), 'utf-8')) as SubjectSchemaColumn[],
    dictionaryTerms: readDictionaryTerms(dir),
    participantRows: {
      krakow: asParticipantRows(readCsv(join(dir, 'data', centreDataDir('krakow'), 'participant-records.csv'))),
      malaga: asParticipantRows(readCsv(join(dir, 'data', centreDataDir('malaga'), 'participant-records.csv'))),
    },
    dataManifestSha256,
  };
}
