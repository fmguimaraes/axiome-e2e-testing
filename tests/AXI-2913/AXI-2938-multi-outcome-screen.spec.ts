import { test, expect } from '@playwright/test';
import { adminApi, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { requireThrowawayStack } from './harness/fixture-governance';
import {
  OPENING_TEMPLATES_PATH,
  compileTemplate,
  drainGoverned,
  ingestCsvFixture,
  submitGoverned,
} from '../AXI-2308/harness/opening-templates';

/**
 * AXI-2938 (epic AXI-2913 — A17, FR90, FR91, NFR6): B7 "Screen many outcomes" — ONE
 * `stats.screen_shortlist` node across every declared outcome between two declared
 * groups, one Benjamini-Hochberg family across the whole set (FR90). T1/T2 keep their
 * own within-measure adjustment unchanged (FR91). `stats.screen_shortlist` is a
 * PRE-EXISTING kernel operation (Discovery epic AXI-1507); this story adds a new
 * guided-analysis route to it, no kernel/operation change. Wizard-only, template-only
 * `ShapeSpec` (never a SHAPE_REGISTRY entry), so this drives the compile endpoint
 * directly with `{ templateId: 'B7', parameters }`, exactly as AXI-2935 does for B6 —
 * no LLM call, no free-form planner path.
 *
 * Shipped as `B7`, not `T7`: this story's first draft was built against the
 * pre-AXI-2935 id scheme (`T7`) and rebased onto `AXI-2935-built-in-template-ids`
 * before merge — built-ins live in their own reserved `B<n>` space, never the
 * saved-workflow `T<n>` space (see the design note §9).
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A17.
 *
 * Fixture: reuses `tests/AXI-2308/fixtures/opening-templates-paul-header.csv` (the same
 * 24-row synthetic Paul-style header already anchored by AXI-2339). `sexe` (F/M) is the
 * grouping column; the four `microbiote_igg4_*` columns are the screened outcomes.
 *
 * STATUS: AUTHORED, NOT RUN this story (standing instruction: do not run e2e live).
 * Follows the exact harness/fixture/tenant pattern AXI-2935 already authors against an
 * isolated per-branch stack; the same `API_BASE_URL=<...> npx playwright test
 * tests/AXI-2913/AXI-2938-*` invocation applies once run.
 */

const GROUPING = 'sexe';
const FIXTURE = 'opening-templates-paul-header.csv';
const OUTCOMES = [
  'microbiote_igg4_cer_228',
  'microbiote_igg4_mag4_27',
  'microbiote_igg4_mag4_22',
  'microbiote_igg4_mag4_13',
];
const OPERATIONS = ['stats.screen_shortlist'];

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

test.describe.serial('AXI-2938 B7 multi-outcome screen — one BH family across every declared outcome @SI-045 @SI-046 @SI-067', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    api = await adminApi();
    await requireThrowawayStack('AXI-2938'); // before the first write
    t = await ensureTenant(api);
    datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('AXI-2938.1 FR90 — B7 is offered with a grouping and a multi-outcome clarification slot', async () => {
    const res = await api.get(OPENING_TEMPLATES_PATH, t.headers);
    expect(res.status).toBe(200);
    const rows = res.body as any[];
    const b7 = rows.find((r) => r.templateId === 'B7');
    expect(b7, JSON.stringify(rows.map((r) => r.templateId))).toBeTruthy();
    expect(b7.operations).toEqual(['stats.screen_shortlist']);
    expect(b7.clarificationSlots).toEqual(expect.arrayContaining(['groupingColumn', 'groups', 'outcomes']));
    expect(b7.defaultChart).toBeTruthy();
    expect(b7.answerSentenceTemplateId).toMatch(/^opening\.b7\./);
  });

  test('AXI-2938.2 AC, FR90 — several outcomes compile to ONE screen node, family = all selected outcomes, and it runs green', async () => {
    test.setTimeout(240_000);
    const result = await compiledOk('B7', {
      datasetId,
      groupingColumn: GROUPING,
      groups: ['F', 'M'],
      outcomes: OUTCOMES,
    });
    const nodes = operationNodes(result.plan);
    expect(nodes.map((n) => n.operation.operationId)).toEqual(['stats.screen_shortlist']);
    const [screen] = nodes;
    expect(screen.operation.roleBindings).toMatchObject({ groupColumn: GROUPING, valueColumns: OUTCOMES });
    expect(screen.operation.operationParams).toMatchObject({ comparisons: [{ from: 'F', to: 'M' }], rankBy: 'qValue' });
    // AC: "given several selected outcomes, the adjustment family is all selected outcomes."
    expect(result.familySize).toBe(OUTCOMES.length);
    await runsGreen(result.plan);
  });

  test('AXI-2938.3 FR91 — T1 (single outcome) still compiles with no correction family, unchanged by this story', async () => {
    const result = await compiledOk('T1', {
      datasetId,
      outcome: OUTCOMES[0],
      groupingColumn: GROUPING,
      groups: ['F', 'M'],
    });
    const nodes = operationNodes(result.plan);
    expect(nodes.map((n) => n.operation.operationId)).toEqual(['stats.mann_whitney_u']);
    expect(result.familySize).toBe(1);
  });

  test('AXI-2938.4 EC — fewer than two outcomes refuses by name, no plan', async () => {
    const res = await compileTemplate(api, t, dataset, 'B7', {
      datasetId,
      groupingColumn: GROUPING,
      groups: ['F', 'M'],
      outcomes: [OUTCOMES[0]],
    });
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(res.body).toMatchObject({ ok: false, code: 'GUARD_UNMET' });
    expect(res.body).not.toHaveProperty('plan');
  });
});
