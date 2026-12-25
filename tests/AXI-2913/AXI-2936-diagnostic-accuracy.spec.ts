import { test, expect } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { adminApi, asList, type Api } from '../AXI-1400/harness/api';
import { carrierRuleId, ensureAnalysis, ensureTenant, type Analysis, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { requireFixtureGovernance, requireThrowawayStack } from './harness/fixture-governance';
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
 * Covers A15-1 .. A15-9 (all `automation: playwright`). Bounce 3 adds `.8`-`.10`: a strict
 * rule is offered, captured and tallied strict (A15-7), a rule with no single number is shown
 * without one (A15-8), and a literature choice with stated comparability facts reaches the
 * tally on its own dataset only (A15-9).
 *
 * Fixture: reuses `tests/AXI-2308/fixtures/opening-templates-paul-header.csv` (the
 * same 24-row synthetic Paul-style header already anchored by AXI-2339). `sexe`
 * (F/M) is the grouping column; `igg4_g_l` is the marker, `microbiote_igg4_mag4_27` the second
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
const SECOND_MARKER = 'microbiote_igg4_mag4_27';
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

test.describe.serial('AXI-2936 B8 diagnostic accuracy — cutoff proposal + paired AUC @SI-045 @SI-046 @SI-067', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000); // hooks are governed by setTimeout, never describe.configure
    api = await adminApi();
    await requireThrowawayStack('AXI-2936'); // before the first write
    t = await ensureTenant(api);
    datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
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
 * A15-4 .. A15-9 (FR84's literature half, EC28, AC2) — bounce 2, extended in bounce 3.
 * Self-contained (its own rule-review `world`) because it must publish Feature rules and bind
 * them to the project before the listing/capture endpoints have anything to offer.
 *
 * Fixture rules use the AUTHORED Feature grammar (`output: { shape: 'categorical', cutoff:
 * { kind: 'numeric', groups } }`, snake_case inclusive flags — libs/contracts
 * `feature-declaration.patterns.ts`); the bounce-2 revision of this spec used a camelCase
 * top-level `groups` shape the authoring validator does not accept.
 *
 * The marker column's unit is DECLARED on each dataset's semantic declaration (never inferred):
 * the listing, the capture re-verification and the tally's unit axis all read it server-side.
 * `igg4_g_l`'s values run 0.72-3.53 in the fixture, so the strict-boundary rule cites 1.42, a
 * value one subject actually has.
 */
const LITERATURE_MARKER = 'igg4_g_l';
const LITERATURE_UNIT = 'mg/dL';
const OTHER_FIXTURE = 'automatic-name-levels-v2.csv';
const STATED_FACTS = { gateParent: 'CD45+ lymphocytes', cryoState: 'fresh', panel: 'IgG4 nephelometry', gatingVersion: 'v1' };

type NumericGroup = { id: string; min?: number; min_inclusive?: boolean; max?: number; max_inclusive?: boolean };
type LevelsGroup = { id: string; levels: string[] };

test.describe.serial('AXI-2936 B8 literature cutoff listing + capture + tally (A15-4, A15-6..A15-9, EC28, AC2) @SI-045 @SI-046 @SI-067', () => {
  let world: ReviewWorld;
  let api: Api;
  let t: Tenant;
  let datasetId: string;
  let otherDatasetId: string;
  let dataset: AnchoredDataset;
  let analysis: Analysis;
  let otherAnalysis: Analysis;
  let ruleRunId: string;
  let ruleMgDl135: RuleResponse;
  let ruleMgDl140: RuleResponse;
  let ruleGPerL: RuleResponse;
  let ruleStrict: RuleResponse;
  let ruleTwoSided: RuleResponse;
  let ruleLevels: RuleResponse;
  let ruleInterval: RuleResponse;

  const choicesPath = () => `/api/v1/workspaces/${t.workspaceId}/cutoff-choices`;
  const literatureRulesPath = (runId: string) =>
    `${choicesPath()}/literature-rules?ruleRunId=${runId}&marker=${LITERATURE_MARKER}`;

  async function publishedRule(
    label: string,
    unit: string,
    cutoff: { kind: 'numeric'; groups: NumericGroup[] } | { kind: 'categorical'; groups: LevelsGroup[] },
  ): Promise<RuleResponse> {
    await requireFixtureGovernance(`publish the AXI-2936 fixture rule ${label}`);
    const submitted = await inReviewRule(world.admin, { scope: 'system' }, {
      code: `AXI-2936-${label}-${Date.now()}`.toUpperCase().slice(0, 60),
      title: `AXI-2936 literature cutoff fixture ${label}`,
      tags: [],
      featureDeclaration: {
        outputScope: 'row',
        outputName: 'igg4_level',
        bindingTarget: { entity: 'IgG4', measure: 'concentration', unit, context: { assay: 'nephelometry', matrix: 'serum', population: 'adults' } }, // AXI-3194: FR3 context needs all three (AXI-2009)
        output: { shape: 'categorical', cutoff },
      },
    });
    const before = (await fixtureSend(world.admin, 'get', `/api/v1/rules/${submitted.id}`)) as RuleResponse;
    const res = await world.admin.post(apiUrl(`/api/v1/rules/${submitted.id}/approve`), {
      data: { note: 'AXI-2936 e2e fixture', expectedContentHash: before.review?.contentHash },
    });
    expect(res.status(), await res.text()).toBe(201);
    return (await fixtureSend(world.admin, 'get', `/api/v1/rules/${submitted.id}`)) as RuleResponse;
  }

  const atLeast = (label: string, value: number, unit = LITERATURE_UNIT) =>
    publishedRule(label, unit, {
      kind: 'numeric',
      groups: [{ id: 'elevated', min: value, min_inclusive: true }],
    });

  async function bindToProject(rule: RuleResponse): Promise<void> {
    const res = await api.post(
      `/api/v1/workspaces/${t.workspaceId}/projects/${t.projectId}/feature-rule-bindings`,
      { ruleId: rule.id, variable: LITERATURE_MARKER, rationale: `AXI-2936 e2e: ${rule.code} binds ${LITERATURE_MARKER}` },
      t.headers,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  }

  /** The marker's unit, DECLARED on the dataset (the gateway's semantic-declaration PUT). */
  async function declareMarkerUnit(id: string): Promise<void> {
    const res = await api.ctx.put(apiUrl(`/api/v1/discovery/datasets/${id}/semantic-declaration`), {
      data: {
        declaration: {
          scopeRoles: [],
          templateColumnBindings: [
            { column: LITERATURE_MARKER, role: 'continuous_outcome', unit: LITERATURE_UNIT },
            { column: GROUPING, role: 'group', levels: ['F', 'M'] },
          ],
        },
      },
      headers: t.headers,
    });
    expect(res.status(), await res.text()).toBeLessThan(300);
  }

  async function listedEntries(): Promise<any[]> {
    const res = await api.get(literatureRulesPath(ruleRunId), t.headers);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.entries as any[];
  }

  /** What the capture panel sends for one listed entry (CutoffStep.tsx / candidateDeclarationStore.ts). */
  function literatureCapture(entry: any, over: { operator?: string; cited?: object; dataset?: object; rationale?: string } = {}) {
    const proposalId = `literature:${entry.entryId}`;
    return {
      measurement: LITERATURE_MARKER,
      projectId: t.projectId,
      snapshotId: analysis.snapshotId,
      presentedProposals: [
        {
          proposalId,
          sourceType: 'literature',
          label: entry.code,
          operator: over.operator ?? entry.operator,
          valueLow: entry.value,
          sourceContext: {
            citation: `${entry.code} v${entry.version}`,
            ruleId: entry.ruleId,
            ruleVersion: entry.version,
            groupId: entry.groupId,
            unit: entry.unit,
            ...(over.cited ? { capturedMetadata: over.cited } : {}),
            ...(over.dataset ? { targetCapturedMetadata: over.dataset } : {}),
          },
        },
      ],
      chosenProposalId: proposalId,
      rationale: over.rationale ?? `AXI-2936 e2e: cite ${entry.code} (${entry.entryId}) ${Date.now()}`,
    };
  }

  /** A `stats.cutoff_tally` run bound to `cutoffChoiceId` on `a` — the cut-off is read from the choice, never sent. */
  async function submitTally(a: Analysis, id: string, cutoffChoiceId: string) {
    return api.post('/api/v1/rule-runs', {
      ruleId: await carrierRuleId('stats.cutoff_tally'),
      runKind: 'STATISTICAL',
      operationId: 'stats.cutoff_tally',
      roleBindings: { groupColumn: GROUPING, valueColumns: [LITERATURE_MARKER] },
      pivot: { valueColumns: [LITERATURE_MARKER] },
      operationParams: { positiveGroup: 'F', cutoffChoiceId },
      projectId: t.projectId, workspaceId: t.workspaceId, datasetId: id,
      snapshotId: a.snapshotId, viewAnalysisId: a.analysisId, scope: 'FILTERED',
    }, t.headers);
  }

  async function terminalRun(runId: string): Promise<any> {
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      const rr = await api.get(`/api/v1/rule-runs/${runId}`, t.headers);
      if (['SUCCEEDED', 'FAILED', 'CANCELED', 'DEDUPED'].includes(rr.body?.status)) return rr.body;
      await new Promise((r) => setTimeout(r, 2_000));
    }
    throw new Error(`tally run ${runId} did not finish`);
  }

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    await requireFixtureGovernance('create the review identities'); // before the first write
    world = await ReviewWorld.create();
    await world.grant(world.adminUserId, await world.role('AXI-2936 publisher', ['rule:read', 'rule:publish']));
    api = await adminApi();
    t = await ensureTenant(api);
    datasetId = await ingestCsvFixture(api, t, FIXTURE);
    otherDatasetId = await ingestCsvFixture(api, t, OTHER_FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
    await declareMarkerUnit(datasetId);
    await declareMarkerUnit(otherDatasetId);
    await serveCarriers(['stats.cutoff_roc_youden', 'stats.cutoff_tally']);
    analysis = await ensureAnalysis(api, t, 'AXI-2936 literature tally', datasetId);
    otherAnalysis = await ensureAnalysis(api, t, 'AXI-2936 literature tally (other dataset)', otherDatasetId);

    ruleMgDl135 = await atLeast('mg-dl-135', 135);
    ruleMgDl140 = await atLeast('mg-dl-140', 140);
    ruleGPerL = await atLeast('g-per-l', 1.4, 'g/L');
    ruleStrict = await publishedRule('strict-1-42', LITERATURE_UNIT, {
      kind: 'numeric',
      groups: [{ id: 'high', min: 1.42, min_inclusive: false }],
    });
    ruleTwoSided = await publishedRule('two-sided-135', LITERATURE_UNIT, {
      kind: 'numeric',
      groups: [
        { id: 'normal', max: 135, max_inclusive: false },
        { id: 'high', min: 135, min_inclusive: true },
      ],
    });
    ruleLevels = await publishedRule('levels', LITERATURE_UNIT, {
      kind: 'categorical',
      groups: [{ id: 'positive', levels: ['yes'] }],
    });
    ruleInterval = await publishedRule('interval', LITERATURE_UNIT, {
      kind: 'numeric',
      groups: [{ id: 'mid', min: 1, min_inclusive: true, max: 2, max_inclusive: false }],
    });
    for (const rule of [ruleMgDl135, ruleMgDl140, ruleGPerL, ruleStrict, ruleTwoSided, ruleLevels, ruleInterval]) {
      await bindToProject(rule);
    }

    // A B8 run on the marker gives the listing endpoint a real ruleRunId to resolve
    // the project/dataset from server-side (never taken from the client).
    const compiled = await compileTemplate(api, t, dataset, 'B8', {
      datasetId, marker: LITERATURE_MARKER, groupingColumn: GROUPING, positiveGroup: ['F'],
    });
    expect(compiled.status, JSON.stringify(compiled.body)).toBeLessThan(300);
    const runId = await submitGoverned(api, t, compiled.body.plan, datasetId);
    await drainGoverned(api, t, runId);
    const analyses = await api.get(`/api/v1/view-analyses?projectId=${t.projectId}`, t.headers);
    const auto = asList(analyses.body).find((a: any) => a.datasetId === datasetId && a.origin === 'auto_default');
    if (!auto) throw new Error('auto_default view analysis for the B8 run did not appear');
    const snapshots = await api.get(`/api/v1/view-analyses/${auto.id}/snapshots?page=1&limit=20`, t.headers);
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
    const entries = await listedEntries();
    const listed = entries.filter((e) => e.status === 'listed');
    expect(listed.map((e) => e.ruleId)).toEqual(expect.arrayContaining([ruleMgDl135.id, ruleMgDl140.id]));
    for (const entry of listed) {
      expect(entry.entryId).toBe(`${entry.ruleId}:${entry.groupId}`);
      expect(entry).toHaveProperty('code');
      expect(entry).toHaveProperty('version');
      expect(['gte', 'gt', 'lte', 'lt']).toContain(entry.operator);
      expect(typeof entry.value).toBe('number');
    }
    // "None preselected" is a UI contract (CutoffStep.tsx sets no default radio); the
    // listing response itself carries no "chosen" field for the caller to default from.
    expect(entries.every((e: any) => !('chosen' in e))).toBe(true);
  });

  test('AXI-2936.7 (A15-6) — a rule in a different unit is listed but refused, by name, not applied', async () => {
    const mismatch = (await listedEntries()).find((e: any) => e.ruleId === ruleGPerL.id);
    expect(mismatch).toBeTruthy();
    expect(mismatch.status).toBe('unit_mismatch');
    expect(mismatch.reason).toBeTruthy();
  });

  test('AXI-2936.8 (A15-7, FR84) — a strict rule is offered gt, captured gt (gte refused by name), and tallied strict', async () => {
    test.setTimeout(180_000);
    const strict = (await listedEntries()).find((e: any) => e.ruleId === ruleStrict.id);
    expect(strict, 'strict rule must be listed').toMatchObject({ status: 'listed', operator: 'gt', value: 1.42 });

    const loosened = await api.post(choicesPath(), literatureCapture(strict, { operator: 'gte' }), t.headers);
    expect(loosened.status, JSON.stringify(loosened.body)).toBe(400);
    expect(JSON.stringify(loosened.body)).toContain('literature_citation_operator_mismatch');

    const captured = await api.post(
      choicesPath(),
      literatureCapture(strict, { cited: STATED_FACTS, dataset: STATED_FACTS }),
      t.headers,
    );
    expect(captured.status, JSON.stringify(captured.body)).toBeLessThan(300);
    expect(captured.body.operator).toBe('gt');

    const submit = await submitTally(analysis, datasetId, captured.body.id);
    expect(submit.status, JSON.stringify(submit.body)).toBeLessThan(300);
    const run = await terminalRun(submit.body.ruleRunId);
    expect(run.status, JSON.stringify(run)).toMatch(/^(SUCCEEDED|DEDUPED)$/);
    // The server derives the tally's cut-off and boundary from the choice (cutoff-tally-binding.ts).
    expect(run.operationParams).toMatchObject({ cutoff: 1.42, direction: 'above', boundaryInclusive: false });
  });

  test('AXI-2936.9 (A15-8) — no single number means no number; a two-sided rule is two entries', async () => {
    const entries = await listedEntries();
    for (const rule of [ruleLevels, ruleInterval]) {
      const [entry, ...more] = entries.filter((e: any) => e.ruleId === rule.id);
      expect(more).toHaveLength(0);
      expect(entry).toMatchObject({ status: 'not_a_single_cutoff' });
      expect(entry.reason).toBeTruthy();
      expect(entry).not.toHaveProperty('value');
    }
    const sides = entries.filter((e: any) => e.ruleId === ruleTwoSided.id);
    expect(sides.map((e: any) => [e.groupId, e.operator, e.value]).sort()).toEqual([
      ['high', 'gte', 135],
      ['normal', 'lt', 135],
    ]);
    expect(sides.every((e: any) => e.status === 'listed' && !('chosen' in e))).toBe(true);
  });

  test('AXI-2936.10 (A15-9, FR84) — stated facts admit the choice on its own dataset; a blank fact or another dataset refuses', async () => {
    test.setTimeout(240_000);
    const entry = (await listedEntries()).find((e: any) => e.ruleId === ruleMgDl135.id && e.status === 'listed');
    expect(entry).toBeTruthy();

    const stated = await api.post(choicesPath(), literatureCapture(entry, { cited: STATED_FACTS, dataset: STATED_FACTS }), t.headers);
    expect(stated.status, JSON.stringify(stated.body)).toBeLessThan(300);
    const accepted = await submitTally(analysis, datasetId, stated.body.id);
    expect(accepted.status, JSON.stringify(accepted.body)).toBeLessThan(300);
    expect(JSON.stringify(accepted.body)).not.toContain('pending metadata capture');
    const run = await terminalRun(accepted.body.ruleRunId);
    expect(run.status, JSON.stringify(run)).toMatch(/^(SUCCEEDED|DEDUPED)$/);
    expect(run.operationParams).toMatchObject({ cutoff: 135, direction: 'above', boundaryInclusive: true });

    const { gatingVersion: _blank, ...threeFacts } = STATED_FACTS;
    const partial = await api.post(choicesPath(), literatureCapture(entry, { cited: STATED_FACTS, dataset: threeFacts }), t.headers);
    expect(partial.status, JSON.stringify(partial.body)).toBeLessThan(300);
    const refusedBlank = await submitTally(analysis, datasetId, partial.body.id);
    expect(refusedBlank.status, JSON.stringify(refusedBlank.body)).toBe(400);
    expect(JSON.stringify(refusedBlank.body)).toMatch(/pending metadata capture.*gatingVersion/);

    // A statement about one dataset is never borrowed for another with no recorded row.
    const borrowed = await submitTally(otherAnalysis, otherDatasetId, stated.body.id);
    expect(borrowed.status, JSON.stringify(borrowed.body)).toBe(400);
    expect(JSON.stringify(borrowed.body)).toContain('pending metadata capture');
  });
});
