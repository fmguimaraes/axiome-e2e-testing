/**
 * AXI-2904 (FR19, FR28, FR38). CLI entry: `npm run stage:precise-med:study` (`--new-study`, `--dry-run`).
 * Reads the process environment only (NFR4), never a `.env` file. The live run on the shared demo
 * stack is story G (AXI-2908) — this story never writes there itself; `--dry-run` is the mode that
 * lets the procedure run with every GET live and every write a recorded no-op (`caller.ts`).
 *
 * FR38: an unexpected platform refusal (a `StopRun` with exit 3) is recorded in `gaps.md` as G22+
 * right here, before the process exits — never worked around. A value stop (exit 1) or a config
 * stop (exit 2) records no gap; it names a difference the run already reports.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DryRunCaller, RestLiveCaller } from './caller';
import { readStudyConfig } from './config';
import { readExpectedResultsFromDir, readSeedManifestFromDir } from './contracts';
import { appendGapToFile, recordStopRunGap, StopRun } from './errors';
import { resolveG2Outcome } from './g2Outcome';
import { runProcedure } from './procedure';
import { buildRunTrace, writeRunTrace } from './trace';
import { EXIT } from './types';
import type { ExpectedResults, SeedManifest } from './types';
import type { StudyConfig } from './config';

function readG2File(preciseMedDir: string): string | undefined {
  try {
    return readFileSync(path.join(preciseMedDir, 'findings', 'g2-verification.md'), 'utf8');
  } catch {
    return undefined;
  }
}

const datasetRef = (id: string) => ({ id, deepLink: `/datasets/${id}` });

async function runAndTrace(config: StudyConfig, seedManifest: SeedManifest, expectedResults: ExpectedResults): Promise<number> {
  const g2Outcome = resolveG2Outcome(readG2File(config.preciseMedDir), config.g2Override);
  const reader = await RestLiveCaller.create({
    baseUrl: config.apiBaseUrl,
    workspaceId: seedManifest.workspaces.consortium.id,
    lead: config.lead,
    investigator: config.investigator,
  });
  const caller = config.dryRun ? new DryRunCaller(reader) : reader;
  const runToken = Date.now().toString(36);
  const outcome = await runProcedure({ caller, seedManifest, expectedResults, g2Outcome, runToken }, config.newStudy);
  const trace = buildRunTrace(
    {
      seedManifestSha256: seedManifest.dataManifestSha256,
      expectedResultsSha256: expectedResults.dataManifestSha256,
      g2Outcome,
      study: { projectId: outcome.mainProject.projectId, deepLink: `/projects/${outcome.mainProject.projectId}`, sap: { id: outcome.mainProject.sapId, versionId: outcome.mainProject.sapVersionId, planTiming: outcome.mainProject.planTiming } },
      centreStudy: { projectId: outcome.centreProject.projectId, deepLink: `/projects/${outcome.centreProject.projectId}`, sap: { id: outcome.centreProject.sapId, versionId: outcome.centreProject.sapVersionId, planTiming: outcome.centreProject.planTiming } },
      datasets: {
        pooled: datasetRef(outcome.pooledDatasetId),
        pooledDelta: datasetRef(outcome.pooledDeltaDatasetId),
        analysis: datasetRef(outcome.joinedDatasetId),
        krakowDelta: datasetRef(outcome.perCentreDeltaDatasetIds.krakow),
        malagaDelta: datasetRef(outcome.perCentreDeltaDatasetIds.malaga),
      },
      ruleRuns: {
        delta: { pooled: { id: outcome.deltaRunIds.pooled }, krakow: { id: outcome.deltaRunIds.krakow }, malaga: { id: outcome.deltaRunIds.malaga } },
        join: { id: outcome.joinRunId },
      },
      partnerInput: outcome.partnerInput,
      primaryEvidence: outcome.primaryEvidence,
      // AXI-2904 rework (review round 1, finding 1c): both were previously hardcoded empty/absent.
      questions: outcome.questions,
      workflows: outcome.workflows,
    },
    outcome.comparison,
  );
  const file = writeRunTrace(config.preciseMedDir, trace);
  console.log(`[AXI-2904] ${trace.verdict}`);
  console.log(`[AXI-2904] trace: ${file}`);
  return trace.verdict === 'ALL VALUES MATCH' ? EXIT.OK : EXIT.MISMATCH;
}

async function main(): Promise<number> {
  const parsed = readStudyConfig(process.env, process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`[AXI-2904] Cannot start. Set these in the environment, then run again:\n- ${parsed.problems.join('\n- ')}`);
    return EXIT.CONFIG;
  }
  const { config } = parsed;
  const { manifest: seedManifest, problems: seedProblems } = readSeedManifestFromDir(config.preciseMedDir);
  const { results: expectedResults, problems: resultsProblems } = readExpectedResultsFromDir(config.preciseMedDir);
  if (seedProblems.length > 0 || resultsProblems.length > 0) {
    console.error(`[AXI-2904] contract mismatch: ${JSON.stringify([...seedProblems, ...resultsProblems])}`);
    return EXIT.MISMATCH;
  }
  try {
    return await runAndTrace(config, seedManifest, expectedResults);
  } catch (error) {
    if (!(error instanceof StopRun)) throw error;
    // FR38: an exit-3 refusal is appended to gaps.md before we exit; an exit-1/2 stop records nothing.
    const stopped = recordStopRunGap(error, (gap) => appendGapToFile(config.preciseMedDir, gap));
    const gapNote = stopped.gapId ? ` (recorded ${stopped.gapId} in gaps.md)` : '';
    console.error(`[AXI-2904] STOPPED${gapNote}: ${stopped.message}`);
    return stopped.exitCode;
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(`[AXI-2904] unexpected error: ${error instanceof Error ? error.stack : String(error)}`);
    process.exit(EXIT.MISMATCH);
  });
