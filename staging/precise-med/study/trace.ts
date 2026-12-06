/**
 * AXI-2904 (FR28, §10.4, AC9, NFR4). Builds and writes `run/run-trace.json` — ids and values only,
 * no email/password/token (NFR4). Secret-shape scanned before it ever reaches disk, same guard
 * MAG4's `trace.ts` uses (`findSecretShapes`, imported read-only from `tests/AXI-2309/harness/prod-suite/publish.ts`).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { findSecretShapes } from '../../../tests/AXI-2309/harness/prod-suite/publish';
import type { Comparison } from './compare';
import type { G2Outcome, PartnerInput, QuestionTraceEntry, WorkflowTraceEntry } from './types';

export interface RunTrace {
  schemaVersion: 1;
  generatedAt: string;
  seedManifestSha256: string;
  expectedResultsSha256: string;
  g2Outcome: G2Outcome;
  study: { projectId: string; deepLink: string; sap: { id: string; versionId: string; planTiming: string } };
  centreStudy: { projectId: string; deepLink: string; sap: { id: string; versionId: string; planTiming: string } };
  datasets: Record<string, { id: string; deepLink: string }>;
  /** §10.4 `ruleRuns: {delta: {pooled|krakow|malaga: {id}}, join: {id}}` (round 2). */
  ruleRuns: { delta: Record<'pooled' | 'krakow' | 'malaga', { id: string }>; join: { id: string } };
  questions: QuestionTraceEntry[];
  /** §10.4 — the FR25/FR26 saved-workflow re-runs. AXI-2904 rework (finding 1c): never omitted. */
  workflows: Record<string, WorkflowTraceEntry>;
  /** §10.4 — FR27's snapshot for area D (round 2: wired; it was never written before). */
  partnerInput: PartnerInput;
  primaryEvidence: { projectId: string; viewAnalysisId: string | null; evidenceId: string | null; version: number | null };
  verdict: string;
}

/** Round 2, item 4: an absent or empty comparison is no evidence — never "ALL VALUES MATCH". */
export const NO_VALUES_COMPARED = 'NO VALUES COMPARED';

/** FR28 — the run's own verdict line: "ALL VALUES MATCH" or the first differing value, never widened. */
export function verdictOf(comparison: Comparison | null): string {
  // A mismatch always wins; with none, "ALL VALUES MATCH" needs at least one compared value (round 2, item 4).
  const m = comparison?.firstMismatch ?? null;
  if (m) return `Stopped at ${m.id}: expected ${m.expected}, actual ${m.actual}`;
  if (!comparison || comparison.results.length === 0) return NO_VALUES_COMPARED;
  return 'ALL VALUES MATCH';
}

export function buildRunTrace(input: Omit<RunTrace, 'schemaVersion' | 'generatedAt' | 'verdict'>, comparison: Comparison | null, now: () => string = () => new Date().toISOString()): RunTrace {
  return { schemaVersion: 1, generatedAt: now(), ...input, verdict: verdictOf(comparison) };
}

/** Refuses to write a trace that holds secret-shaped text (NFR4) — never a Playwright trace.zip either. */
export function writeRunTrace(preciseMedDir: string, trace: RunTrace): string {
  const json = JSON.stringify(trace, null, 2);
  const shapes = findSecretShapes(json);
  if (shapes.length > 0) throw new Error(`run-trace.json refused: it holds secret-shaped text (${shapes.join(', ')})`);
  const dir = path.join(preciseMedDir, 'run');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'run-trace.json');
  writeFileSync(file, json);
  return file;
}
