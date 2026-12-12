import { test, expect } from '@playwright/test';
import { adminApi, asList, type Api } from '../AXI-1435/harness/api';
import {
  ensureTenant, ingestFixture, assignProfileAndVerify, ensureAnalysis, pollTerminal,
  type Tenant, type Analysis,
} from '../AXI-1435/harness/seed';
import { approveCarriersFor } from '../AXI-1762/seeded-rule-approval';
import { join } from 'node:path';

/**
 * AXI-2142 (epic AXI-2120 Clinical Model Fits — FR13, FR14, AC6, EC2, EC3, NFR8; ruling O5).
 * Software items: @SI-017 (operation, margin guard, policy refusal), @SI-021 (TOST pipeline).
 *
 * REST-only, like AXI-2081's spec: `stats.equivalence_tost` has no UI of its own yet (its result
 * panel is FR23's story), so the surface this story adds is the governed rule-run API:
 *   POST /api/v1/rule-runs/preflight, POST /api/v1/rule-runs, GET /api/v1/rule-runs/:id/table,
 *   POST /api/v1/workspaces/:ws/analysis-policy.
 *
 * FIXTURE (`fixtures/axi2142-equivalence.csv`): three arms of 20 rows each, the SAME 20 evenly
 * spaced values 48..52 shifted by 0 (`reference`), +0.3 (`tested`) and +6 (`shifted`). Welch
 * intervals at the default governed alpha (0.05 two-sided, so 95%):
 *   tested - reference   = 0.3, CI [-0.50, 1.10]  -> inside [-3, 3]: equivalent
 *   shifted - reference  = 6.0, CI [ 5.20, 6.80]  -> outside:        equivalence_not_shown
 *   reference - tested   = -0.3 (lower_is_better orients from - to), lower bound -1.10 > -3:
 *                                                                     non_inferior
 * Numbers computed with scipy's t quantile when the fixture was built; the spec asserts verdicts
 * and directions, and the interval only against the margins, never to a digit.
 *
 * Carrier approval: since AXI-1768 a run needs the operation's carrier to be served. The shared
 * fixture refuses to approve on the demo gateway (:3000) unless `E2E_ALLOW_SEED_APPROVAL=1`.
 */

const OP = 'stats.equivalence_tost';
const MARGINS_BLOCK = 'equivalence_margins_are_declared';
const FIXTURES = join(process.cwd(), 'tests', 'AXI-2120', 'fixtures');
const FIXTURE = 'axi2142-equivalence.csv';
const EQUIVALENCE = { design: 'equivalence', lowerMargin: -3, upperMargin: 3 };

test.describe.configure({ mode: 'serial', timeout: 180_000 });

let api: Api;
let tenant: Tenant;
let analysis: Analysis;
let datasetId: string;

test.beforeAll(async () => {
  test.setTimeout(300_000);
  api = await adminApi();
  tenant = await ensureTenant(api);
  await approveCarriersFor([OP]);
  datasetId = await ingestFixture(api, tenant, FIXTURE, FIXTURES);
  await assignProfileAndVerify(api, tenant, ['patient_id', 'timepoint']);
  analysis = await ensureAnalysis(api, tenant, 'AXI-2142 equivalence TOST', datasetId);
});

test.afterAll(async () => {
  await api?.ctx.dispose();
});

function submission(operationParams: Record<string, unknown>) {
  return {
    ruleId: tenant.ruleIds[OP],
    runKind: 'STATISTICAL',
    operationId: OP,
    roleBindings: { groupColumn: 'arm', valueColumn: 'score' },
    operationParams,
    projectId: tenant.projectId,
    workspaceId: tenant.workspaceId,
    datasetId,
    snapshotId: analysis.snapshotId,
    viewAnalysisId: analysis.analysisId,
    scope: 'FILTERED',
  };
}

/** Runs the operation to a materialised result and returns its one output row. */
async function resultRow(operationParams: Record<string, unknown>): Promise<Record<string, any>> {
  const submit = await api.post('/api/v1/rule-runs', submission(operationParams), tenant.headers);
  expect(submit.status, `submit -> ${submit.status}: ${JSON.stringify(submit.body)}`).toBeLessThan(300);
  const run = await pollTerminal(api, tenant, submit.body.ruleRunId);
  expect(['SUCCEEDED', 'DEDUPED'], `run ${run.id}: ${run.statusMessage ?? run.errorMessage ?? ''}`)
    .toContain(run.status);
  const resultRunId = run.status === 'DEDUPED' ? (submit.body.dedupedFromRunId ?? run.dedupedFromRunId) : run.id;
  const table = await api.get(`/api/v1/rule-runs/${resultRunId}/table`, tenant.headers);
  expect(table.status).toBe(200);
  const rows = asList(table.body?.rows ?? []);
  expect(rows, 'one output row').toHaveLength(1);
  return rows[0];
}

test.describe('AXI-2142 — stats.equivalence_tost through the governed rule-run API @SI-017 @SI-021', () => {
  test('AC6/EC2 — a run that declares no margins is refused at preflight (BLOCK) and at execute, before any run exists', async () => {
    const params = { groupFrom: 'reference', groupTo: 'tested', design: 'equivalence' };

    const preflight = await api.post('/api/v1/rule-runs/preflight', submission(params), tenant.headers);
    expect(preflight.status, JSON.stringify(preflight.body)).toBe(200);
    const blocks = (preflight.body.blocks ?? []).map((b: { id: string }) => b.id);
    expect(blocks).toContain(MARGINS_BLOCK);

    const execute = await api.post('/api/v1/rule-runs', submission(params), tenant.headers);
    expect(execute.status, JSON.stringify(execute.body)).toBe(400);
    expect(JSON.stringify(execute.body)).toMatch(/lowerMargin/);
    expect(execute.body?.ruleRunId).toBeUndefined();
  });

  test('AC6 — a complete equivalence declaration passes preflight with no margin BLOCK', async () => {
    const preflight = await api.post(
      '/api/v1/rule-runs/preflight',
      submission({ groupFrom: 'reference', groupTo: 'tested', ...EQUIVALENCE }),
      tenant.headers,
    );
    expect(preflight.status, JSON.stringify(preflight.body)).toBe(200);
    const blocks = (preflight.body.blocks ?? []).map((b: { id: string }) => b.id);
    expect(blocks).not.toContain(MARGINS_BLOCK);
  });

  test('AC6 — equivalence shown: the interval of tested minus reference lies inside the declared margins', async () => {
    const row = await resultRow({ groupFrom: 'reference', groupTo: 'tested', ...EQUIVALENCE });
    expect(row.verdict).toBe('equivalent');
    expect(row.design).toBe('equivalence');
    expect(row.differenceDirection).toBe('to_minus_from');
    expect(row.intervalType).toBe('two_sided');
    expect(Number(row.lowerMargin)).toBe(-3);
    expect(Number(row.upperMargin)).toBe(3);
    expect(Number(row.ciLow)).toBeGreaterThan(-3);
    expect(Number(row.ciHigh)).toBeLessThan(3);
    expect(Number(row.nGroupFrom)).toBe(20);
    expect(Number(row.nGroupTo)).toBe(20);
  });

  test('AC6/EC3 — equivalence not shown: an interval that crosses a margin says neither equivalence nor a difference', async () => {
    const row = await resultRow({ groupFrom: 'reference', groupTo: 'shifted', ...EQUIVALENCE });
    expect(row.verdict).toBe('equivalence_not_shown');
    expect(Number(row.ciHigh)).toBeGreaterThan(3);
    // EC3: no "no difference" test is computed — the only p-values are against the margins.
    expect(Object.keys(row)).not.toContain('pValue');
    expect(row).toHaveProperty('marginPValue');
  });

  test('AC6 — non-inferiority with lower_is_better: the difference is oriented reference minus tested and judged against the lower margin only', async () => {
    const row = await resultRow({
      groupFrom: 'reference',
      groupTo: 'tested',
      design: 'non_inferiority',
      betterDirection: 'lower_is_better',
      lowerMargin: -3,
    });
    expect(row.verdict).toBe('non_inferior');
    expect(row.betterDirection).toBe('lower_is_better');
    expect(row.differenceDirection).toBe('from_minus_to');
    expect(row.intervalType).toBe('one_sided_lower');
    expect(Number(row.difference)).toBeLessThan(0);
    expect(Number(row.ciLow)).toBeGreaterThan(-3);
    expect(row.upperMargin ?? null).toBeNull();
  });

  test('NFR8/O5 — a policy entry that would lock a per-run-only margin is refused, and no policy version is appended', async () => {
    const path = `/api/v1/workspaces/${tenant.workspaceId}/analysis-policy`;
    const before = await api.get(path, tenant.headers);
    const res = await api.post(
      path,
      { entries: { [OP]: { lowerMargin: { value: -3, locked: true } } } },
      tenant.headers,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(/PER_RUN_ONLY_PARAMETER/);
    expect(JSON.stringify(res.body)).toMatch(/stats\.equivalence_tost\.lowerMargin/);
    const after = await api.get(path, tenant.headers);
    expect(after.body?.version ?? null).toBe(before.body?.version ?? null);
  });
});
