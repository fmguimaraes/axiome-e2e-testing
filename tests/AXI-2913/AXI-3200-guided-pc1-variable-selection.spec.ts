import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { ingestAndAnchor } from './harness/template-question';
import { requireThrowawayStack } from './harness/fixture-governance';
import { generateClinicalFixture } from './fixtures/clinical';

/**
 * AXI-3200 (epic AXI-2913 — A32, FR145, NFR6; decision D19 OPEN, lead recommendation; @SI-017
 * @SI-045). Manual-e2e §A32 of `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md`.
 *
 * Drives the governed submission route over the gateway (`POST /api/v1/governed-execution/submit`
 * with a hand-built plan, the AXI-1462 harness recipe): a cluster PC1 score step is accepted only
 * after a same-plan variable clustering, and a variable-selection step only when it selects from
 * the standardized model a same-plan Cox fit fitted. A refusal is a 422 naming the step and the
 * missing upstream, written before anything is persisted.
 *
 * ISOLATED STACK ONLY (FR130): the tenant, the fixture upload and A32-3's accepted run write rows.
 * Never run this against the shared demo database.
 */
const REFUSAL = 'MODEL_STRATEGY_OPERATION_NOT_OFFERED';
const MODEL = {
  timeColumn: 'time_to_relapse_days',
  eventColumn: 'relapsed',
  covariates: ['plasmablast_count', 'age'],
};
const PREDICTORS = ['igg4_serum_baseline', 'plasmablast_count', 'complement_c3', 'age'];

type Node = Record<string, unknown>;
const node = (id: string, nodeType: string, dependsOn: string[], extra: Node = {}): Node => ({
  id,
  stepLabel: id,
  nodeType,
  dependsOn,
  params: {},
  ...extra,
});
const opNode = (
  id: string,
  operationId: string,
  dependsOn: string[],
  roleBindings: Record<string, string | string[]> = {},
  nodeType = 'model_check',
): Node => node(id, nodeType, dependsOn, { operation: { operationId, operationParams: {}, roleBindings } });

const spec = node('spec', 'model_specification', [], {
  params: { candidates: PREDICTORS, selectionUsesOutcome: false, declaredAt: '2026-12-24T00:00:00Z' },
});
const vc = opNode('vc', 'stats.variable_clustering', ['spec'], { predictors: PREDICTORS }, 'predictor_reduction');
const cox = opNode('cox', 'stats.cox_proportional_hazards', ['spec'], MODEL, 'compare_groups');

const planOf = (...nodes: Node[]) => ({
  planId: `PL-AXI-3200-${Date.now()}`,
  revision: 1,
  question: 'Which predictors matter for time to relapse?',
  sendData: false,
  reasoning: {},
  datasetsUsed: [],
  datasetsAvailableNotUsed: [],
  declaredFamily: null,
  nodes,
});

let api: Api;
let t: Tenant;
let datasetId: string;

async function submit(plan: unknown): Promise<{ status: number; body: any }> {
  return api.post(
    '/api/v1/governed-execution/submit',
    { projectId: t.projectId, plan, datasetId, workspaceId: t.workspaceId },
    { 'X-Workspace-Id': t.workspaceId },
  );
}

function expectRefusedNaming(res: { status: number; body: any }, pattern: RegExp): void {
  expect(res.status).toBe(422);
  expect(JSON.stringify(res.body)).toContain(REFUSAL);
  expect(JSON.stringify(res.body)).toMatch(pattern);
}

test.describe.serial('AXI-3200 — cluster PC1 score and variable selection guided routes', () => {
  test.beforeAll(async () => {
    test.setTimeout(600_000); // hooks are governed by setTimeout, never describe.configure
    await requireThrowawayStack('AXI-3200'); // before the first write
    api = await adminApi();
    t = await ensureTenant(api);
    const clinical = generateClinicalFixture(3200);
    ({ datasetId } = await ingestAndAnchor(api, t, 'AXI-3200-clinical.csv', clinical.csv));
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('FR145 (A32-1) a cluster PC1 score with no variable clustering upstream is refused by name @SI-017 @SI-045', async () => {
    const res = await submit(
      planOf(spec, opNode('pc1', 'stats.cluster_pc1_score', ['spec'], { predictors: PREDICTORS }, 'predictor_reduction')),
    );
    expectRefusedNaming(res, /pc1.*stats\.cluster_pc1_score.*no stats\.variable_clustering node/);
  });

  test('FR145 (A32-2, D19) a variable selection with no Cox fit, or over another model than the fit, is refused by name @SI-017', async () => {
    expectRefusedNaming(
      await submit(planOf(spec, opNode('sel', 'stats.variable_selection', ['spec'], MODEL))),
      /sel.*stats\.variable_selection.*no stats\.cox_proportional_hazards fit of this plan/,
    );
    expectRefusedNaming(
      await submit(
        planOf(spec, cox, opNode('sel', 'stats.variable_selection', ['cox'], { ...MODEL, covariates: ['age'] })),
      ),
      /sel.*stats\.variable_selection.*fits the same standardized model/,
    );
  });

  test('FR145 (A32-3, D19) with the clustering and the standardized Cox fit upstream both steps are accepted @SI-017 @SI-045', async () => {
    const res = await submit(
      planOf(
        spec,
        vc,
        opNode('pc1', 'stats.cluster_pc1_score', ['vc'], { predictors: PREDICTORS }, 'predictor_reduction'),
        cox,
        opNode('sel', 'stats.variable_selection', ['cox'], MODEL),
      ),
    );
    expect(JSON.stringify(res.body)).not.toContain(REFUSAL);
    expect(res.status).toBeLessThan(300);
    expect(res.body?.runId).toBeTruthy();
  });
});
