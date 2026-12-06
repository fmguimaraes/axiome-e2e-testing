/**
 * AXI-2904 (§10.2, §10.3, AC9). Loads and shape-checks `seed-manifest.json` (B's output, story
 * AXI-2903, in parallel) and `expected-results.json` (A's output, story AXI-2902, in parallel).
 * Until both land this story codes and tests against the fixtures in `fixtures/` (epic decision:
 * "every area codes against these contracts and tests with fixtures"). Parsing is PURE; file I/O
 * is isolated to the two `read*FromDir` wrappers so `*.spec.ts` never touches disk.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ExpectedResults, SeedManifest } from './types';

export interface ContractProblem {
  file: string;
  detail: string;
}

function required(value: unknown, field: string, file: string): ContractProblem[] {
  return value === undefined || value === null ? [{ file, detail: `missing "${field}"` }] : [];
}

/** AC9 — `seed-manifest.json` validates against §10.3: schemaVersion 1 and every top-level section present. */
export function validateSeedManifest(json: unknown): ContractProblem[] {
  const file = 'seed-manifest.json';
  const m = json as Partial<SeedManifest> | null | undefined;
  if (!m) return [{ file, detail: 'is not an object' }];
  if (m.schemaVersion !== 1) return [{ file, detail: `schemaVersion must be 1, got ${String(m.schemaVersion)}` }];
  return [
    ...required(m.users, 'users', file),
    ...required(m.organizations, 'organizations', file),
    ...required(m.workspaces, 'workspaces', file),
    ...required(m.consortium?.copies, 'consortium.copies', file),
    ...required(m.consortium?.partnerDatasets, 'consortium.partnerDatasets', file),
  ];
}

/** AC9 — `expected-results.json` validates against §10.2: schemaVersion 1, population, the five questions, `centre.CQ1`/`CQ2`. */
export function validateExpectedResults(json: unknown): ContractProblem[] {
  const file = 'expected-results.json';
  const e = json as Partial<ExpectedResults> | null | undefined;
  if (!e) return [{ file, detail: 'is not an object' }];
  if (e.schemaVersion !== 1) return [{ file, detail: `schemaVersion must be 1, got ${String(e.schemaVersion)}` }];
  const missingQuestions = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'].filter((q) => !(e.questions as Record<string, unknown> | undefined)?.[q]);
  // Round 3: FR8 always computes the centre questions; CQ2 (site-adjusted, `centre.CQ2`) is what the run compares when G2 is `adjusted`.
  const missingCentre = ['CQ1', 'CQ2'].filter((q) => !(e.centre as Record<string, unknown> | undefined)?.[q]);
  return [
    ...required(e.population, 'population', file),
    ...required(e.delta, 'delta', file),
    ...missingQuestions.map((q) => ({ file, detail: `missing question "${q}"` })),
    ...missingCentre.map((q) => ({ file, detail: `missing centre question "centre.${q}"` })),
  ];
}

export function parseSeedManifest(raw: string): { manifest: SeedManifest; problems: ContractProblem[] } {
  const json = JSON.parse(raw);
  return { manifest: json as SeedManifest, problems: validateSeedManifest(json) };
}

export function parseExpectedResults(raw: string): { results: ExpectedResults; problems: ContractProblem[] } {
  const json = JSON.parse(raw);
  return { results: json as ExpectedResults, problems: validateExpectedResults(json) };
}

export function readSeedManifestFromDir(preciseMedDir: string): { manifest: SeedManifest; problems: ContractProblem[] } {
  return parseSeedManifest(readFileSync(path.join(preciseMedDir, 'run', 'seed-manifest.json'), 'utf8'));
}

export function readExpectedResultsFromDir(preciseMedDir: string): { results: ExpectedResults; problems: ContractProblem[] } {
  return parseExpectedResults(readFileSync(path.join(preciseMedDir, 'data', 'expected-results.json'), 'utf8'));
}
