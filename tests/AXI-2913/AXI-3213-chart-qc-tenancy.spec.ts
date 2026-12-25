import { test, expect } from '@playwright/test';
import { adminApi, asList, workspaceHeader, type Api } from '../AXI-1400/harness/api';
import { ingestFixture, type Tenant } from '../AXI-1474/harness/seed';
import { RuleFamilyWorld, send } from '../AXI-1991/harness/world';
import { requireFixtureGovernance, requireThrowawayStack } from './harness/fixture-governance';

/**
 * AXI-3213 (epic AXI-2913; SI-017, SI-002) — `GET /charts/:specId/qc-rules` lists the QC rules of
 * the CHART's own workspace and project. `workspaceId`/`projectId` in the query string are ignored:
 * leaving `workspaceId` out used to list the published QC rules of every organization, and leaving
 * `projectId` out used to switch the rule-family gate off.
 *
 * Two fresh organizations, one published QC rule each; the chart is generated on a dataset of
 * organization A. The caller is a platform admin, who may see both organizations: the list must be
 * confined by the chart, not by who asks.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md`, section AXI-3213.
 *
 * STATUS: AUTHORED, NOT RUN. It writes organizations, rules and a dataset, so it needs an isolated
 * stack carrying AXI-3213 (never prod or the shared demo):
 *   API_BASE_URL=<...> npx playwright test tests/AXI-2913/AXI-3213-*
 */

interface QcRuleList {
  offered: { ruleId: string }[];
  withheld: { ruleId: string; reason: string }[];
}

let world: RuleFamilyWorld;
let api: Api;
let orgA: string;
let a: { ruleId: string; workspaceId: string };
let b: { ruleId: string; workspaceId: string };
let tenant: Tenant;
let datasetId: string;
let specId: string;

/** Offered and withheld are both disclosures: a rule leaks through either. */
const listed = (list: QcRuleList) => [...list.offered, ...list.withheld].map((r) => r.ruleId);

const familyWithheld = (list: QcRuleList) =>
  list.withheld.filter((r) => r.reason === 'family_not_authorized').map((r) => r.ruleId);

async function qcRules(query = ''): Promise<QcRuleList> {
  const res = await send(world.admin, 'get', `/api/v1/charts/${specId}/qc-rules${query}`);
  expect(res.status, JSON.stringify(res.json)).toBe(200);
  return res.json;
}

async function chartOn(t: Tenant, dataset: string): Promise<string> {
  const base = `/api/v1/workspaces/${t.workspaceId}/datasets/${dataset}/candidates`;
  const regenerated = await api.post(`${base}/regenerate`, {}, t.headers);
  expect(regenerated.status, JSON.stringify(regenerated.body)).toBeLessThan(300);
  const specs = asList((await api.get(base, t.headers)).body) as { id: string }[];
  expect(specs.length, 'the fixture dataset has at least one chart').toBeGreaterThan(0);
  return specs[0].id;
}

test.describe.serial('AXI-3213 chart QC rules confined to the chart workspace and project @SI-017 @SI-002', () => {
  test.beforeAll(async () => {
    test.setTimeout(300_000);
    await requireThrowawayStack('AXI-3213'); // FR130: never write to a shared stack
    await requireFixtureGovernance('serve the AXI-3213 fixture QC rules through the two-identity review');
    world = await RuleFamilyWorld.create();
    api = await adminApi();
    orgA = await world.organization('AXI-3213 A');
    const orgB = await world.organization('AXI-3213 B');
    a = await world.servedQcRule(orgA, 'axi3213-a', `AXI3213A-${Date.now()}`);
    b = await world.servedQcRule(orgB, 'axi3213-b', `AXI3213B-${Date.now()}`);
    tenant = { orgId: orgA, workspaceId: a.workspaceId, headers: workspaceHeader(a.workspaceId) };
    datasetId = await ingestFixture(api, tenant);
    specId = await chartOn(tenant, datasetId);
  });

  test.afterAll(async () => {
    await world?.dispose();
    await api?.ctx.dispose();
  });

  test('AXI-3213.1 — with no workspaceId, a chart with no project lists its own workspace rule and never another organization rule', async () => {
    const list = await qcRules();
    expect(listed(list)).toContain(a.ruleId);
    expect(listed(list)).not.toContain(b.ruleId);
    expect(familyWithheld(list)).toEqual([]);
  });

  test('AXI-3213.2 — a workspaceId that is not the chart workspace changes nothing', async () => {
    const own = await qcRules();
    const foreign = await qcRules(`?workspaceId=${b.workspaceId}`);
    expect(foreign).toEqual(own);
    expect(listed(foreign)).not.toContain(b.ruleId);
  });

  test('AXI-3213.3 — a chart with a project goes through the family gate when projectId is omitted, or names a more permissive project', async () => {
    const admin = { userId: world.adminUserId, api: world.admin };
    const projectId = await world.project('axi3213-gated', tenant.workspaceId);
    const permissiveId = await world.project('axi3213-permissive', tenant.workspaceId);
    const link = await api.post(`/api/v1/projects/${projectId}/datasets`, { datasetId }, tenant.headers);
    expect(link.status, JSON.stringify(link.body)).toBeLessThan(300);

    await world.withNarrowedRule(orgA, a.ruleId, 'AXI-3213 narrowing', async (familyId) => {
      const added = await world.addProjectFamily(admin, orgA, permissiveId, familyId);
      expect(added.status, 'authorizing the family for the permissive project').toBeLessThan(300);
      try {
        expect(familyWithheld(await qcRules())).toContain(a.ruleId);
        const loosened = await qcRules(`?workspaceId=${tenant.workspaceId}&projectId=${permissiveId}`);
        expect(familyWithheld(loosened)).toContain(a.ruleId);
      } finally {
        await world.removeProjectFamily(admin, orgA, permissiveId, familyId);
      }
    });
    expect(familyWithheld(await qcRules()), 'the rule returns once un-narrowed').not.toContain(a.ruleId);
  });

  test('AXI-3213.4 — a chart that does not exist lists no rule', async () => {
    const res = await send(world.admin, 'get', '/api/v1/charts/dvs_0000000000000000/qc-rules');
    const list = { offered: res.json?.offered ?? [], withheld: res.json?.withheld ?? [] };
    expect(listed(list)).toEqual([]);
  });
});
