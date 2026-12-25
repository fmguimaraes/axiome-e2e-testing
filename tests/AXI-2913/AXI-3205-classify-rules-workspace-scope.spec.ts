import { test, expect } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { adminApi, workspaceHeader, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import {
  COMPLETE_GUIDANCE,
  deleteFixtureRules,
  send as fixtureSend,
  trackFixtureRule,
  type RuleResponse,
  ReviewWorld,
} from '../AXI-1762/AXI-1765-rule-review-fixtures';
import { OPENING_TEMPLATES_PATH, drainGoverned, ingestCsvFixture } from '../AXI-2308/harness/opening-templates';
import { serveCarriers } from './harness/carriers';
import { requireFixtureGovernance } from './harness/fixture-governance';

/**
 * AXI-3205 (epic AXI-2913 — A37, FR159, FR110, EC37, AC29): a classify step offers and cites only
 * rules the project's workspace may see — entitled system rules, rules of the project's workspace,
 * rules of the project. A rule of ANOTHER workspace of the SAME organization is neither offered
 * (plan-step-offers) nor resolvable by code (compile), and a system rule the organization is not
 * entitled to is not offered.
 *
 * Fixture rules are throwaway published `FEATURE_RULE`s with a categorical declaration (the
 * AXI-2943 E2E precedent), created and approved by the review-world admin on the TEST stack only.
 * The entitlement scenario uses its OWN fresh organization so the CUSTOM grant never narrows the
 * shared validation organization other specs run in.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A37 (A37-1..A37-5).
 * Fixture: `tests/AXI-2308/fixtures/opening-templates-paul-header.csv`.
 *
 * STATUS: AUTHORED, NOT RUN (no live E2E on the shared demo stack; the fixtures write rules,
 * workspaces and an OrgRuleAccess config). Run against an isolated stack:
 *   API_BASE_URL=<...> npx playwright test tests/AXI-2913/AXI-3205-*
 */

const FIXTURE = 'opening-templates-paul-header.csv';
const BOUND_COLUMN = 'igg4_g_l';
const UNIT = 'g/L';
const TARGET = { entity: 'IgG4', measure: 'concentration', unit: UNIT, context: { assay: 'nephelometry', matrix: 'serum', population: 'adults' } };

type Stamp = { scope: 'system' | 'workspace'; workspaceId?: string; organizationId?: string };

function unique(label: string): string {
  return `${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
}

function categorical(outputName: string): Record<string, unknown> {
  return {
    outputScope: 'row',
    outputName,
    bindingTarget: TARGET,
    output: {
      shape: 'categorical',
      cutoff: {
        kind: 'numeric',
        groups: [
          { id: 'high', min: 1.4, min_inclusive: false },
          { id: 'normal', max: 1.4, max_inclusive: true },
        ],
      },
    },
  };
}

const outputFields = (outputName: string) => [
  { key: `${outputName}_category`, type: 'string', description: 'Category label assigned by the cutoff' },
  { key: `${outputName}_status`, type: 'string', description: 'applied | not_applicable | unit_mismatch | missing' },
];

let world: ReviewWorld;
let api: Api;
let t: Tenant;
let dataset: AnchoredDataset;
let w2: Tenant;
let ownRule: RuleResponse;
let foreignRule: RuleResponse;

async function approve(id: string): Promise<RuleResponse> {
  const before = (await fixtureSend(world.admin, 'get', `/api/v1/rules/${id}`)) as RuleResponse;
  const res = await world.admin.post(apiUrl(`/api/v1/rules/${id}/approve`), {
    data: { note: 'AXI-3205 e2e fixture', expectedContentHash: before.review?.contentHash },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await fixtureSend(world.admin, 'get', `/api/v1/rules/${id}`)) as RuleResponse;
}

async function publishedRule(label: string, stamp: Stamp): Promise<RuleResponse> {
  await requireFixtureGovernance(`publish the AXI-3205 classify fixture rule ${label}`);
  const outputName = `igg4_${label.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
  const created = await fixtureSend(world.admin, 'post', '/api/v1/rules', {
    code: unique(`AXI-3205-${label}`).toUpperCase().slice(0, 60),
    title: `AXI-3205 classify fixture ${label}`,
    category: 'phenotype_detection',
    protocolType: 'FEATURE_RULE',
    signals: ['marker:igg4'],
    featureDeclaration: categorical(outputName),
    ...stamp,
  });
  trackFixtureRule(created.id);
  const checked = await fixtureSend(world.admin, 'patch', `/api/v1/rules/${created.id}`, {
    outputFields: outputFields(outputName),
    guidance: COMPLETE_GUIDANCE,
  });
  expect(checked.status, 'fixture rule must pass the FR9 gate').toBe('checked');
  await fixtureSend(world.admin, 'post', `/api/v1/rules/${created.id}/submit-for-review`);
  return approve(created.id);
}

/** A second workspace (and project) of the SAME organization as `base`. */
async function sibling(base: Tenant, name: string): Promise<Tenant> {
  const ws = await api.post('/api/v1/workspaces', { name, type: 'internal', ownerOrganizationId: base.orgId });
  expect(ws.status, JSON.stringify(ws.body)).toBeLessThan(300);
  const headers = workspaceHeader(ws.body.id);
  const project = await api.post('/api/v1/projects', { name, workspaceId: ws.body.id }, headers);
  expect(project.status, JSON.stringify(project.body)).toBeLessThan(300);
  return { orgId: base.orgId, workspaceId: ws.body.id, projectId: project.body.id, headers };
}

/** A fresh organization with one workspace and one project (for the entitlement scenario). */
async function freshTenant(name: string): Promise<Tenant> {
  const org = await api.post('/api/v1/organizations', { name, type: 'biotech' });
  expect(org.status, JSON.stringify(org.body)).toBeLessThan(300);
  return sibling({ orgId: org.body.id } as Tenant, name);
}

const categoryOf = (rule: RuleResponse) => `${(rule as any).featureDeclaration.outputName}_category`;

async function bind(tenant: Tenant, ruleId: string): Promise<void> {
  const res = await api.post(
    `/api/v1/workspaces/${tenant.workspaceId}/projects/${tenant.projectId}/feature-rule-bindings`,
    { ruleId, variable: BOUND_COLUMN, rationale: `AXI-3205 e2e: ${BOUND_COLUMN} carries the IgG4 concentration.` },
    tenant.headers,
  );
  expect(res.status, JSON.stringify(res.body)).toBe(201);
}

async function anchored(tenant: Tenant): Promise<AnchoredDataset> {
  const datasetId = await ingestCsvFixture(api, tenant, FIXTURE);
  const a = await anchorDataset(api, tenant.workspaceId, tenant.projectId, { datasetId });
  if (!a) throw new Error('fixture dataset could not be anchored');
  return a;
}

async function offeredCodes(tenant: Tenant, ds: AnchoredDataset): Promise<string[]> {
  const res = await api.post(`${OPENING_TEMPLATES_PATH}/plan-step-offers`, { projectId: tenant.projectId, dataset: ds }, tenant.headers);
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  return (res.body.classify as any[]).map((o) => o.ruleCode);
}

test.describe.serial('AXI-3205 classify rules confined to the workspace @SI-045 @SI-047 @SI-017', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000);
    await requireFixtureGovernance('create the review identities'); // before the first write
    world = await ReviewWorld.create();
    await world.grant(world.adminUserId, await world.role('AXI-3205 publisher', ['rule:read', 'rule:publish']));
    api = await adminApi();
    await serveCarriers(['stats.mann_whitney_u']); // the D15 gate runs before the first write
    t = await ensureTenant(api);
    dataset = await anchored(t);
    w2 = await sibling(t, unique('AXI-3205 W2'));
    ownRule = await publishedRule('W1', { scope: 'workspace', workspaceId: t.workspaceId, organizationId: t.orgId });
    foreignRule = await publishedRule('W2', { scope: 'workspace', workspaceId: w2.workspaceId, organizationId: t.orgId });
    await bind(t, ownRule.id);
  });

  test.afterAll(async () => {
    if (world) await deleteFixtureRules(world.admin); // undefined when the D15 gate skipped the hook
    await api?.ctx.dispose();
  });

  test('AXI-3205.1 FR159, EC37, AC29 — a rule of another workspace of the same organization is not offered; the own workspace rule is', async () => {
    const codes = await offeredCodes(t, dataset);
    expect(codes).toContain(ownRule.code);
    expect(codes).not.toContain(foreignRule.code);
  });

  test('AXI-3205.2 EC37 — a plan step citing the other workspace rule is refused by name at compile', async () => {
    const res = await api.post(`${OPENING_TEMPLATES_PATH}/compile`, {
      projectId: t.projectId,
      dataset,
      templateId: 'T1',
      parameters: { datasetId: dataset.datasetId, outcome: 'microbiote_igg4_cer_228', groupingColumn: 'x_category', groups: ['high', 'normal'] },
      planSteps: [{ kind: 'classify', ruleCode: foreignRule.code, column: BOUND_COLUMN, unit: UNIT }],
    }, t.headers);
    expect(res.body.ok, JSON.stringify(res.body)).toBe(false);
    const body = JSON.stringify(res.body);
    expect(body).toContain('classify_rule_not_resolved');
    expect(body).toContain(foreignRule.code);
  });

  test('AXI-3205.5 EC37 — a submitted plan whose classify node cites the other workspace rule is refused by name at run time', async () => {
    test.setTimeout(240_000);
    const compiled = await api.post(`${OPENING_TEMPLATES_PATH}/compile`, {
      projectId: t.projectId,
      dataset,
      templateId: 'T1',
      parameters: { datasetId: dataset.datasetId, outcome: 'microbiote_igg4_cer_228', groupingColumn: categoryOf(ownRule), groups: ['high', 'normal'] },
      planSteps: [{ kind: 'classify', ruleCode: ownRule.code, column: BOUND_COLUMN, unit: UNIT }],
    }, t.headers);
    expect(compiled.body.ok, JSON.stringify(compiled.body)).toBe(true);
    // The governed submit takes the plan body; forge the step node's citation to the W2 rule.
    const plan = JSON.parse(JSON.stringify(compiled.body.plan));
    const node = (plan.nodes as any[]).find((n) => n.params?.featureRuleCode === ownRule.code);
    expect(node, 'the compiled plan carries the classify node').toBeTruthy();
    node.params.featureRuleCode = foreignRule.code;
    const submit = await api.post('/api/v1/governed-execution/submit', {
      projectId: t.projectId, plan, datasetId: dataset.datasetId, workspaceId: t.workspaceId,
    }, t.headers);
    if (submit.status >= 300 || !submit.body?.runId) {
      expect(JSON.stringify(submit.body)).toContain(foreignRule.code);
      return;
    }
    const status = await drainGoverned(api, t, submit.body.runId);
    const failed = (status.nodes as any[]).find((n) => n.nodeId.endsWith(`__${node.id}`));
    expect(failed?.status, JSON.stringify(status)).toMatch(/FAILED/);
    expect(JSON.stringify(status)).toContain(`no published Feature rule '${foreignRule.code}'`);
  });

  test('AXI-3205.3 FR110 — the other workspace still sees its own rule (the denial is per workspace, not a deletion)', async () => {
    const w2Dataset = await anchored(w2);
    const codes = await offeredCodes(w2, w2Dataset);
    expect(codes).toContain(foreignRule.code);
    expect(codes).not.toContain(ownRule.code);
  });

  test('AXI-3205.4 FR159 — a system rule the organization is not entitled to is not offered; an entitled one is', async () => {
    test.setTimeout(240_000);
    const e = await freshTenant(unique('AXI-3205 Entitlement Org'));
    const eDataset = await anchored(e);
    const entitled = await publishedRule('SYS-OK', { scope: 'system' });
    const notEntitled = await publishedRule('SYS-NO', { scope: 'system' });
    const mode = await api.ctx.put(apiUrl(`/api/v1/organizations/${e.orgId}/rule-access/mode`), { data: { mode: 'CUSTOM' } });
    expect(mode.status(), await mode.text()).toBeLessThan(300);
    const grant = await api.post('/api/v1/rule-access/bulk', {
      ruleIds: [entitled.id], organizationIds: [e.orgId], action: 'GRANT',
    });
    expect(grant.status, JSON.stringify(grant.body)).toBeLessThan(300);
    const codes = await offeredCodes(e, eDataset);
    expect(codes).toContain(entitled.code);
    expect(codes).not.toContain(notEntitled.code);
  });
});
