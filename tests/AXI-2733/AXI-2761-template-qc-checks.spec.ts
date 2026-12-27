import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { approveCarriersFor, approveSeededRules } from '../AXI-1762/seeded-rule-approval';
import { ensureOrg } from './harness/qc-run-scope';
import {
  SUBJECT_COLUMN,
  declareBatchPartition,
  launchAndSettle,
  makeTemplateScope,
  projectRuns,
  qcChecksOf,
  qcSummaryOfRun,
  replayBody,
  saveAsWorkflow,
  signOffAndComplete,
  t1Body,
} from './harness/template-qc-launch';

/**
 * AXI-2761 (epic AXI-2733, area R-H — RBRC FR5, FR6, FR7, FR17, FR22, AC2, EC2, EC3; design note
 * AXI-2759 §3, §8): an opening template DECLARES the QC checks its result carries. T1/T2 declare
 * IMM-QC-12 (distinct subjects per arm) and IMM-QC-02 (batch variance, only when the dataset declares
 * a batch partition). They compile into `qc_check` nodes that share the result's referent, so the QC
 * run reads the same snapshot the statistic read; a refused check fails only its own step.
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2733-Investigator-SAP-Follow-Ups.md`, section
 * "AXI-2761 - R-H".
 *
 * API level, LLM-free (an opening template compiles deterministically), real gateway ->
 * organization-service -> bio-compute (the Mann-Whitney U step). Every scenario runs in its OWN
 * fresh workspace (see `harness/template-qc-launch.ts`), so nothing dedups onto an earlier run.
 *
 * Writes approval records (IMM-QC-12, IMM-QC-02 and the Mann-Whitney carrier served): on the shared
 * demo gateway this needs `E2E_ALLOW_SEED_APPROVAL=1` (see `seeded-rule-approval.ts`).
 */

const ORG = 'AXI-2761 Template QC Checks Org';
const MANN_WHITNEY = 'stats.mann_whitney_u';

let api: Api;
let orgId: string;
let immQc12: string;
let immQc02: string;

test.describe.configure({ mode: 'serial', timeout: 360_000 });

test.beforeAll(async () => {
  test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
  api = await adminApi();
  orgId = await ensureOrg(api, ORG);
  const served = await approveSeededRules(['IMM-QC-12', 'IMM-QC-02']);
  immQc12 = served['IMM-QC-12'];
  immQc02 = served['IMM-QC-02'];
  await approveCarriersFor([MANN_WHITNEY]);
});

test.afterAll(async () => {
  await api?.ctx.dispose();
});

test.describe('AXI-2761 R-H - template-declared QC checks on the result (API, real backend)', { tag: ['@SI-045', '@SI-047'] }, () => {
  test('FR5 AC2 FR22 - a T1 launch carries IMM-QC-12 on the result snapshot; no batch partition, no IMM-QC-02 @SI-045 @SI-047', async () => {
    // Arrange
    const scope = await makeTemplateScope(api, orgId, 'AXI-2761 T1 launch', 'axi-2761-arms.csv');

    // Act
    const launch = await launchAndSettle(api, scope, t1Body(scope));

    // Assert - the launch ran exactly the declared check, bound to the grouping slot and the mapped subject key.
    const run = await signOffAndComplete(api, scope, launch);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');
    const checks = await qcChecksOf(api, scope, launch);
    expect(Object.keys(checks)).toEqual(['IMM-QC-12']);
    const check = checks['IMM-QC-12'];
    expect(check.ruleId).toBe(immQc12);
    expect(check.operationParams.columnBindings).toEqual({ 'min_arm_subjects.grouping': 'arm', 'min_arm_subjects.subject': SUBJECT_COLUMN });
    // ...and its QC run read the SAME snapshot the Mann-Whitney U result read.
    const [result] = await projectRuns(api, scope, { operationId: MANN_WHITNEY });
    expect(result, 'a Mann-Whitney U run exists').toBeTruthy();
    expect(check.snapshotId).toBe(result.snapshotId);
    const qc = await qcSummaryOfRun(api, scope, check);
    expect(qc.resolvedAttributes).toContain('min_arm_subjects');
    expect(qc.verdict, JSON.stringify(qc)).toBe('pass'); // 12 subjects per arm, seeded floor 10
    expect(await projectRuns(api, scope, { ruleId: immQc02 })).toEqual([]);
  });

  test('FR22 FR6 - IMM-QC-02 runs on the result snapshot once the dataset declares a batch partition @SI-045 @SI-047', async () => {
    // Arrange
    const scope = await makeTemplateScope(api, orgId, 'AXI-2761 batch partition', 'axi-2761-arms-batch.csv');
    await declareBatchPartition(api, scope);

    // Act
    const launch = await launchAndSettle(api, scope, t1Body(scope));

    // Assert
    const run = await signOffAndComplete(api, scope, launch);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');
    const checks = await qcChecksOf(api, scope, launch);
    expect(Object.keys(checks).sort()).toEqual(['IMM-QC-02', 'IMM-QC-12']);
    const batch = checks['IMM-QC-02'];
    expect(batch.ruleId).toBe(immQc02);
    expect(batch.operationParams.columnBindings).toEqual({ batch_variance_explained: 'score' });
    const [result] = await projectRuns(api, scope, { operationId: MANN_WHITNEY });
    expect(result, 'a Mann-Whitney U run exists').toBeTruthy();
    expect(batch.snapshotId).toBe(result.snapshotId);
    const qc = await qcSummaryOfRun(api, scope, batch);
    // The run accounts for the attribute the check is about, whether it could evaluate it or not.
    expect([...qc.resolvedAttributes, ...qc.notEvaluated], JSON.stringify(qc)).toContain('batch_variance_explained');
    // Reported, not pinned: whether a batch partition WITHOUT a site partition is enough to evaluate
    // the rule is an open owner question (AXI-1709's both-partitions test against RBRC FR22).
    test.info().annotations.push({
      type: 'IMM-QC-02 verdict',
      description: JSON.stringify({ verdict: qc.verdict, notEvaluated: qc.notEvaluated, resolvedAttributes: qc.resolvedAttributes }),
    });
  });

  test('FR7 EC3 - a refused IMM-QC-12 fails only its own step; the result step succeeds and the run completes @SI-045 @SI-047', async () => {
    // Arrange - the dataset already carries qc_include/qc_fail_reasons, so every QC run on it is refused (E8).
    const scope = await makeTemplateScope(api, orgId, 'AXI-2761 refused check', 'axi-2761-arms-qc-collision.csv');

    // Act
    const launch = await launchAndSettle(api, scope, t1Body(scope));

    // Assert
    const run = await signOffAndComplete(api, scope, launch);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');
    // Exactly one step failed, with the reason only a QC run gives; every other step, the result's included, succeeded.
    const nodes = run.nodes as any[];
    const failed = nodes.filter((n) => n.status === 'FAILED');
    expect(failed, JSON.stringify(nodes)).toHaveLength(1);
    expect(String(failed[0].error)).toContain('qc_include');
    expect(nodes.filter((n) => n !== failed[0]).map((n) => n.status), JSON.stringify(nodes)).toEqual(['SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED']);
    const [result] = await projectRuns(api, scope, { operationId: MANN_WHITNEY });
    expect(result?.status, 'the Mann-Whitney U result was computed').toBe('SUCCEEDED');
    // The refusal is a refusal to RUN, never a recorded verdict: no IMM-QC-12 run row exists.
    expect(await projectRuns(api, scope, { ruleId: immQc12 })).toEqual([]);
  });

  test('FR17 EC2 - a saved-workflow replay carries IMM-QC-12 unbound and records it as not evaluated @SI-045 @SI-047', async () => {
    // Arrange - a fresh launch (subject key mapped, check bound) saved as a workflow.
    const scope = await makeTemplateScope(api, orgId, 'AXI-2761 replay', 'axi-2761-arms.csv');
    const first = await launchAndSettle(api, scope, t1Body(scope));
    const savedTemplateId = await saveAsWorkflow(api, scope, first.viewAnalysisId);

    // Act
    const replay = await launchAndSettle(api, scope, replayBody(scope, savedTemplateId));

    // Assert - the replayed check binds no subject key the recorded steps did not record (FR102)...
    const replayRun = await signOffAndComplete(api, scope, replay);
    expect(replayRun.status, JSON.stringify(replayRun)).toBe('COMPLETED');
    const bound = (await qcChecksOf(api, scope, first))['IMM-QC-12'];
    expect(bound?.operationParams?.columnBindings, 'the first launch bound the subject key').toMatchObject({ 'min_arm_subjects.subject': SUBJECT_COLUMN });
    const replayed = (await qcChecksOf(api, scope, replay))['IMM-QC-12'];
    expect(replayed, 'the replay ran the declared check').toBeTruthy();
    expect(replayed.operationParams?.columnBindings, JSON.stringify(replayed.operationParams)).toBeUndefined();
    // ...so its QC run degrades and names the attribute it could not evaluate, never a pass.
    const qc = await qcSummaryOfRun(api, scope, replayed);
    expect(qc.verdict, JSON.stringify(qc)).toBe('degrade');
    expect(qc.notEvaluated.length, JSON.stringify(qc)).toBeGreaterThan(0);
    expect(qc.resolvedAttributes).not.toContain('min_arm_subjects');
  });
});
