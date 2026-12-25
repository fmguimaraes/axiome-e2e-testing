import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { requireThrowawayStack } from './harness/fixture-governance';
import { ingestAndAnchor } from './harness/template-question';
import { generateTrialFixture } from './fixtures/route-fixtures';
import {
  OPENING_TEMPLATES_PATH,
  compileTemplate,
  drainGoverned,
  submitGoverned,
} from '../AXI-2308/harness/opening-templates';

/**
 * AXI-2935 (epic AXI-2913 — A14, FR81, FR82, AC17, AC18): B6 "Survival" — Kaplan-Meier
 * always, a chained log-rank always (every observed grouping level), and a Cox
 * proportional-hazards sensitivity re-estimate ONLY when one or more covariates are
 * declared. Wizard-only, template-only `ShapeSpec` (never a SHAPE_REGISTRY entry), so
 * this drives the compile endpoint directly with `{ templateId: 'B6', parameters }`,
 * exactly as AXI-2339 does for T1-T4 — no LLM call, no free-form planner path.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A14.
 *
 * Fixture (AXI-3194, first isolated run 2026-12-24): the B6 route-fixture trial table
 * (`fixtures/route-fixtures.ts` generateTrialFixture) — `time_to_flare_days` (numeric) is the
 * time column, `flare_event` (0/1, flares fixed by construction: 6/30 active, 12/30 placebo) the
 * event column and `arm` (2 levels) the grouping. The original fixture bound a continuous
 * `igg4_g_l` as the event column, which the log-rank `sufficient_events` precondition rightly
 * refused ("the referent yields 0 event(s)") — a test defect, not a product one. `age` is the
 * covariate (AC18) and, having no discrete levels, the refused grouping of the EC scenario.
 *
 * Run: `stacks/axi2913-acceptance/run.sh all` (the isolated acceptance stack, AXI-3194).
 */

const TIME = 'time_to_flare_days';
const EVENT = 'flare_event';
const GROUP = 'arm';
const trial = generateTrialFixture(293501);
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
  await serveCarriers(OPERATIONS); // D15: skips the run, never the compile checks above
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

test.describe.serial('AXI-2935 B6 survival route — KM + log-rank, conditional Cox @SI-045 @SI-046 @SI-067 @SI-068 @SI-069 @SI-070', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    api = await adminApi();
    await requireThrowawayStack('AXI-2935'); // before the first write
    t = await ensureTenant(api);
    ({ datasetId, dataset } = await ingestAndAnchor(api, t, 'AXI-2935-b6-trial.csv', trial.csv));
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('AXI-2935.1 AC17 — B6 is offered with a time, event and grouping clarification slot', async () => {
    const res = await api.get(OPENING_TEMPLATES_PATH, t.headers);
    expect(res.status).toBe(200);
    const rows = res.body as any[];
    const b6 = rows.find((r) => r.templateId === 'B6');
    expect(b6, JSON.stringify(rows.map((r) => r.templateId))).toBeTruthy();
    // AXI-2935 review: the catalog descriptor's `operations` lists every op the template CAN
    // bind (primary first); Cox is listed here too even though it only binds when covariates are
    // declared (a compiled plan binds a PREFIX of this list). `offeredDescriptors` passes it
    // through verbatim, so the list endpoint returns all three.
    expect(b6.operations).toEqual(['stats.kaplan_meier', 'stats.log_rank', 'stats.cox_proportional_hazards']);
    expect(b6.clarificationSlots).toEqual(expect.arrayContaining(['timeColumn', 'eventColumn']));
    expect(b6.defaultChart).toBeTruthy();
    expect(b6.answerSentenceTemplateId).toMatch(/^opening\.b6\./);
  });

  test('AXI-2935.2 AC17, FR81 — no covariates: Kaplan-Meier + a chained log-rank, no Cox, and both run green', async () => {
    test.setTimeout(240_000);
    const result = await compiledOk('B6', { datasetId, timeColumn: TIME, eventColumn: EVENT, groupingColumn: GROUP });
    const nodes = operationNodes(result.plan);
    expect(nodes.map((n) => n.operation.operationId)).toEqual(['stats.kaplan_meier', 'stats.log_rank']);
    const [km, logRank] = nodes;
    expect(km.operation.roleBindings).toMatchObject({ timeColumn: TIME, eventColumn: EVENT, groupColumn: GROUP });
    expect(logRank.dependsOn).toEqual([km.id]);
    expect(logRank.params).toMatchObject({ in_correction_family: false, posthocOf: km.id });
    expect(result.familySize).toBe(1);
    await runsGreen(result.plan);
  });

  test('AXI-2935.3 AC18, FR82 — one or more covariates: adds a Cox sensitivity re-estimate, and it runs green too', async () => {
    test.setTimeout(240_000);
    const result = await compiledOk('B6', {
      datasetId,
      timeColumn: TIME,
      eventColumn: EVENT,
      groupingColumn: GROUP,
      covariates: ['age'],
    });
    const nodes = operationNodes(result.plan);
    expect(nodes.map((n) => n.operation.operationId)).toEqual(['stats.kaplan_meier', 'stats.log_rank', 'stats.cox_proportional_hazards']);
    const cox = nodes[2];
    expect(cox.operation.roleBindings).toMatchObject({ timeColumn: TIME, eventColumn: EVENT, covariates: ['age'] });
    expect(cox.params).toMatchObject({ in_correction_family: false, sensitivityOf: nodes[0].id });
    await runsGreen(result.plan);
  });

  test('AXI-2935.4 EC — a grouping column with fewer than 2 observed levels refuses by name, no plan', async () => {
    const res = await compileTemplate(api, t, dataset, 'B6', {
      datasetId,
      timeColumn: TIME,
      eventColumn: EVENT,
      groupingColumn: 'age', // a continuous column has no discrete observed levels
    });
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(res.body).toMatchObject({ ok: false, code: 'GUARD_UNMET' });
    expect(res.body).not.toHaveProperty('plan');
  });
});
