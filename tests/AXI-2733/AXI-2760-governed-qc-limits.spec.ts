import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { approveSeededRules } from '../AXI-1762/seeded-rule-approval';
import { ReviewWorld, deleteFixtureRules } from '../AXI-1762/AXI-1765-rule-review-fixtures';
import {
  ARM_BINDINGS,
  SUBJECTS_PER_ARM,
  ensureOrg,
  makeQcScope,
  qcRunBody,
  qcSummaryOf,
  stateQcPolicy,
  submitQcRun,
  verdictRun,
  type QcScope,
} from './harness/qc-run-scope';
import { SCOPED_LIMIT_LITERAL, servedWorkspaceArmRule } from './harness/workspace-qc-rule';

/**
 * AXI-2760 (epic AXI-2733, area R-B — RBRC FR12, FR13, FR14, AC10, EC7; design note AXI-2759 §4):
 * IMM-QC-12's per-arm subject floor is a governed `qc.rule_gate` parameter (`min_arm_subjects`).
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2733-Investigator-SAP-Follow-Ups.md`, section
 * "AXI-2760 - R-B".
 *
 * API level, LLM-free, real gateway -> organization-service (the QC executor runs in process; no
 * bio-compute job). Every scenario runs in its OWN fresh workspace (a policy is per workspace, and
 * a fresh dataset version never dedups onto another scenario). The fixture has 12 subjects per arm,
 * so the seeded floor (10) passes and a governed floor of 15 fails: the verdict itself proves which
 * limit was judged against, not only the stamp.
 *
 * Writes approval records (IMM-QC-12 served, one workspace QC rule approved): on the shared demo
 * gateway this needs `E2E_ALLOW_SEED_APPROVAL=1` (see `seeded-rule-approval.ts`).
 */

const ORG = 'AXI-2760 Governed QC Limits Org';
const GOVERNED_FLOOR = 15;
const SEEDED_FLOOR = 10;
const LOOSE_RUN_FLOOR = 3;
const RUN = Date.now().toString(36);

let api: Api;
let world: ReviewWorld;
let orgId: string;
let immQc12: string;

test.describe.configure({ mode: 'serial', timeout: 300_000 });

test.beforeAll(async () => {
  test.setTimeout(300_000);
  api = await adminApi();
  world = await ReviewWorld.create();
  orgId = await ensureOrg(api, ORG);
  immQc12 = (await approveSeededRules(['IMM-QC-12']))['IMM-QC-12'];
});

test.afterAll(async () => {
  if (world) await deleteFixtureRules(world.admin);
  await world?.dispose();
  await api?.ctx.dispose();
});

async function runImmQc12(scope: QcScope, extraParams: Record<string, unknown> = {}) {
  const id = await submitQcRun(api, scope, qcRunBody(scope, immQc12, { columnBindings: ARM_BINDINGS, ...extraParams }));
  const run = await verdictRun(api, scope, id);
  expect(run.status, `IMM-QC-12 run: ${JSON.stringify(run)}`).toBe('SUCCEEDED');
  return qcSummaryOf(run);
}

test.describe('AXI-2760 R-B - IMM-QC-12 limit governed through AnalysisPolicy (API, real backend)', { tag: ['@SI-017'] }, () => {
  test('AC10 FR12 FR13 - a project default min_arm_subjects is applied and recorded as customer config @SI-017', async () => {
    // Arrange
    const scope = await makeQcScope(api, orgId, 'AXI-2760 project default');
    await stateQcPolicy(api, scope, { min_arm_subjects: GOVERNED_FLOOR });

    // Act
    const qc = await runImmQc12(scope);

    // Assert - 12 subjects per arm fail the governed 15: the governed limit decided the verdict.
    expect(qc.verdict, JSON.stringify(qc)).toBe('block');
    expect(qc.guardThresholds.substitutions).toEqual([
      expect.objectContaining({
        guard: 'min_arm_subjects',
        parameterKey: 'min_arm_subjects',
        shippedValue: SEEDED_FLOOR,
        appliedValue: GOVERNED_FLOOR,
        provenance: 'customer_config',
      }),
    ]);
    expect(qc.guardThresholds.refusals).toEqual([]);
    expect(qc.datasetSummary.message).toContain(`min_arm_subjects ${GOVERNED_FLOOR} (customer config)`);
  });

  test('FR12 FR14 - with no policy the seeded 10 is used and named as the platform default awaiting confirmation @SI-017', async () => {
    // Arrange
    const scope = await makeQcScope(api, orgId, 'AXI-2760 no policy');

    // Act
    const qc = await runImmQc12(scope);

    // Assert
    expect(qc.verdict, JSON.stringify(qc)).toBe('pass');
    expect(qc.guardThresholds.substitutions).toEqual([
      expect.objectContaining({ appliedValue: SEEDED_FLOOR, provenance: 'v0_default_awaiting_confirmation' }),
    ]);
    expect(qc.guardThresholds.refusals).toEqual([]);
  });

  test('AC10 FR13 EC7 - a run_override min_arm_subjects is refused and recorded beside the project default, which still judges @SI-017', async () => {
    // Arrange - a project default exists, and the run carries its own (looser) limit.
    const scope = await makeQcScope(api, orgId, 'AXI-2760 run override');
    await stateQcPolicy(api, scope, { min_arm_subjects: GOVERNED_FLOOR });

    // Act
    const qc = await runImmQc12(scope, { min_arm_subjects: LOOSE_RUN_FLOOR });

    // Assert - the governed 15 still judges (12 subjects block), never the run's 3 nor the seeded 10.
    expect(qc.verdict, JSON.stringify(qc)).toBe('block');
    expect(qc.guardThresholds.substitutions).toEqual([
      expect.objectContaining({ appliedValue: GOVERNED_FLOOR, provenance: 'customer_config' }),
    ]);
    expect(qc.guardThresholds.refusals).toEqual([
      expect.objectContaining({
        guard: 'min_arm_subjects',
        parameterKey: 'min_arm_subjects',
        origin: 'run_override',
        offeredValue: LOOSE_RUN_FLOOR,
      }),
    ]);
    expect(qc.datasetSummary.message).toContain(`min_arm_subjects ${GOVERNED_FLOOR} (customer config)`);
    expect(qc.datasetSummary.message).toContain('REFUSED LIMIT(S): min_arm_subjects');
  });

  test('AC10 EC7 - with no policy, a run_override is refused and recorded; the seeded limit judges @SI-017', async () => {
    // Arrange - no policy; the run carries a STRICTER limit, which would block 12 subjects if applied.
    const scope = await makeQcScope(api, orgId, 'AXI-2760 run override no policy');

    // Act
    const qc = await runImmQc12(scope, { min_arm_subjects: 30 });

    // Assert - the seeded 10 passes 12 subjects: the run's 30 was not applied.
    expect(qc.verdict, JSON.stringify(qc)).toBe('pass');
    expect(qc.guardThresholds.substitutions).toEqual([
      expect.objectContaining({ appliedValue: SEEDED_FLOOR, provenance: 'v0_default_awaiting_confirmation' }),
    ]);
    expect(qc.guardThresholds.refusals).toEqual([
      expect.objectContaining({ parameterKey: 'min_arm_subjects', origin: 'run_override', offeredValue: 30 }),
    ]);
  });

  test('FR13 - the governed limit is scoped to IMM-QC-12: another rule reading min_arm_subjects keeps its literal @SI-017', async () => {
    // Arrange - the same workspace states the governed 15; a second QC rule asks ">= 2 subjects".
    const scope = await makeQcScope(api, orgId, 'AXI-2760 rule scope');
    await stateQcPolicy(api, scope, { min_arm_subjects: GOVERNED_FLOOR });
    const otherRule = await servedWorkspaceArmRule(api, world, scope, RUN);

    // Act
    const id = await submitQcRun(api, scope, qcRunBody(scope, otherRule, { columnBindings: ARM_BINDINGS }));
    const run = await verdictRun(api, scope, id);

    // Assert - judged against its own 2, never the governed 15 (12 subjects would fail 15).
    expect(run.status, JSON.stringify(run)).toBe('SUCCEEDED');
    const qc = qcSummaryOf(run);
    expect(SUBJECTS_PER_ARM).toBeGreaterThanOrEqual(SCOPED_LIMIT_LITERAL);
    expect(qc.verdict, JSON.stringify(qc)).toBe('pass');
    expect(qc.guardThresholds).toEqual({ substitutions: [], refusals: [] });

    // ...while IMM-QC-12 in the SAME workspace is still judged against the governed 15.
    const governed = await runImmQc12(scope);
    expect(governed.verdict).toBe('block');
    expect(governed.guardThresholds.substitutions[0]).toMatchObject({ appliedValue: GOVERNED_FLOOR, provenance: 'customer_config' });
  });
});
