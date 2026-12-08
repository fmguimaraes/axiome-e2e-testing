import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { approveCarriersFor } from '../AXI-1762/seeded-rule-approval';
import {
  OPENING_TEMPLATES_PATH,
  compileTemplate,
  drainGoverned,
  ingestCsvFixture,
  submitGoverned,
} from '../AXI-2308/harness/opening-templates';

/**
 * AXI-2935 (epic AXI-2913 — A14, FR81, FR82, AC17, AC18): T6 "Survival" — Kaplan-Meier
 * always, a chained log-rank always (every observed grouping level), and a Cox
 * proportional-hazards sensitivity re-estimate ONLY when one or more covariates are
 * declared. Wizard-only, template-only `ShapeSpec` (never a SHAPE_REGISTRY entry), so
 * this drives the compile endpoint directly with `{ templateId: 'T6', parameters }`,
 * exactly as AXI-2339 does for T1-T4 — no LLM call, no free-form planner path.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A14.
 *
 * Fixture: reuses `tests/AXI-2308/fixtures/opening-templates-paul-header.csv` (the
 * same 24-row synthetic Paul-style header already anchored by AXI-2339). `age`
 * (numeric) stands in as the time column and `igg4_g_l` (numeric) as the event
 * column — this fixture predates FR81 and has no literal boolean "event" column;
 * the compiler and this story's unit suite (`UT-GUIDED-29150/29151`,
 * `opening-template.compiler.spec.ts`) do not type-check column semantics at plan
 * compile time, only at guard/binding level, so this is a faithful compile-shape
 * check. `cluster_selon_acr_eular_2019` (4 observed levels: C1-C4) is the grouping
 * column, satisfying T6's `grouping_two_plus_levels` guard (floor 2).
 *
 * STATUS: AUTHORED, NOT RUN this story (standing instruction: do not run e2e live).
 * Follows the exact harness/fixture/tenant pattern AXI-2339 already runs green
 * against an isolated per-branch stack; the same `API_BASE_URL=<...> npx playwright
 * test tests/AXI-2913/AXI-2935-*` invocation applies once run.
 */

const CLUSTER = 'cluster_selon_acr_eular_2019';
const FIXTURE = 'opening-templates-paul-header.csv';
const OPERATIONS = ['stats.kaplan_meier', 'stats.log_rank', 'stats.cox_proportional_hazards'];

let api: Api;
let t: Tenant;
let datasetId: string;
let dataset: AnchoredDataset;

const operationNodes = (plan: any) => (plan.nodes as any[]).filter((n) => n.operation);

async function compiledOk(templateId: string, parameters: Record<string, unknown>) {
  const res = await compileTemplate(api, t, dataset, templateId, parameters);
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  expect(res.body.ok, JSON.stringify(res.body)).toBe(true);
  return res.body;
}

async function runsGreen(plan: any) {
  const runId = await submitGoverned(api, t, plan, datasetId);
  const status = await drainGoverned(api, t, runId);
  const byPlanNode = new Map(status.nodes.map((n: any) => [n.nodeId.slice(n.nodeId.indexOf('__') + 2), n]));
  for (const node of operationNodes(plan)) {
    const ran = byPlanNode.get(node.id);
    expect(ran?.status, `${node.id}: ${JSON.stringify(ran)}`).toMatch(/^(SUCCEEDED|REUSED)$/);
  }
  for (const node of status.nodes) {
    expect(node.status, JSON.stringify(node)).toMatch(/^(SUCCEEDED|REUSED|AWAITING_APPROVAL)$/);
  }
  return status;
}

test.describe.serial('AXI-2935 T6 survival route — KM + log-rank, conditional Cox @SI-045 @SI-046 @SI-067 @SI-068 @SI-069 @SI-070', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    api = await adminApi();
    t = await ensureTenant(api);
    datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
    await approveCarriersFor(OPERATIONS);
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('AXI-2935.1 AC17 — T6 is offered with a time, event and grouping clarification slot', async () => {
    const res = await api.get(OPENING_TEMPLATES_PATH, t.headers);
    expect(res.status).toBe(200);
    const rows = res.body as any[];
    const t6 = rows.find((r) => r.templateId === 'T6');
    expect(t6, JSON.stringify(rows.map((r) => r.templateId))).toBeTruthy();
    // AXI-2935 review: the catalog descriptor's `operations` lists every op the template CAN
    // bind (primary first); Cox is listed here too even though it only binds when covariates are
    // declared (a compiled plan binds a PREFIX of this list). `offeredDescriptors` passes it
    // through verbatim, so the list endpoint returns all three.
    expect(t6.operations).toEqual(['stats.kaplan_meier', 'stats.log_rank', 'stats.cox_proportional_hazards']);
    expect(t6.clarificationSlots).toEqual(expect.arrayContaining(['timeColumn', 'eventColumn']));
    expect(t6.defaultChart).toBeTruthy();
    expect(t6.answerSentenceTemplateId).toMatch(/^opening\.t6\./);
  });

  test('AXI-2935.2 AC17, FR81 — no covariates: Kaplan-Meier + a chained log-rank, no Cox, and both run green', async () => {
    test.setTimeout(240_000);
    const result = await compiledOk('T6', { datasetId, timeColumn: 'age', eventColumn: 'igg4_g_l', groupingColumn: CLUSTER });
    const nodes = operationNodes(result.plan);
    expect(nodes.map((n) => n.operation.operationId)).toEqual(['stats.kaplan_meier', 'stats.log_rank']);
    const [km, logRank] = nodes;
    expect(km.operation.roleBindings).toMatchObject({ timeColumn: 'age', eventColumn: 'igg4_g_l', groupColumn: CLUSTER });
    expect(logRank.dependsOn).toEqual([km.id]);
    expect(logRank.params).toMatchObject({ in_correction_family: false, posthocOf: km.id });
    expect(result.familySize).toBe(1);
    await runsGreen(result.plan);
  });

  test('AXI-2935.3 AC18, FR82 — one or more covariates: adds a Cox sensitivity re-estimate, and it runs green too', async () => {
    test.setTimeout(240_000);
    const result = await compiledOk('T6', {
      datasetId,
      timeColumn: 'age',
      eventColumn: 'igg4_g_l',
      groupingColumn: CLUSTER,
      covariates: ['sexe'],
    });
    const nodes = operationNodes(result.plan);
    expect(nodes.map((n) => n.operation.operationId)).toEqual(['stats.kaplan_meier', 'stats.log_rank', 'stats.cox_proportional_hazards']);
    const cox = nodes[2];
    expect(cox.operation.roleBindings).toMatchObject({ timeColumn: 'age', eventColumn: 'igg4_g_l', covariates: ['sexe'] });
    expect(cox.params).toMatchObject({ in_correction_family: false, sensitivityOf: nodes[0].id });
    await runsGreen(result.plan);
  });

  test('AXI-2935.4 EC — a grouping column with fewer than 2 observed levels refuses by name, no plan', async () => {
    const res = await compileTemplate(api, t, dataset, 'T6', {
      datasetId,
      timeColumn: 'age',
      eventColumn: 'igg4_g_l',
      groupingColumn: 'igg4_g_l', // a continuous column has no discrete observed levels
    });
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(res.body).toMatchObject({ ok: false, code: 'GUARD_UNMET' });
    expect(res.body).not.toHaveProperty('plan');
  });
});
