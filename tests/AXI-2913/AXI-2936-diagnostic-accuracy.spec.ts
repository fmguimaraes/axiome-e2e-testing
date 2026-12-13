import { test, expect } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { adminApi, asList, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { approveCarriersFor } from '../AXI-1762/seeded-rule-approval';
import {
  ReviewWorld,
  inReviewRule,
  deleteFixtureRules,
  send as fixtureSend,
  type RuleResponse,
} from '../AXI-1762/AXI-1765-rule-review-fixtures';
import {
  OPENING_TEMPLATES_PATH,
  compileTemplate,
  drainGoverned,
  ingestCsvFixture,
  submitGoverned,
} from '../AXI-2308/harness/opening-templates';

/**
 * AXI-2936 (epic AXI-2913 — A15, FR83, FR84, FR85, EC28, AC17, AC18): B8 "Diagnostic
 * accuracy" — a chosen `stats.cutoff_*` proposal over a declared marker against the
 * reference-standard group's positive level (FR83), with a companion
 * `stats.roc_compare_paired` (DeLong) node when a second marker is declared on the
 * same subjects (FR85). Wizard-only, template-only `ShapeSpec` (never a
 * `SHAPE_REGISTRY` entry) — drives the compile endpoint directly with
 * `{ templateId: 'B8', parameters }`, the same B6/B7 pattern (AXI-2935/AXI-2938), no
 * LLM call, no free-form planner path.
 *
 * FR84 ("report performance at a chosen cutoff through `stats.cutoff_tally`") is
 * deliberately NOT compiled by this template — a captured judgement is not a node
 * (see the design note §3). It is reached through the EXISTING, unchanged
 * capture-and-tally surface (`CutoffChoiceService.capture` + `stats.cutoff_tally`,
 * AXI-1511/AXI-1703), which this story's own `diagnostic-accuracy.cutoff-capture
 * .integration.spec.ts` (organization-service UT) already traces end to end from a
 * B8 run — there is no wizard-driven UI path for that capture yet, so it is out of
 * scope for THIS spec, which exercises the opening-template compile/run surface only.
 *
 * EC28 (the "literature choice" — several published Feature rules for one marker
 * are all offered, none pre-picked) now HAS a running endpoint and UI (bounce 2):
 * `GET /workspaces/:workspaceId/cutoff-choices/literature-rules` (organization-service
 * `LiteratureCutoffListingService`) lists every published Feature rule with a cutoff
 * for a B8 run's marker, and the front end's existing cutoff-capture panel
 * (`CutoffStep.tsx`, "From a published rule") renders it. Tests `.6` and `.7` below
 * drive that endpoint directly (API-harness level, same as every other test in this
 * file — no browser `page` object anywhere in this spec).
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A15.
 * Covers A15-1, A15-2, A15-3, A15-4, A15-5, A15-6 (all `automation: playwright`).
 *
 * Fixture: reuses `tests/AXI-2308/fixtures/opening-templates-paul-header.csv` (the
 * same 24-row synthetic Paul-style header already anchored by AXI-2339). `sexe`
 * (F/M) is the grouping column; `igg4_g_l` is the marker, `ccl19_pg_ml` the second
 * marker for the paired-AUC scenario.
 *
 * STATUS: AUTHORED, NOT RUN this story (standing instruction: do not run e2e live
 * against the demo stack). Follows the exact harness/fixture/tenant pattern
 * AXI-2935/AXI-2938 already author against an isolated per-branch stack; the same
 * `API_BASE_URL=<...> npx playwright test tests/AXI-2913/AXI-2936-*` invocation
 * applies once run.
 */

const GROUPING = 'sexe';
const FIXTURE = 'opening-templates-paul-header.csv';
const MARKER = 'igg4_g_l';
const SECOND_MARKER = 'ccl19_pg_ml';
const OPERATIONS = [
  'stats.cutoff_roc_youden',
  'stats.cutoff_maxstat',
  'stats.cutoff_distribution',
  'stats.cutoff_reference',
  'stats.roc_compare_paired',
];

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

test.describe.serial('AXI-2936 B8 diagnostic accuracy — cutoff proposal + paired AUC @SI-045 @SI-046 @SI-067', () => {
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

  test('AXI-2936.1 (A15-1, FR83) — B8 is offered with marker/grouping/positive-group/method clarification slots', async () => {
    const res = await api.get(OPENING_TEMPLATES_PATH, t.headers);
    expect(res.status).toBe(200);
    const rows = res.body as any[];
    const b8 = rows.find((r) => r.templateId === 'B8');
    expect(b8, JSON.stringify(rows.map((r) => r.templateId))).toBeTruthy();
    expect(b8.operations).toEqual(expect.arrayContaining(OPERATIONS));
    expect(b8.clarificationSlots).toEqual(
      expect.arrayContaining(['marker', 'groupingColumn', 'positiveGroup', 'cutoffMethod']),
    );
    expect(b8.defaultChart).toBeTruthy();
    expect(b8.answerSentenceTemplateId).toMatch(/^opening\.b8\./);
  });

  test('AXI-2936.2 (A15-2, FR83) — each cut-off method compiles its matching stats.cutoff_* operation and runs green', async () => {
    test.setTimeout(240_000);
    for (const [cutoffMethod, operationId] of [
      ['roc_youden', 'stats.cutoff_roc_youden'],
      ['maxstat', 'stats.cutoff_maxstat'],
      ['distribution', 'stats.cutoff_distribution'],
    ] as const) {
      const result = await compiledOk('B8', {
        datasetId,
        marker: MARKER,
        groupingColumn: GROUPING,
        positiveGroup: ['F'],
        cutoffMethod,
      });
      const [node] = operationNodes(result.plan);
      expect(node.operation.operationId).toBe(operationId);
      await runsGreen(result.plan);
    }
    // `reference` additionally needs `referenceGroup` (distinct from `positiveGroup`).
    const reference = await compiledOk('B8', {
      datasetId,
      marker: MARKER,
      groupingColumn: GROUPING,
      positiveGroup: ['F'],
      cutoffMethod: 'reference',
      referenceGroup: ['M'],
    });
    const [referenceNode] = operationNodes(reference.plan);
    expect(referenceNode.operation).toMatchObject({
      operationId: 'stats.cutoff_reference',
      operationParams: { positiveGroup: 'F', referenceGroup: 'M' },
    });
    await runsGreen(reference.plan);
  });

  test('AXI-2936.3 (A15-3, FR85) — a declared second marker adds a paired AUC comparison on the same subjects, and runs green', async () => {
    test.setTimeout(240_000);
    const result = await compiledOk('B8', {
      datasetId,
      marker: MARKER,
      groupingColumn: GROUPING,
      positiveGroup: ['F'],
      secondMarker: SECOND_MARKER,
      markerDirection: 'higher_is_positive',
      secondMarkerDirection: 'higher_is_positive',
    });
    const nodes = operationNodes(result.plan);
    expect(nodes.map((n) => n.operation.operationId)).toEqual([
      'stats.cutoff_roc_youden',
      'stats.roc_compare_paired',
    ]);
    const [, rocCompare] = nodes;
    expect(rocCompare.operation.roleBindings).toMatchObject({
      groupColumn: GROUPING,
      markerA: MARKER,
      markerB: SECOND_MARKER,
    });
    await runsGreen(result.plan);
  });

  test('AXI-2936.4 (A15-5) — "reference" method with no referenceGroup refuses by name, no plan', async () => {
    const res = await compileTemplate(api, t, dataset, 'B8', {
      datasetId,
      marker: MARKER,
      groupingColumn: GROUPING,
      positiveGroup: ['F'],
      cutoffMethod: 'reference',
    });
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(res.body.ok).toBe(false);
    expect(res.body).not.toHaveProperty('plan');
  });

  test('AXI-2936.5 (A15-5) — a grouping column with fewer than two observed levels refuses by name, no plan', async () => {
    const res = await compileTemplate(api, t, dataset, 'B8', {
      datasetId,
      marker: MARKER,
      groupingColumn: MARKER, // a continuous column has no discrete levels at all
      positiveGroup: ['F'],
    });
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(res.body.ok).toBe(false);
    expect(res.body).not.toHaveProperty('plan');
  });
});

/**
 * A15-4 / A15-6 (FR84's literature half, EC28, AC2) — bounce 2. Self-contained
 * (its own org/workspace/project/dataset), like AXI-2010's binding spec, because
 * it needs a rule-review `world` to publish Feature rules and bind them to the
 * project before the listing/capture endpoints have anything to offer.
 */
const LITERATURE_MARKER = 'igg4_g_l';
const LITERATURE_UNIT = 'mg/dL';

test.describe.serial('AXI-2936 B8 literature cutoff listing + capture (A15-4, A15-6, EC28, AC2) @SI-045 @SI-046 @SI-067', () => {
  let world: ReviewWorld;
  let api: Api;
  let t: Tenant;
  let datasetId: string;
  let dataset: AnchoredDataset;
  let ruleRunId: string;
  let ruleMgDl135: RuleResponse;
  let ruleMgDl140: RuleResponse;
  let ruleGPerL: RuleResponse;

  const literatureRulesPath = (runId: string) =>
    `/api/v1/workspaces/${t.workspaceId}/cutoff-choices/literature-rules?ruleRunId=${runId}&marker=${LITERATURE_MARKER}`;

  async function publishedCutoffRule(label: string, value: number, unit: string): Promise<RuleResponse> {
    const submitted = await inReviewRule(world.admin, { scope: 'system' }, {
      code: `AXI-2936-${label}-${Date.now()}`.toUpperCase().slice(0, 60),
      title: `AXI-2936 literature cutoff fixture ${label}`,
      tags: [],
      featureDeclaration: {
        outputScope: 'row',
        outputName: 'igg4_level',
        bindingTarget: { entity: 'IgG4', measure: 'concentration', unit, context: { assay: 'nephelometry' } },
        output: {
          shape: 'categorical',
          groups: [
            { level: 'elevated', min: value, minInclusive: true },
            { level: 'normal', max: value, maxInclusive: false },
          ],
        },
      },
    });
    const before = (await fixtureSend(world.admin, 'get', `/api/v1/rules/${submitted.id}`)) as RuleResponse;
    const res = await world.admin.post(apiUrl(`/api/v1/rules/${submitted.id}/approve`), {
      data: { note: 'AXI-2936 e2e fixture', expectedContentHash: before.review?.contentHash },
    });
    expect(res.status(), await res.text()).toBe(201);
    return (await fixtureSend(world.admin, 'get', `/api/v1/rules/${submitted.id}`)) as RuleResponse;
  }

  async function bindToProject(rule: RuleResponse): Promise<void> {
    const res = await api.post(
      `/api/v1/workspaces/${t.workspaceId}/projects/${t.projectId}/feature-rule-bindings`,
      { ruleId: rule.id, variable: LITERATURE_MARKER, rationale: `AXI-2936 e2e: ${rule.code} binds ${LITERATURE_MARKER}` },
      t.headers,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  }

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    world = await ReviewWorld.create();
    await world.grant(world.adminUserId, await world.role('AXI-2936 publisher', ['rule:read', 'rule:publish']));
    api = await adminApi();
    t = await ensureTenant(api);
    datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
    await approveCarriersFor(['stats.cutoff_roc_youden']);

    ruleMgDl135 = await publishedCutoffRule('mg-dl-135', 135, LITERATURE_UNIT);
    ruleMgDl140 = await publishedCutoffRule('mg-dl-140', 140, LITERATURE_UNIT);
    ruleGPerL = await publishedCutoffRule('g-per-l', 1.4, 'g/L');
    await bindToProject(ruleMgDl135);
    await bindToProject(ruleMgDl140);
    await bindToProject(ruleGPerL);

    // A B8 run on the marker gives the listing endpoint a real ruleRunId to resolve
    // the project/dataset from server-side (never taken from the client).
    const compiled = await compileTemplate(api, t, dataset, 'B8', {
      datasetId, marker: LITERATURE_MARKER, groupingColumn: GROUPING, positiveGroup: ['F'],
    });
    expect(compiled.status, JSON.stringify(compiled.body)).toBeLessThan(300);
    const runId = await submitGoverned(api, t, compiled.body.plan, datasetId);
    await drainGoverned(api, t, runId);
    const analyses = await api.get(`/api/v1/view-analyses?projectId=${t.projectId}`, t.headers);
    const analysis = asList(analyses.body).find((a: any) => a.datasetId === datasetId && a.origin === 'auto_default');
    if (!analysis) throw new Error('auto_default view analysis for the B8 run did not appear');
    const snapshots = await api.get(`/api/v1/view-analyses/${analysis.id}/snapshots?page=1&limit=20`, t.headers);
    const withRun = asList(snapshots.body?.data ?? snapshots.body).filter((s: any) => s.ruleRunId);
    const latest = withRun[withRun.length - 1];
    if (!latest) throw new Error('no snapshot with a ruleRunId after the B8 cutoff run');
    ruleRunId = latest.ruleRunId;
  });

  test.afterAll(async () => {
    if (world) await deleteFixtureRules(world.admin);
    await api?.ctx.dispose();
    await world?.dispose();
  });

  test('AXI-2936.6 (A15-4, EC28, AC2) — every published same-unit rule for the marker is offered, none preselected', async () => {
    const res = await api.get(literatureRulesPath(ruleRunId), t.headers);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const listed = (res.body.entries as any[]).filter((e) => e.status === 'listed');
    const ids = listed.map((e) => e.ruleId);
    expect(ids).toEqual(expect.arrayContaining([ruleMgDl135.id, ruleMgDl140.id]));
    for (const entry of listed) {
      expect(entry).toHaveProperty('code');
      expect(entry).toHaveProperty('version');
      expect(entry).toHaveProperty('boundarySide');
    }
    // "None preselected" is a UI contract (CutoffStep.tsx sets no default radio); the
    // listing response itself carries no "chosen" field for the caller to default from.
    expect(res.body.entries.every((e: any) => !('chosen' in e))).toBe(true);
  });

  test('AXI-2936.7 (A15-6) — a rule in a different unit is listed but refused, by name, not applied', async () => {
    const res = await api.get(literatureRulesPath(ruleRunId), t.headers);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const mismatch = (res.body.entries as any[]).find((e: any) => e.ruleId === ruleGPerL.id);
    expect(mismatch, JSON.stringify(res.body.entries)).toBeTruthy();
    expect(mismatch.status).toBe('unit_mismatch');
    expect(mismatch.reason).toBeTruthy();
  });
});
