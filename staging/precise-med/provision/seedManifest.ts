import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { SeedManifest } from './types';

/** §10.3 — "No email, password or token." Pure guard over the serialized
 *  JSON text so a future field addition is caught even if it is never
 *  typed on {@link SeedManifest} (NFR4/AC11). */
const FORBIDDEN_KEY_PATTERN = /"(email|password|token|accessToken|refreshToken)"\s*:/i;

export function assertNoSecrets(json: string): void {
  const match = json.match(FORBIDDEN_KEY_PATTERN);
  if (match) throw new Error(`seed-manifest.json would carry a forbidden key: ${match[0]} (NFR4)`);
}

export function serializeSeedManifest(manifest: SeedManifest): string {
  const json = JSON.stringify(manifest, null, 2);
  assertNoSecrets(json);
  return json;
}

export function writeSeedManifest(dir: string, manifest: SeedManifest): string {
  const json = serializeSeedManifest(manifest);
  const path = join(dir, 'run', 'seed-manifest.json');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, json + '\n', 'utf-8');
  return path;
}
