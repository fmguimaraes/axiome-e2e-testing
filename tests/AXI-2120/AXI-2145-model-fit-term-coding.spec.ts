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
 *     node carries the per-row `stat_result_coding`/`stat_result_dichotomised` facts in its
 *     `attributes` view (AXI-2013's projection; see `valuesByRow` for the real shape).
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

/**
 * The provenance-graph listing attaches each node's `attributes` as the store's own
 * `NodeAttributeView` (`view-analyses.service.ts` `withNodeAttributes` → `readForGraph` →
 * `resolveNodeAttributes`): `{ effective, conflicts, history }`. A key the bridge writes ONCE PER
 * RESULT ROW (every key this story adds, review finding B1) is never `effective` — the resolver
 * reports it as a `rows` conflict whose `candidates` are that run's per-row records, each with its
 * own `rowKey`. A single-valued key is the `effective` record. This returns, for ONE key, the
 * value per result row (`rowKey` → value), read from either place.
 */
type AttributeRecord = { attributeKey: string; rowKey?: string; value: unknown; ruleRunId: string };
type AttributeView = {
  effective?: { key: string; record: AttributeRecord }[];
  conflicts?: { key: string; kind?: string; candidates: AttributeRecord[] }[];
};

function valuesByRow(view: AttributeView | undefined, key: string): Map<string, unknown> {
  const conflict = (view?.conflicts ?? []).find((c) => c.key === key);
  expect(conflict?.kind ?? 'rows', `"${key}" is a per-row fact, never a parents conflict`).toBe('rows');
  const records = conflict
    ? conflict.candidates
    : (view?.effective ?? []).filter((e) => e.key === key).map((e) => e.record);
  return new Map(records.map((r) => [r.rowKey ?? '', r.value]));
}

async function resultNodeAttributes(analysisId: string, nodeId: string): Promise<AttributeView> {
  const graph = await api.get(`/api/v1/view-analyses/${analysisId}/provenance-graph`, tenant.headers);
  expect(graph.status, JSON.stringify(graph.body)).toBe(200);
  const node = asList(graph.body?.nodes ?? []).find((n: any) => n.id === nodeId);
  expect(node, `result node ${nodeId} in the provenance graph`).toBeTruthy();
  expect(node.attributes, `result node ${nodeId} carries attributes`).toBeTruthy();
  return node.attributes as AttributeView;
}

/**
 * Runs the operation to a materialised result. A re-run of this spec reuses the same dataset and
 * snapshot, so the run DEDUPs: the result node (and the facts written on it) is then the
 * canonical run's — read that run, the same way AXI-2142's spec does.
 */
async function runToSuccess(submission: Record<string, unknown>): Promise<any> {
  const submit = await api.post('/api/v1/rule-runs', submission, tenant.headers);
  expect(submit.status, `submit -> ${submit.status}: ${JSON.stringify(submit.body)}`).toBeLessThan(300);
  const run = await pollTerminal(api, tenant, submit.body.ruleRunId);
  expect(['SUCCEEDED', 'DEDUPED'], `run ${run.id}: ${run.statusMessage ?? run.errorMessage ?? ''}`)
    .toContain(run.status);
  if (run.status !== 'DEDUPED') return run;
  const canonicalId = submit.body.dedupedFromRunId ?? run.dedupedFromRunId;
  expect(canonicalId, 'a deduped run names its canonical run').toBeTruthy();
  const canonical = await api.get(`/api/v1/rule-runs/${canonicalId}`, tenant.headers);
  expect(canonical.status).toBe(200);
  return canonical.body;
}

async function resultTerms(runId: string): Promise<string[]> {
  const table = await api.get(`/api/v1/rule-runs/${runId}/table`, tenant.headers);
  expect(table.status, JSON.stringify(table.body)).toBe(200);
  return asList(table.body?.rows ?? []).map((r: any) => r.term).filter((t: unknown) => typeof t === 'string');
}

test.describe('AXI-2145 — model-fit-local rule attributes and loadability @SI-016 @SI-017', () => {
  test('2145-1 B3/FR20/FR21/EC10 — the three new rule codes are seeded (created), not refused, despite their signals being proposed-only', async () => {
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

  test('2145-2 FR20/EC4 — a 2-arm ANCOVA fit codes its baseline row continuous, its group row categorized, and dichotomised stays false on both rows', async () => {
    const datasetId = await ingestFixture(api, tenant, ANCOVA_FIXTURE, FIXTURES);
    await assignProfileAndVerify(api, tenant, ['patient_id', 'timepoint']);
    const analysis: Analysis = await ensureAnalysis(api, tenant, 'AXI-2145 ANCOVA', datasetId);

    const run = await runToSuccess({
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

    // bio-compute names the baseline covariate's term `baseline` (BASELINE_TERM), whatever the
    // bound column is called, and the arm's non-reference level `group[<level>]`.
    const terms = await resultTerms(run.id);
    expect(terms.sort()).toEqual(['baseline', 'group[Treatment]']);

    const attrs = await resultNodeAttributes(analysis.analysisId, run.materializedNodeId);
    const coding = valuesByRow(attrs, 'stat_result_coding');
    expect(Object.fromEntries(coding)).toEqual({ baseline: 'continuous', 'group[Treatment]': 'categorized' });
    // EC4: always false in v1 (a declared scope cut, AXI-3165) — written on EVERY term row, so a
    // standard 2-arm trial's randomized arm is never flagged (the round-1 defect).
    const dichotomised = valuesByRow(attrs, 'stat_result_dichotomised');
    expect(Object.fromEntries(dichotomised)).toEqual({ baseline: false, 'group[Treatment]': false });
  });

  test('2145-3 FR20 — a binary logistic fit codes every required-numeric covariate continuous (no group role exists)', async () => {
    const datasetId = await ingestFixture(api, tenant, LOGISTIC_FIXTURE, FIXTURES);
    await assignProfileAndVerify(api, tenant, ['patient_id', 'timepoint']);
    const analysis: Analysis = await ensureAnalysis(api, tenant, 'AXI-2145 logistic', datasetId);

    const run = await runToSuccess({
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

    const terms = await resultTerms(run.id);
    expect(terms.length, 'the fit reported its terms').toBeGreaterThan(0);

    const attrs = await resultNodeAttributes(analysis.analysisId, run.materializedNodeId);
    const coding = valuesByRow(attrs, 'stat_result_coding');
    expect([...coding.keys()].sort(), 'one coding per reported term').toEqual([...terms].sort());
    for (const [term, value] of coding) expect(value, `term "${term}"`).toBe('continuous');
    const dichotomised = valuesByRow(attrs, 'stat_result_dichotomised');
    expect([...dichotomised.keys()].sort()).toEqual([...terms].sort());
    for (const [term, value] of dichotomised) expect(value, `term "${term}"`).toBe(false);
  });
});
