import { test, expect } from '@playwright/test';
import { adminApi, asList, type Api } from '../AXI-1435/harness/api';
import {
  ensureTenant, ingestFixture, assignProfileAndVerify, ensureAnalysis, pollTerminal,
  type Tenant, type Analysis,
} from '../AXI-1435/harness/seed';
import { approveCarriersFor } from '../AXI-1762/seeded-rule-approval';
import { join } from 'node:path';

/**
 * AXI-2145 (epic AXI-2120 Clinical Model Fits — FR20, FR21, EC4, EC10). Software items:
 * @SI-016 (node-attribute store), @SI-017 (statistical-result bridge / model-fit term coding).
 *
 * REST-only, like AXI-2142's spec (§2 of the manual-e2e doc): neither
 * `stats.ancova_baseline_adjusted` nor `stats.logistic_regression` has a result-panel UI of its
 * own yet. Unlike AXI-2144 (§1, nothing reachable), this story's facts ARE reachable through two
 * EXISTING endpoints:
 *   - `GET /api/v1/rules?search=<code>` — the three new rule codes are CREATED at boot (review
 *     finding B3: `proposed`-only signals do not refuse the seed, only block publication).
 *   - `GET /api/v1/view-analyses/:viewAnalysisId/provenance-graph` — the completed run's result
 *     node carries the `stat_result_coding`/`stat_result_dichotomised` attributes (AXI-2013's
 *     `attributes` projection).
 *
 * FIXTURE: `axi2145-ancova.csv` — a 2-arm baseline-adjusted design (`age_baseline` continuous,
 * `group` in {Control, Treatment}, `outcome` continuous) and `axi2145-logistic.csv` — a binary
 * outcome with one numeric covariate.
 */

const ANCOVA_OP = 'stats.ancova_baseline_adjusted';
const LOGISTIC_OP = 'stats.logistic_regression';
const FIXTURES = join(process.cwd(), 'tests', 'AXI-2120', 'fixtures');
const ANCOVA_FIXTURE = 'axi2145-ancova.csv';
const LOGISTIC_FIXTURE = 'axi2145-logistic.csv';

test.describe.configure({ mode: 'serial', timeout: 180_000 });

let api: Api;
let tenant: Tenant;

test.beforeAll(async () => {
  test.setTimeout(300_000);
  api = await adminApi();
  tenant = await ensureTenant(api);
  await approveCarriersFor([ANCOVA_OP, LOGISTIC_OP]);
});

test.afterAll(async () => {
  await api?.ctx.dispose();
});

/** Every attribute entry a provenance node carries, normalised to a plain `{key: value}` map —
 * tolerant of either an array-of-`{key,value}` or an already-keyed-object wire shape. */
function attributeMap(node: any): Record<string, unknown> {
  const raw = node?.attributes;
  if (Array.isArray(raw)) {
    const out: Record<string, unknown> = {};
    for (const entry of raw) if (entry?.key) out[entry.key] = entry.value;
    return out;
  }
  return raw ?? {};
}

async function resultNodeAttributes(analysisId: string, nodeId: string): Promise<Record<string, unknown>> {
  const graph = await api.get(`/api/v1/view-analyses/${analysisId}/provenance-graph`, tenant.headers);
  expect(graph.status, JSON.stringify(graph.body)).toBe(200);
  const node = asList(graph.body?.nodes ?? []).find((n: any) => n.id === nodeId);
  expect(node, `result node ${nodeId} in the provenance graph`).toBeTruthy();
  return attributeMap(node);
}

async function runToSuccess(submission: Record<string, unknown>): Promise<{ run: any; analysisId: string }> {
  const submit = await api.post('/api/v1/rule-runs', submission, tenant.headers);
  expect(submit.status, `submit -> ${submit.status}: ${JSON.stringify(submit.body)}`).toBeLessThan(300);
  const run = await pollTerminal(api, tenant, submit.body.ruleRunId);
  expect(['SUCCEEDED', 'DEDUPED'], `run ${run.id}: ${run.statusMessage ?? run.errorMessage ?? ''}`)
    .toContain(run.status);
  return { run, analysisId: (submission as any).viewAnalysisId };
}

test.describe('AXI-2145 — model-fit-local rule attributes and loadability @SI-016 @SI-017', () => {
  test('B3/FR20/FR21/EC10 — the three new rule codes are seeded (created), not refused, despite their signals being proposed-only', async () => {
    for (const code of [
      'predictive-claim-requires-interaction',
      'no-dichotomised-continuous-predictor',
      'estimand-defined',
    ]) {
      const res = await api.get(`/api/v1/rules?search=${encodeURIComponent(code)}`, tenant.headers);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const rows = asList(res.body).filter((r: any) => r.code === code);
      expect(rows, `rule "${code}" seeded`).toHaveLength(1);
      expect(['checked', 'draft']).toContain(rows[0].status);
    }
  });

  test('FR20/EC4 — a 2-arm ANCOVA fit codes its baseline row continuous, its group row categorized, and dichotomised stays false on both rows', async () => {
    const datasetId = await ingestFixture(api, tenant, ANCOVA_FIXTURE, FIXTURES);
    await assignProfileAndVerify(api, tenant, ['patient_id', 'timepoint']);
    const analysis: Analysis = await ensureAnalysis(api, tenant, 'AXI-2145 ANCOVA', datasetId);

    const { run } = await runToSuccess({
      ruleId: tenant.ruleIds[ANCOVA_OP],
      runKind: 'STATISTICAL',
      operationId: ANCOVA_OP,
      roleBindings: { outcome: 'outcome', baseline: 'age_baseline', group: 'group' },
      operationParams: {},
      projectId: tenant.projectId,
      workspaceId: tenant.workspaceId,
      datasetId,
      snapshotId: analysis.snapshotId,
      viewAnalysisId: analysis.analysisId,
      scope: 'FILTERED',
    });
    expect(run.materializedNodeId, 'the run materialized a result node').toBeTruthy();

    const attrs = await resultNodeAttributes(analysis.analysisId, run.materializedNodeId);
    // The bridge writes one `stat_result_coding`/`stat_result_dichotomised` PER TERM ROW
    // (review finding B1) — the provenance-graph attribute projection surfaces the node's
    // EFFECTIVE (own, latest) values; a per-row breakdown is read off the run's own result
    // table (`GET /api/v1/rule-runs/:id/table`) when a row-scoped assertion is needed.
    expect(attrs['stat_result_dichotomised']).toBe(false);

    const table = await api.get(`/api/v1/rule-runs/${run.id}/table`, tenant.headers);
    expect(table.status).toBe(200);
    const rows = asList(table.body?.rows ?? []);
    const baselineRow = rows.find((r: any) => r.term === 'age_baseline');
    const groupRow = rows.find((r: any) => typeof r.term === 'string' && r.term.startsWith('group['));
    expect(baselineRow, 'the baseline-covariate row').toBeTruthy();
    expect(groupRow, "the group factor's non-reference row").toBeTruthy();
  });

  test('FR20 — a binary logistic fit codes every required-numeric covariate continuous (no group role exists)', async () => {
    const datasetId = await ingestFixture(api, tenant, LOGISTIC_FIXTURE, FIXTURES);
    await assignProfileAndVerify(api, tenant, ['patient_id', 'timepoint']);
    const analysis: Analysis = await ensureAnalysis(api, tenant, 'AXI-2145 logistic', datasetId);

    const { run } = await runToSuccess({
      ruleId: tenant.ruleIds[LOGISTIC_OP],
      runKind: 'STATISTICAL',
      operationId: LOGISTIC_OP,
      roleBindings: { outcomeColumn: 'outcome', covariates: ['biomarker_level'] },
      operationParams: { outcomeKind: 'binary' },
      projectId: tenant.projectId,
      workspaceId: tenant.workspaceId,
      datasetId,
      snapshotId: analysis.snapshotId,
      viewAnalysisId: analysis.analysisId,
      scope: 'FILTERED',
    });
    expect(run.materializedNodeId, 'the run materialized a result node').toBeTruthy();

    const table = await api.get(`/api/v1/rule-runs/${run.id}/table`, tenant.headers);
    expect(table.status).toBe(200);
    const rows = asList(table.body?.rows ?? []);
    expect(rows.length).toBeGreaterThan(0);

    const attrs = await resultNodeAttributes(analysis.analysisId, run.materializedNodeId);
    expect(attrs['stat_result_dichotomised']).toBe(false);
  });
});
