import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DataManifest } from './types';

/**
 * FR10 — "verify every input file against `data/manifest.json` before its
 * first call". Pure comparison (NFR8); file reads are isolated in
 * {@link sha256File} so the decision logic is testable without touching disk.
 */
export interface ManifestMismatch {
  file: string;
  expected: string;
  actual: string | 'missing';
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function sha256File(path: string): string {
  return sha256Hex(readFileSync(path));
}

/** Pure — compares a manifest's declared hashes against hashes the caller
 *  already computed (`actualHashes`, keyed the same as `manifest.files`). */
export function verifyManifestHashes(manifest: DataManifest, actualHashes: Record<string, string | undefined>): ManifestMismatch[] {
  const mismatches: ManifestMismatch[] = [];
  for (const [file, expected] of Object.entries(manifest.files)) {
    const actual = actualHashes[file];
    if (actual !== expected) mismatches.push({ file, expected, actual: actual ?? 'missing' });
  }
  return mismatches;
}

export function loadManifest(dir: string): DataManifest {
  const raw = readFileSync(join(dir, 'data', 'manifest.json'), 'utf-8');
  return JSON.parse(raw) as DataManifest;
}

/**
 * Hashes every file the manifest declares. Review round 1 live-run finding
 * (B's own file contract, not a REST shape, but the same root cause: an
 * assumed path, tested only against a hand-built fixture): the real
 * `data/manifest.json` area A generates keys its files BY NAME RELATIVE TO
 * `data/` (e.g. `"krakow/participant-records.csv"`, verified against
 * `axiome-docs/demo/precise-med/data/manifest.json` on main) — the manifest
 * itself lives at `dir/data/manifest.json` (`loadManifest`, below), so every
 * key it declares is rooted the same way, at `dir/data/<file>`, never
 * `dir/<file>`.
 */
export function hashManifestFiles(dir: string, manifest: DataManifest): Record<string, string | undefined> {
  const hashes: Record<string, string | undefined> = {};
  for (const file of Object.keys(manifest.files)) {
    hashes[file] = safeHashFile(join(dir, 'data', file));
  }
  return hashes;
}

function safeHashFile(path: string): string | undefined {
  try {
    return sha256File(path);
  } catch {
    return undefined;
  }
}
