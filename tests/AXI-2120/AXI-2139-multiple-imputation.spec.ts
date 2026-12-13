import { test, expect } from '@playwright/test';
import { adminApi, asList, type Api } from '../AXI-1435/harness/api';
import {
  ensureTenant, ingestFixture, assignProfileAndVerify, ensureAnalysis, pollTerminal,
  type Tenant, type Analysis,
} from '../AXI-1435/harness/seed';
import { approveCarriersFor } from '../AXI-1762/seeded-rule-approval';
import { join } from 'node:path';

/**
 * AXI-2139 (epic AXI-2120 Clinical Model Fits — FR9, FR10, AC4, AC13, EC5, EC11; ruling O5).
 * Software items: @SI-017 (operation registry, rule-runs), @SI-021 (mixed_model_execution
 * pipeline), @SI-023 (statsmodels_mixed_lm adapter).
 *
 * REST-only, like AXI-2142's spec: `stats.multiple_imputation` has no UI of its own yet. The
 * surface this story adds is the governed rule-run API:
 *   POST /api/v1/rule-runs/preflight, POST /api/v1/rule-runs, GET /api/v1/rule-runs/:id/table.
 *
 * This spec exists specifically to prove the FR10/AC4/O5 governed-threshold STAMP reaches the
 * dispatched run's output row — review bounce #1 finding B2 found it silently dropped on every
 * real run (an earlier resolver step, `resolveUpstreamFitParams`, stripped it and never re-added
 * it); an API-level check of `thresholdOrigin` on the output row is exactly the check that would
 * have caught it, and does now (scenario 3).
 *
 * TWO FIXTURES, both 20 rows, outcome + two numeric covariates (`x1`, `x2`):
 *   - `axi2139-imputation-complete.csv`: no missing covariate values (missingFraction = 0),
 *     at or below the 0.03 default threshold -> decision = 'complete_case'.
 *   - `axi2139-imputation-sparse.csv`: 4/20 rows (20%) missing `x1`, above the default threshold
 *     -> decision = 'imputed'.
 */

const OP = 'stats.multiple_imputation';
const FIXTURES = join(process.cwd(), 'tests', 'AXI-2120', 'fixtures');
const SEED = 20260101;
const IMPUTATION_COUNT = 5;

test.describe.configure({ mode: 'serial', timeout: 180_000 });

let api: Api;
let tenant: Tenant;

test.beforeAll(async () => {
  test.setTimeout(300_000);
  api = await adminApi();
  tenant = await ensureTenant(api);
  await approveCarriersFor([OP]);
});

test.afterAll(async () => {
  await api?.ctx.dispose();
});

function submission(datasetId: string, analysis: Analysis, operationParams: Record<string, unknown>) {
  return {
    ruleId: tenant.ruleIds[OP],
    runKind: 'STATISTICAL',
    operationId: OP,
    roleBindings: { outcomeColumn: 'outcome', covariates: ['x1', 'x2'] },
    operationParams,
    projectId: tenant.projectId,
    workspaceId: tenant.workspaceId,
    datasetId,
    snapshotId: analysis.snapshotId,
    viewAnalysisId: analysis.analysisId,
    scope: 'FILTERED',
  };
}

async function ingestAnalysis(fixture: string, name: string): Promise<{ datasetId: string; analysis: Analysis }> {
  const datasetId = await ingestFixture(api, tenant, fixture, FIXTURES);
  await assignProfileAndVerify(api, tenant, ['patient_id', 'timepoint']);
  const analysis = await ensureAnalysis(api, tenant, name, datasetId);
  return { datasetId, analysis };
}

/**
 * Runs the operation to a materialised result and returns its per-term output rows.
 * Mirrors AXI-2142's own `resultRow` exactly: poll for a TERMINAL status (never GET
 * the table immediately — the job is still QUEUED/RUNNING at that point), accept
 * either SUCCEEDED or DEDUPED, and on a DEDUPE follow `dedupedFromRunId` to the
 * canonical run that actually carries the result table.
 */
async function resultRows(
  datasetId: string,
  analysis: Analysis,
  operationParams: Record<string, unknown>,
): Promise<Record<string, any>[]> {
  const submit = await api.post(
    '/api/v1/rule-runs',
    submission(datasetId, analysis, operationParams),
    tenant.headers,
  );
  expect(submit.status, `submit -> ${submit.status}: ${JSON.stringify(submit.body)}`).toBeLessThan(300);
  const run = await pollTerminal(api, tenant, submit.body.ruleRunId);
  expect(['SUCCEEDED', 'DEDUPED'], `run ${run.id}: ${run.statusMessage ?? run.errorMessage ?? ''}`)
    .toContain(run.status);
  const resultRunId = run.status === 'DEDUPED' ? (submit.body.dedupedFromRunId ?? run.dedupedFromRunId) : run.id;
  const table = await api.get(`/api/v1/rule-runs/${resultRunId}/table`, tenant.headers);
  expect(table.status).toBe(200);
  const rows = asList(table.body?.rows ?? []);
  expect(rows.length).toBeGreaterThan(0);
  return rows;
}

test.describe('AXI-2139 — stats.multiple_imputation through the governed rule-run API @SI-017 @SI-021 @SI-023', () => {
  test('AC13/EC11 — a run with no seed is refused at execute, before any run exists', async () => {
    const { datasetId, analysis } = await ingestAnalysis(
      'axi2139-imputation-complete.csv',
      'AXI-2139 no-seed refusal',
    );
    const execute = await api.post(
      '/api/v1/rule-runs',
      submission(datasetId, analysis, { outcomeType: 'continuous', imputationCount: IMPUTATION_COUNT }),
      tenant.headers,
    );
    expect(execute.status, JSON.stringify(execute.body)).toBe(400);
    expect(JSON.stringify(execute.body)).toMatch(/seed/i);
    expect(execute.body?.ruleRunId).toBeUndefined();
  });

  test('FR9/FR10 — low missingness takes the complete-case path (decision stamped on every row)', async () => {
    const { datasetId, analysis } = await ingestAnalysis(
      'axi2139-imputation-complete.csv',
      'AXI-2139 complete-case',
    );
    const rows = await resultRows(datasetId, analysis, {
      outcomeType: 'continuous',
      seed: SEED,
      imputationCount: IMPUTATION_COUNT,
    });
    for (const row of rows) {
      expect(row.decision).toBe('complete_case');
      expect(Number(row.missingFraction)).toBe(0);
      expect(row.imputationsUsed ?? null).toBeNull();
      expect(Number(row.seedUsed)).toBe(SEED);
    }
  });

  test('FR9/FR10 — high missingness takes the imputed (MICE/PMM pooled) path', async () => {
    const { datasetId, analysis } = await ingestAnalysis(
      'axi2139-imputation-sparse.csv',
      'AXI-2139 imputed',
    );
    const rows = await resultRows(datasetId, analysis, {
      outcomeType: 'continuous',
      seed: SEED,
      imputationCount: IMPUTATION_COUNT,
    });
    for (const row of rows) {
      expect(row.decision).toBe('imputed');
      expect(Number(row.missingFraction)).toBeGreaterThan(0.03);
      expect(Number(row.imputationsUsed)).toBe(IMPUTATION_COUNT);
      expect(Number(row.seedUsed)).toBe(SEED);
    }
  });

  test('AC4/O5/B2-regression — the governed threshold VALUE, ORIGIN and POLICY VERSION reach the output row', async () => {
    const { datasetId, analysis } = await ingestAnalysis(
      'axi2139-imputation-complete.csv',
      'AXI-2139 threshold stamp',
    );
    // Deliberately DIFFERENT operationParams from scenario 2 (above) even though this
    // reuses the same fixture — a different `imputationCount` and `seed` keep this
    // submission's fingerprint distinct, so a DEDUPE onto scenario 2's run can never
    // mask what THIS scenario claims to test (the reviewer's round-2 finding).
    const rows = await resultRows(datasetId, analysis, {
      outcomeType: 'continuous',
      seed: SEED + 1,
      imputationCount: IMPUTATION_COUNT + 2,
    });
    for (const row of rows) {
      // Review bounce #1 finding B2: these two companion keys were silently stripped
      // before dispatch on every real run. This is the regression check for that fix.
      // No workspace AnalysisPolicy entry was ever authored in this tenant, so the
      // ONLY correct stamped shape is the registry default, with a NULL policy
      // version (`AnalysisPolicyService.resolveForOperation`'s `policy?.version ??
      // null` path) — asserted explicitly, never coerced through `?? null` first
      // (that would pass whether the key existed or not).
      expect(Number(row.thresholdUsed)).toBe(0.03);
      expect(row.thresholdOrigin).toBe('registry_default');
      expect(Object.prototype.hasOwnProperty.call(row, 'thresholdPolicyVersion')).toBe(true);
      expect(row.thresholdPolicyVersion).toBeNull();
    }
  });
});
