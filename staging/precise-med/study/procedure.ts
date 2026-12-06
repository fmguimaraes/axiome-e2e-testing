/**
 * AXI-2904 (FR19-FR28). Orchestrates the whole flow in the order the brief fixes:
 *
 *  1. The main study project + protocol.
 *  2. The five SAP questions (README §6).
 *  3. Variables, through the current (additions-profile) route.
 *  4. Finalise BEFORE any data is linked (EC1).
 *  5. Link the two consortium copies.
 *  6. One Governed Join of the three partner layers.
 *  7. Change from baseline (Delta), pooled and per centre.
 *  8. Launch, poll verdicts, read result pages, compare with `expected-results.json`.
 *  9. Item 4: save the T2 stratification as a workflow, re-run it on Málaga.
 * 10. Item 5: the centre-comparison project (CQ1) and, when G2 is `adjusted`, CQ2 (T4 adjusted for
 *     `site_code`, lead decision 2026-12-06: T4 takes ONE covariate, Q3 adjusts for `bmi_baseline` only).
 * 11. Q1 saved as a workflow too, re-run per centre (FR26).
 * 12. Every served value compared with `expected-results.json` within tolerance; the run stops
 *     loudly at the first mismatch (FR28) — this orchestration never swallows a `StopRun`.
 * 13. `run-trace.json` is written by the caller of `runProcedure` (`run.ts`), from its return value.
 *
 * This module is integration glue over already-tested pure/step functions (`plans.ts`,
 * `dataOperations.ts`, `governedJoin.ts`, `launch.ts`, `workflows.ts`, `compare.ts`, `served.ts`) —
 * like MAG4's `execute()` (`tests/AXI-2630/reproduction/reproduce.ts:51-56`), it has no dedicated
 * `*.spec.ts`; each step it calls is unit-tested on its own.
 *
 * AXI-2904 rework (review round 1, finding 1). `compareAll([])` was a placeholder: an empty list
 * has no mismatch, so step 12 always read "ALL VALUES MATCH" regardless of what the platform
 * served. This version flattens every served value through `served.ts` and compares it for real,
 * stopping at the first mismatch (FR28) and recording every question's served/expected/match row
 * plus the two saved workflows' re-runs into the trace (§10.4).
 *
 * AXI-2904 rework (review round 2). (a) An EMPTY comparison is "no evidence", never a match: a
 * question or rerun whose reader produced nothing compares as one never-matching
 * `<key>.noValuesCompared` value, so neither its trace row nor the run verdict can read
 * "ALL VALUES MATCH" vacuously (`[].every(...)` is `true`). (b) Plan verdicts (FR24: Q1 `met`, Q4
 * `not_tested`) are read off the SAP verdicts route by question id, not the result page.
 * (c) Evidence id/version come from the run's analysis (`readAnalysisEvidence`), the view-analysis
 * id from the page's `analysisId`. (d) FR25/FR26 reruns target the Delta OUTPUT datasets, not the
 * raw copies. (e) FR27: the joined dataset is linked and its week-8 snapshot ensured for area D.
 *
 * AXI-2904 rework (review round 3). (a) Each plan is now built the MAG4 way (protocol → stubs →
 * variables → specification with server fieldIds → template pins → planned questions → finalise,
 * `tests/AXI-2630/reproduction/procedure.ts` PROCEDURE_STEPS), every body derived from the SAP
 * contract (`questions.ts`, `variables.ts`). (b) ONE carrier per question: a question resolves only
 * when exactly one live-linked dataset carries all its bound fields (`question-data.resolver.ts:103-114`,
 * else `data_ambiguous`). Every question binds `delta_homa_ir`, which the pooled Delta output, each
 * per-centre Delta output and the joined result all carry; so the pooled Delta output is unlinked
 * from the main project once the join has read it, the per-centre Delta outputs are linked only after
 * the questions launched (for the FR25/FR26 reruns, which name their dataset explicitly), and the
 * centre project links the joined result alone. (c) CQ2 is planned, launched, compared against
 * `centre.CQ2.spearman` and traced when G2 is `adjusted`; the Q3 comparison is always the `bmi` variant.
 */
import { compareAll, compareDeltaBySubject, compareValue, type ComparedValue, type Comparison, type ValueOutcome } from './compare';
import { assertExpectedN, linkDataset, readDeltaValuesBySubject, runDeltaRule, unionDatasets, unlinkDataset, type DeltaRunResult } from './dataOperations';
import { normalizeProject, runGovernedJoin, verifyJoinedDataset, verifyJoinResultShape, waitForResolution } from './governedJoin';
import { assertVerdict, launchQuestion, readAnalysisEvidence, readResultPage, waitForVerdicts, type AnalysisEvidence, type ResultPage, type SapQuestionVerdictView } from './launch';
import { createProjectAndQuestions, declareVariables, finaliseBeforeData, planQuestion, readTemplatePins, saveSpecification, type PlanProject } from './plans';
import { boundVariablesOf, centrePlanQuestions, MAIN_PLAN_QUESTIONS, type QuestionStub } from './questions';
import { STUDY_VARIABLES, variableNamed } from './variables';
import { resolveBaselineReferent } from './ruleRuns';
import {
  compareCorrelation,
  compareCorrelationMatrix,
  compareDunnPosthoc,
  compareKruskalWallis,
  compareMannWhitney,
  comparePartialCorrelation,
  type ExpectedCorrelation,
  type ExpectedKruskalStratum,
  type ExpectedMannWhitney,
  type ExpectedMatrixCell,
  type ExpectedPartialCorrelationVariant,
} from './served';
import { applyWorkflowToDataset, ensureWeek8Snapshot, launchAppliedWorkflow, saveAsWorkflow } from './workflows';
import type { ExpectedResults, PartnerInput, QuestionTraceEntry, SeedManifest, WorkflowRerunTraceEntry, WorkflowTraceEntry } from './types';
import type { Caller, G2Outcome } from './types';

export interface ProcedureInput {
  caller: Caller;
  seedManifest: SeedManifest;
  expectedResults: ExpectedResults;
  g2Outcome: G2Outcome;
  runToken: string;
}

export interface ProcedureOutcome {
  mainProject: PlanProject;
  centreProject: PlanProject;
  pooledDatasetId: string;
  pooledDeltaDatasetId: string;
  perCentreDeltaDatasetIds: Record<'krakow' | 'malaga', string>;
  deltaRunIds: Record<'pooled' | 'krakow' | 'malaga', string>;
  joinRunId: string;
  joinedDatasetId: string;
  partnerInput: PartnerInput;
  primaryEvidence: { projectId: string; viewAnalysisId: string | null; evidenceId: string | null; version: number | null };
  comparison: Comparison;
  runIds: Map<string, string>;
  questions: QuestionTraceEntry[];
  workflows: Record<string, WorkflowTraceEntry>;
}

function projectName(base: string, runToken: string, newStudy: boolean): string {
  return newStudy ? `${base} ${runToken}` : base;
}

interface PlanInput {
  caller: Caller;
  workspaceId: string;
  name: string;
  objective: string;
  studyPopulation: string;
  questions: readonly QuestionStub[];
}

/**
 * Steps 1-4 for one project, in the product's order (MAG4 `PROCEDURE_STEPS`): project (lead) →
 * protocol → question stubs → variables (additions profile, lead) → data specification with the
 * server fieldIds → template pins off the served catalog → every question planned → finalise
 * BEFORE any dataset is linked (EC1). The specification declares exactly the variables this
 * project's questions bind; the additions-profile write always sends the full `STUDY_VARIABLES`
 * list so both projects share one organization profile version (`variables.ts`).
 */
async function buildPlan(input: PlanInput): Promise<PlanProject> {
  const { caller, questions } = input;
  const protocol = { title: input.name, objective: input.objective, studyPopulation: input.studyPopulation };
  const project = await createProjectAndQuestions(caller, input.workspaceId, input.name, [], protocol, questions);
  const configVersion = await declareVariables(caller, project.projectId, STUDY_VARIABLES);
  const specified = boundVariablesOf(questions).map(variableNamed);
  await saveSpecification(caller, project, { title: input.name, studyPopulation: input.studyPopulation }, specified, configVersion);
  const pins = await readTemplatePins(caller, project.projectId, questions);
  for (const q of questions) await planQuestion(caller, project, q, pins);
  await finaliseBeforeData(caller, project);
  return project;
}

const STUDY_POPULATION = 'Synthetic Kraków + Málaga cohort';

/** Steps 1-4: the main project and its five README §6 questions (FR20). */
function buildMainPlan(input: ProcedureInput, newStudy: boolean): Promise<PlanProject> {
  const name = projectName('PRECISE-MED olanzapine metabolic trajectories (synthetic)', input.runToken, newStudy);
  return buildPlan({ caller: input.caller, workspaceId: input.seedManifest.workspaces.consortium.id, name, objective: 'Olanzapine-associated metabolic change, synthetic cohort', studyPopulation: STUDY_POPULATION, questions: MAIN_PLAN_QUESTIONS });
}

/** Step 10 (project half): the centre-comparison project — CQ1, plus CQ2 when G2 is `adjusted` (FR21, EC6). */
function buildCentrePlan(input: ProcedureInput, newStudy: boolean): Promise<PlanProject> {
  const name = projectName('PRECISE-MED centre comparison (synthetic)', input.runToken, newStudy);
  return buildPlan({ caller: input.caller, workspaceId: input.seedManifest.workspaces.consortium.id, name, objective: 'Centre effect on olanzapine-associated metabolic change', studyPopulation: STUDY_POPULATION, questions: centrePlanQuestions(input.g2Outcome) });
}

export interface LinkAndDeltaOutcome {
  pooledDatasetId: string;
  pooledDelta: DeltaRunResult;
  perCentreDelta: Record<'krakow' | 'malaga', DeltaRunResult>;
  /** The served per-subject Δhoma_ir, read back off the pooled Delta output (FR22). */
  pooledDeltaBySubject: Record<string, number | undefined>;
}

/** FR4: the stored measure the Delta rule differences; its annotate output is `delta_homa_ir`. */
const DELTA_MEASUREMENT = 'homa_ir';

/** Step 7: the Delta rule on one linked dataset, baseline -> week 8. */
function deltaOn(caller: Caller, ws: string, projectId: string, datasetId: string): Promise<DeltaRunResult> {
  return runDeltaRule(caller, { workspaceId: ws, projectId, datasetId, measurement: DELTA_MEASUREMENT, referentTimepoint: 'baseline', comparedTimepoint: 'week8' });
}

/** Steps 5-7: link both consortium copies, union into one pooled dataset (linked too), run Delta (pooled + per centre). */
async function linkAndDelta(caller: Caller, project: PlanProject, seedManifest: SeedManifest, runToken: string): Promise<LinkAndDeltaOutcome> {
  const copies = seedManifest.consortium.copies;
  const ws = seedManifest.workspaces.consortium.id;
  await linkDataset(caller, project.projectId, copies.krakow.datasetId);
  await linkDataset(caller, project.projectId, copies.malaga.datasetId);
  const union = await unionDatasets(caller, { projectId: project.projectId, datasetIds: [copies.krakow.datasetId, copies.malaga.datasetId], name: `PRECISE-MED pooled consortium ${runToken}` });
  await linkDataset(caller, project.projectId, union.datasetId);
  const pooledDelta = await deltaOn(caller, ws, project.projectId, union.datasetId);
  const krakow = await deltaOn(caller, ws, project.projectId, copies.krakow.datasetId);
  const malaga = await deltaOn(caller, ws, project.projectId, copies.malaga.datasetId);
  // Round 3: the per-centre Delta outputs are NOT linked here — they carry `delta_homa_ir` too, so
  // linked before the launch they would make every question `data_ambiguous`. `linkForReruns` links
  // them after the launch, for the FR25/FR26 reruns.
  const pooledDeltaBySubject = await readDeltaValuesBySubject(caller, ws, pooledDelta.outputDatasetId, DELTA_MEASUREMENT);
  return { pooledDatasetId: union.datasetId, pooledDelta, perCentreDelta: { krakow, malaga }, pooledDeltaBySubject };
}

/** FR23: the joined table holds one row per subject x timepoint, both centres. */
const JOINED_ROWS = 160;

/**
 * Steps 6 + FR27: the one Governed Join of the three partner layers onto the pooled Delta output.
 * The Delta output and the partners are linked first (their `auto_default` baseline is each run
 * referent); the joined result is linked too, so it is a project dataset the questions resolve
 * against and its own analysis holds the FR27 week-8 snapshot area D reads.
 */
async function joinPartnerLayers(caller: Caller, project: PlanProject, centreProject: PlanProject, seedManifest: SeedManifest, pooledDeltaDatasetId: string): Promise<{ joinRunId: string; joinedDatasetId: string; partnerInput: PartnerInput }> {
  const partners = seedManifest.consortium.partnerDatasets;
  const ws = seedManifest.workspaces.consortium.id;
  await linkDataset(caller, project.projectId, pooledDeltaDatasetId);
  for (const partner of [partners.metabolomics, partners.mrs, partners.pgx]) await linkDataset(caller, project.projectId, partner.datasetId);
  const join = await runGovernedJoin(caller, {
    workspaceId: ws,
    projectId: project.projectId,
    anchorDatasetId: pooledDeltaDatasetId,
    partnerDatasetIds: [partners.metabolomics.datasetId, partners.mrs.datasetId, partners.pgx.datasetId],
    key: ['subject_id', 'timepoint'],
  });
  await verifyJoinedDataset(caller, ws, join.outputDatasetId, JOINED_ROWS);
  await linkDataset(caller, project.projectId, join.outputDatasetId);
  // Round 3, one carrier per question: the join has read its anchor (referent snapshots), so the
  // pooled Delta output — the only other linked dataset carrying `delta_homa_ir` — is unlinked.
  await unlinkDataset(caller, project.projectId, pooledDeltaDatasetId);
  await linkDataset(caller, centreProject.projectId, join.outputDatasetId);
  for (const p of [project, centreProject]) {
    await normalizeProject(caller, p.projectId);
    await waitForResolution(caller, p.projectId, p.sapId, p.sapVersionId);
  }
  const partnerInput = await ensurePartnerInput(caller, project.projectId, join.outputDatasetId);
  return { joinRunId: join.runId, joinedDatasetId: join.outputDatasetId, partnerInput };
}

/** FR27: the joined dataset's own analysis holds one immutable week-8 snapshot (`partnerInput`, §10.4). */
async function ensurePartnerInput(caller: Caller, projectId: string, joinedDatasetId: string): Promise<PartnerInput> {
  const { viewAnalysisId } = await resolveBaselineReferent(caller, projectId, joinedDatasetId);
  const snapshot = await ensureWeek8Snapshot(caller, viewAnalysisId);
  return { viewAnalysisId, snapshotId: snapshot.id, snapshotVersion: snapshot.version, datasetId: joinedDatasetId };
}

export interface LaunchedQuestions {
  pages: Map<string, { runId: string; page: ResultPage | undefined }>;
  verdicts: SapQuestionVerdictView[];
}

/** Step 8: launch every question, wait for verdicts, read each result page. */
async function launchAndRead(caller: Caller, project: PlanProject, questions: readonly { key: string }[]): Promise<LaunchedQuestions> {
  const runIds = new Map<string, string>();
  for (const q of questions) runIds.set(q.key, await launchQuestion(caller, project, project.questionIdByKey.get(q.key)!));
  const verdicts = await waitForVerdicts(caller, project, questions.length);
  const pages = new Map<string, { runId: string; page: ResultPage | undefined }>();
  for (const q of questions) {
    const runId = runIds.get(q.key)!;
    const polled = await readResultPage(caller, project.projectId, runId);
    pages.set(q.key, { runId, page: polled.value.body });
  }
  return { pages, verdicts };
}

export interface WorkflowRerun {
  datasetId: string;
  runId: string;
  page: ResultPage | undefined;
}

/**
 * Items 4 and 11 (FR25/FR26): save a question's run as a workflow, re-run it on another dataset
 * through apply-workflow's own prefilled `launch`, and read each re-run's own result page.
 */
async function saveAndReapply(caller: Caller, project: PlanProject, evidenceId: string, workflowName: string, targetDatasetIds: readonly string[]): Promise<{ templateId: string; reruns: WorkflowRerun[] }> {
  const templateId = await saveAsWorkflow(caller, evidenceId, workflowName);
  const reruns: WorkflowRerun[] = [];
  for (const datasetId of targetDatasetIds) {
    const launch = await applyWorkflowToDataset(caller, project.projectId, templateId, datasetId);
    const runId = await launchAppliedWorkflow(caller, launch);
    const polled = await readResultPage(caller, project.projectId, runId);
    reruns.push({ datasetId, runId, page: polled.value.body });
  }
  return { templateId, reruns };
}

/** FR25/FR26: the per-centre Delta outputs, linked only now — after every question launched (see header (b)). */
async function linkForReruns(caller: Caller, project: PlanProject, deltas: Record<'krakow' | 'malaga', DeltaRunResult>): Promise<void> {
  for (const output of [deltas.krakow.outputDatasetId, deltas.malaga.outputDatasetId]) await linkDataset(caller, project.projectId, output);
}

/** FR22: compares every served Δhoma_ir with `expected-results.json`, stopping at the first mismatch (FR28). */
export function compareDeltas(expected: ExpectedResults, servedByPooled: Record<string, number | undefined>): ComparedValue[] {
  return compareDeltaBySubject(expected.delta, servedByPooled, 'delta');
}

export { assertExpectedN, assertVerdict, compareAll, ensureWeek8Snapshot, verifyJoinResultShape };
export { buildCentrePlan, buildMainPlan, joinPartnerLayers, launchAndRead, linkAndDelta, saveAndReapply };

/**
 * PURE — round 2, item 4: an empty comparison is NO EVIDENCE. It becomes one value that can never
 * match (`actual` undefined), so `[].every(...)`'s vacuous `true` can reach neither a trace row's
 * `match` nor the run verdict.
 */
export function withEvidence(values: readonly ComparedValue[], key: string): ComparedValue[] {
  return values.length > 0 ? [...values] : [{ id: `${key}.noValuesCompared`, kind: 'n', expected: 1, actual: undefined }];
}

/** PURE — `match` only when at least one value was compared and every one is within tolerance. */
export function allMatched(outcomes: readonly ValueOutcome[]): boolean {
  return outcomes.length > 0 && outcomes.every((o) => o.match);
}

function toFlatMap(outcomes: readonly ValueOutcome[], side: 'expected' | 'actual'): Record<string, number | undefined> {
  const out: Record<string, number | undefined> = {};
  for (const o of outcomes) out[o.id] = o[side];
  return out;
}

export interface QuestionServed {
  key: string;
  template: string;
  projectId: string;
  runId: string;
  page: ResultPage | undefined;
  verdict: SapQuestionVerdictView | undefined;
  evidence: AnalysisEvidence | null;
}

/**
 * AXI-2908 (AC13): a trace `deepLink` is the FRONT result page `/projects/:projectId/runs/:runId`
 * (`axiome-front/src/App.tsx:434`, `ResultPage`); `.../result-page` is the GATEWAY read route
 * (`launch.ts:102`), which the app does not serve.
 */
export function resultPageDeepLink(projectId: string, runId: string): string {
  return `/projects/${projectId}/runs/${runId}`;
}

/** §10.4: one question's served/expected/match row, built from its own `ComparedValue[]` (never from "it ran"). */
export function questionTraceEntry(q: QuestionServed, comparedValues: readonly ComparedValue[]): QuestionTraceEntry {
  const outcomes = comparedValues.map(compareValue);
  return {
    key: q.key,
    template: q.template,
    runId: q.runId,
    state: q.page?.state ?? 'unknown',
    // §10.4's `verdict`: the question's PLAN verdict off the SAP verdicts route (FR24).
    verdict: q.verdict?.verdict ?? 'unknown',
    evidence: { id: q.evidence?.id ?? null, version: q.evidence?.version ?? null, viewAnalysisId: q.page?.analysisId ?? q.verdict?.viewAnalysisId ?? null },
    served: toFlatMap(outcomes, 'actual'),
    expected: toFlatMap(outcomes, 'expected'),
    match: allMatched(outcomes),
    deepLink: resultPageDeepLink(q.projectId, q.runId),
  };
}

export function workflowRerunTraceEntry(projectId: string, rerun: WorkflowRerun, comparedValues: readonly ComparedValue[]): WorkflowRerunTraceEntry {
  const outcomes = comparedValues.map(compareValue);
  return {
    datasetId: rerun.datasetId,
    runId: rerun.runId,
    served: toFlatMap(outcomes, 'actual'),
    expected: toFlatMap(outcomes, 'expected'),
    match: allMatched(outcomes),
    deepLink: resultPageDeepLink(projectId, rerun.runId),
  };
}

function expectedOf<T>(expectedResults: ExpectedResults, path: 'questions' | 'centre', key: string): T {
  return (expectedResults[path] as Record<string, unknown>)[key] as T;
}

/**
 * Step 12: every served value of every planned question, each list guarded by `withEvidence`.
 * Q3 is ALWAYS the `bmi` variant (T4 takes one covariate — lead decision 2026-12-06; `bmi_site`
 * stays in the file but is never compared); CQ2 (present only when G2 is `adjusted`) is compared
 * against `centre.CQ2`'s Spearman entry.
 */
export function compareQuestions(expectedResults: ExpectedResults, questionKeys: readonly string[], page: (key: string) => ResultPage | undefined): Record<string, ComparedValue[]> {
  const q3Variant = expectedOf<{ variants: Record<string, ExpectedPartialCorrelationVariant> }>(expectedResults, 'questions', 'Q3').variants.bmi;
  const q4Strata = expectedOf<{ strata: Record<string, ExpectedKruskalStratum> }>(expectedResults, 'questions', 'Q4').strata;
  const q5Cells = expectedOf<{ cells: ExpectedMatrixCell[] }>(expectedResults, 'questions', 'Q5').cells;
  const all: Record<string, () => ComparedValue[]> = {
    Q1: () => compareCorrelation(page('Q1'), expectedOf<ExpectedCorrelation>(expectedResults, 'questions', 'Q1'), 'Q1'),
    Q2: () => compareMannWhitney(page('Q2'), expectedOf<ExpectedMannWhitney>(expectedResults, 'questions', 'Q2'), 'Q2'),
    Q3: () => comparePartialCorrelation(page('Q3'), q3Variant, 'Q3'),
    Q4: () => [...compareKruskalWallis(page('Q4'), q4Strata, 'Q4'), ...compareDunnPosthoc(page('Q4'), q4Strata, 'Q4')],
    Q5: () => compareCorrelationMatrix(page('Q5'), q5Cells, 'Q5'),
    CQ1: () => compareMannWhitney(page('CQ1'), expectedOf<ExpectedMannWhitney>(expectedResults, 'centre', 'CQ1'), 'CQ1'),
    CQ2: () => comparePartialCorrelation(page('CQ2'), expectedOf<ExpectedPartialCorrelationVariant>(expectedResults, 'centre', 'CQ2'), 'CQ2'),
  };
  const out: Record<string, ComparedValue[]> = {};
  for (const key of questionKeys) {
    const compare = all[key];
    if (!compare) throw new Error(`no comparison is defined for question ${key}`);
    out[key] = withEvidence(compare(), key);
  }
  return out;
}

/** Step 12: the two saved workflows' re-runs (FR25 Málaga T2, FR26 per-centre primary). */
function compareReruns(expectedResults: ExpectedResults, stratification: { reruns: WorkflowRerun[] }, primary: { reruns: WorkflowRerun[] }): Record<string, ComparedValue[]> {
  const perCentre = expectedOf<Record<'krakow' | 'malaga', ExpectedCorrelation>>(expectedResults, 'centre', 'perCentrePrimary');
  const malagaT2Strata = expectedOf<{ strata: Record<string, ExpectedKruskalStratum> }>(expectedResults, 'centre', 'malagaT2Rerun').strata;
  const strat = stratification.reruns[0]?.page;
  return {
    stratMalaga: withEvidence([...compareKruskalWallis(strat, malagaT2Strata, 'Q4.malaga'), ...compareDunnPosthoc(strat, malagaT2Strata, 'Q4.malaga')], 'Q4.malaga'),
    primaryKrakow: withEvidence(compareCorrelation(primary.reruns[0]?.page, perCentre.krakow, 'Q1.rerun.krakow'), 'Q1.rerun.krakow'),
    primaryMalaga: withEvidence(compareCorrelation(primary.reruns[1]?.page, perCentre.malaga, 'Q1.rerun.malaga'), 'Q1.rerun.malaga'),
  };
}

/** FR25/FR26 guard: a question whose analysis holds no evidence is never silently skipped. */
async function saveAndReapplyFromEvidence(caller: Caller, project: PlanProject, evidence: AnalysisEvidence | null, workflowName: string, targetDatasetIds: readonly string[]): Promise<{ templateId: string; reruns: WorkflowRerun[] }> {
  if (!evidence) throw new Error(`cannot save "${workflowName}" as a workflow: its source run's analysis holds no evidence`);
  return saveAndReapply(caller, project, evidence.id, workflowName, targetDatasetIds);
}

async function evidenceOf(caller: Caller, page: ResultPage | undefined): Promise<AnalysisEvidence | null> {
  return page?.analysisId ? readAnalysisEvidence(caller, page.analysisId) : null;
}

/** PURE — the centre project's keys are `CQ<n>` (FR21); everything else is the main project's. */
export function isCentreKey(key: string): boolean {
  return key.startsWith('CQ');
}

export async function runProcedure(input: ProcedureInput, newStudy: boolean): Promise<ProcedureOutcome> {
  const { caller, seedManifest, expectedResults, g2Outcome } = input;
  const centreQuestions = centrePlanQuestions(g2Outcome);
  const allQuestions = [...MAIN_PLAN_QUESTIONS, ...centreQuestions];
  const templateOf = (key: string) => allQuestions.find((q) => q.key === key)!.templateId;
  const mainProject = await buildMainPlan(input, newStudy); // 1-4
  const centreProject = await buildCentrePlan(input, newStudy); // 10, project half
  const projectOf = (key: string) => (isCentreKey(key) ? centreProject : mainProject);
  const linked = await linkAndDelta(caller, mainProject, seedManifest, input.runToken); // 5, 7
  assertExpectedN('delta pooled', expectedResults.population.n.pooled, Object.keys(expectedResults.delta).length);
  const deltaValues = withEvidence(compareDeltas(expectedResults, linked.pooledDeltaBySubject), 'delta');
  const joined = await joinPartnerLayers(caller, mainProject, centreProject, seedManifest, linked.pooledDelta.outputDatasetId); // 6, FR27
  const main = await launchAndRead(caller, mainProject, MAIN_PLAN_QUESTIONS); // 8
  assertVerdict('Q1', 'met', mainProject.questionIdByKey.get('Q1'), main.verdicts);
  assertVerdict('Q4', 'not_tested', mainProject.questionIdByKey.get('Q4'), main.verdicts);
  const centre = await launchAndRead(caller, centreProject, centreQuestions); // 10, launch half
  const pageOf = (key: string) => (isCentreKey(key) ? centre.pages.get(key) : main.pages.get(key));
  const evidence = new Map<string, AnalysisEvidence | null>();
  for (const q of allQuestions) evidence.set(q.key, await evidenceOf(caller, pageOf(q.key)?.page));
  const deltas = linked.perCentreDelta;
  await linkForReruns(caller, mainProject, deltas);
  const stratification = await saveAndReapplyFromEvidence(caller, mainProject, evidence.get('Q4')!, 'PRECISE-MED tertile x valproate stratification', [deltas.malaga.outputDatasetId]); // 9
  const primary = await saveAndReapplyFromEvidence(caller, mainProject, evidence.get('Q1')!, 'PRECISE-MED primary Spearman', [deltas.krakow.outputDatasetId, deltas.malaga.outputDatasetId]); // 11
  const byQuestion = compareQuestions(expectedResults, allQuestions.map((q) => q.key), (key) => pageOf(key)?.page);
  const byRerun = compareReruns(expectedResults, stratification, primary);
  const comparison = compareAll([...deltaValues, ...Object.values(byQuestion).flat(), ...byRerun.stratMalaga, ...byRerun.primaryKrakow, ...byRerun.primaryMalaga]); // 12 (FR28)
  const verdictOf = (key: string) => [...main.verdicts, ...centre.verdicts].find((v) => v.questionId === projectOf(key).questionIdByKey.get(key));
  const questions = allQuestions.map(({ key }) =>
    questionTraceEntry({ key, template: templateOf(key), projectId: projectOf(key).projectId, runId: pageOf(key)?.runId ?? '', page: pageOf(key)?.page, verdict: verdictOf(key), evidence: evidence.get(key) ?? null }, byQuestion[key]),
  );
  const workflows: Record<string, WorkflowTraceEntry> = {
    stratification: { templateId: stratification.templateId, name: 'PRECISE-MED tertile x valproate stratification', sourceRunId: pageOf('Q4')?.runId ?? '', reruns: stratification.reruns.map((r, i) => workflowRerunTraceEntry(mainProject.projectId, r, i === 0 ? byRerun.stratMalaga : [])) },
    primary: { templateId: primary.templateId, name: 'PRECISE-MED primary Spearman', sourceRunId: pageOf('Q1')?.runId ?? '', reruns: [workflowRerunTraceEntry(mainProject.projectId, primary.reruns[0], byRerun.primaryKrakow), workflowRerunTraceEntry(mainProject.projectId, primary.reruns[1], byRerun.primaryMalaga)] },
  };
  const runIds = new Map<string, string>();
  for (const [key, entry] of [...main.pages, ...centre.pages]) runIds.set(key, entry.runId);
  stratification.reruns.forEach((r, i) => runIds.set(`Q4.malaga.${i}`, r.runId));
  primary.reruns.forEach((r, i) => runIds.set(`Q1.rerun.${i}`, r.runId));
  const q1Evidence = evidence.get('Q1') ?? null;
  return {
    mainProject,
    centreProject,
    pooledDatasetId: linked.pooledDatasetId,
    pooledDeltaDatasetId: linked.pooledDelta.outputDatasetId,
    perCentreDeltaDatasetIds: { krakow: deltas.krakow.outputDatasetId, malaga: deltas.malaga.outputDatasetId },
    deltaRunIds: { pooled: linked.pooledDelta.runId, krakow: deltas.krakow.runId, malaga: deltas.malaga.runId },
    joinRunId: joined.joinRunId,
    joinedDatasetId: joined.joinedDatasetId,
    partnerInput: joined.partnerInput,
    primaryEvidence: { projectId: mainProject.projectId, viewAnalysisId: pageOf('Q1')?.page?.analysisId ?? null, evidenceId: q1Evidence?.id ?? null, version: q1Evidence?.version ?? null },
    comparison,
    runIds,
    questions,
    workflows,
  };
}
