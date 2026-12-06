/**
 * AXI-2904 (epic AXI-2901 — FR19-FR28, NFR3, NFR6, AC9; SI-044/SI-042). Shared types for area C
 * (`staging/precise-med/study/`): the §10.2/§10.3/§10.4/§10.6 contracts, and the thin HTTP seam
 * every step calls through. Kept dependency-free (no RestClient import) so the contract types can
 * be unit-tested without the network layer, per NFR8 (pure functions, HTTP mocked at the boundary).
 */

export type ExitCode = 0 | 1 | 2 | 3;

export const EXIT = {
  OK: 0,
  MISMATCH: 1,
  CONFIG: 2,
  BLOCKED: 3,
} as const satisfies Record<string, ExitCode>;

/** §10.6 — G2 outcome area F writes and area C reads. */
export type G2Outcome = 'adjusted' | 'per_centre';

/** The two actors C plays, the MAG4 split (FR19): investigator authors/launches, lead does the rest. */
export type Actor = 'investigator' | 'lead';

export interface CallResult<T = unknown> {
  status: number;
  body: T | undefined;
}

/**
 * The seam every step in this module calls through — satisfied by a thin wrapper over
 * `staging/client/RestClient.ts` (`caller.ts`) in production, and by an in-memory fake in every
 * `*.spec.ts` (NFR8: HTTP mocked at the boundary). `dryRun` steps read this interface too; a
 * dry-run caller simply never performs a write (`caller.ts`'s `DryRunCaller`).
 */
export interface Caller {
  readonly dryRun: boolean;
  get<T = unknown>(actor: Actor, path: string): Promise<CallResult<T>>;
  post<T = unknown>(actor: Actor, path: string, body?: unknown): Promise<CallResult<T>>;
  put<T = unknown>(actor: Actor, path: string, body?: unknown): Promise<CallResult<T>>;
  patch<T = unknown>(actor: Actor, path: string, body?: unknown): Promise<CallResult<T>>;
  /** Round 3: `DELETE` (only `DELETE /projects/:p/datasets/:d`, the platform's unlink — `dataOperations.ts:unlinkDataset`). */
  delete<T = unknown>(actor: Actor, path: string): Promise<CallResult<T>>;
}

/** §10.3 — the subset of `seed-manifest.json` this story reads (B's output, consumed read-only). */
export interface SeedManifest {
  schemaVersion: 1;
  dataManifestSha256: string;
  users: Record<Actor | 'partnerModel', { id: string; roles: string[] }>;
  organizations: Record<'krakow' | 'malaga' | 'consortium', { id: string; name: string; deepLink: string }>;
  workspaces: Record<'krakow' | 'malaga' | 'consortium', { id: string; name: string; organizationId: string; deepLink: string }>;
  consortium: {
    copies: Record<'krakow' | 'malaga', { datasetId: string; version: number; fileHash: string }>;
    partnerDatasets: Record<'metabolomics' | 'mrs' | 'pgx', { datasetId: string; fileHash: string }>;
  };
}

/** §10.2 — the subset of `expected-results.json` this story compares against. */
export interface ExpectedResults {
  schemaVersion: 1;
  dataManifestSha256: string;
  population: { rows: string; n: { pooled: number; krakow: number; malaga: number } };
  delta: Record<string, number>;
  questions: Record<string, Record<string, unknown>>;
  centre: Record<string, Record<string, unknown>>;
}

/**
 * §10.4 — one compared question row written into `run-trace.json`. `served`/`expected` are flat
 * `{id: value}` maps built from that question's `compare.ts` `ComparedValue[]` (`served.ts`);
 * `match` is true only when every one of them is within tolerance (never just "ran to completion").
 *
 * AXI-2904 rework (review round 1, finding 1c): before this fix `run.ts` wrote `questions: []`
 * unconditionally — the schema's per-question served/expected/match rows never existed at all.
 */
export interface QuestionTraceEntry {
  key: string;
  template: string;
  runId: string;
  state: string;
  verdict: string;
  /**
   * Round 2: read off the run's analysis (`launch.ts:readAnalysisEvidence`) and the page's own
   * `analysisId`; `null` when the stack served none — never fabricated as `''`/`0`.
   */
  evidence: { id: string | null; version: number | null; viewAnalysisId: string | null };
  served: Record<string, number | undefined>;
  expected: Record<string, number | undefined>;
  match: boolean;
  deepLink: string;
}

/** §10.4 — one re-run of a saved workflow (FR25/FR26), same served/expected/match shape as a question. */
export interface WorkflowRerunTraceEntry {
  datasetId: string;
  runId: string;
  served: Record<string, number | undefined>;
  expected: Record<string, number | undefined>;
  match: boolean;
  deepLink: string;
}

/** §10.4 `partnerInput` — FR27's week-8 snapshot of the joined dataset, area D's input. */
export interface PartnerInput {
  viewAnalysisId: string;
  snapshotId: string;
  snapshotVersion: number;
  datasetId: string;
}

/** §10.4 — `workflows.stratification`/`workflows.primary` (FR25/FR26). */
export interface WorkflowTraceEntry {
  templateId: string;
  name: string;
  sourceRunId: string;
  reruns: WorkflowRerunTraceEntry[];
}
