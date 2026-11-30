import { test, expect, request as apiRequest, APIRequestContext } from '@playwright/test';
import { Client } from 'pg';
import { apiUrl } from '../../config/env';
import {
  roleContext,
  send,
  attempt,
  whoAmI,
  createOrganization,
  createUserInOrg,
  createWorkspace,
} from '../AXI-1425/collaboration-fixtures';

/**
 * AXI-2831 (epic AXI-1293 — FR32/FR35, debt `ClientExploration{Exports,Proposals,Recomputes}`)
 * — a client-exploration child id (export, proposal, recompute) is reachable only through the
 * project it belongs to. `ProjectAccessGuard` verifies the path `:projectId`; the child used to
 * be read by id alone, so project A's path served project B's child. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-1293-Tenant-Segregation-Phase-3.md` § AXI-2831.
 *
 * API level, self-contained: the platform admin provisions two workspaces, one project in each,
 * a plain member of workspace A only, and one export and one recompute in EACH project, all
 * through the public API.
 *
 * PROPOSALS need one fixture shortcut, opt-in: a proposal can only be submitted from derived
 * evidence whose `actor_type` is `CLIENT`, and no public route writes that today (the gateway
 * refuses a client-sent `actorType`; `derived-evidence` save always stores `PROVIDER`). With
 * `AXI2831_FIXTURE_ORG_DATABASE_URL` set — the organization DB of a THROWAWAY stack, never the
 * demo DB or prod — the spec creates the evidence through the API, marks only that row
 * `CLIENT`, then submits the proposal through the real API. Without it the proposal-ROW tests
 * skip (stated reason); the missing-id proposal checks still run.
 *
 * Needs a stack serving AXI-2831's gateway + organization-service. Against an older build the
 * S1 tests fail (B's child is served 200 through A) — that red is the defect, not a flake.
 * Never point this at prod.
 */

const PASSWORD = 'E2eUser!23';
const MISSING = '00000000-0000-4000-8000-000000000000';
const CE = 'client-exploration';

const FIXTURE_DB = process.env.AXI2831_FIXTURE_ORG_DATABASE_URL?.trim();
const NO_PROPOSAL_FIXTURE =
  'proposal rows need AXI2831_FIXTURE_ORG_DATABASE_URL (a throwaway stack org DB): no public route creates CLIENT-authored evidence';

type Children = { exportId: string; recomputeId: string; proposalId: string };
type Project = { id: string; workspaceId: string; children: Children };

let admin: APIRequestContext;
let member: APIRequestContext;
let A: Project;
let B: Project;

async function loginAs(email: string, password: string): Promise<APIRequestContext> {
  const bootstrap = await apiRequest.newContext();
  const res = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
  expect(res.ok(), `login ${email} → ${res.status()}`).toBeTruthy();
  const { accessToken } = await res.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

const ws = (workspaceId: string) => ({ headers: { 'X-Workspace-Id': workspaceId } });

async function createProject(workspaceId: string, label: string): Promise<string> {
  const project = await send(
    admin, 'post', '/api/v1/projects',
    { name: `E2E AXI-2831 ${label} ${Date.now()}`, workspaceId }, ws(workspaceId),
  );
  return project.id;
}

async function createRecompute(projectId: string, workspaceId: string): Promise<string> {
  const recompute = await send(admin, 'post', `/api/v1/projects/${projectId}/${CE}/recompute`, {
    artifactId: `artifact-${projectId}`,
    recomputeType: 'what_if',
    parameters: {},
  }, ws(workspaceId));
  return recompute.id;
}

async function createExport(projectId: string, workspaceId: string, adminId: string): Promise<string> {
  const base = `/api/v1/projects/${projectId}/${CE}`;
  const artifactId = `artifact-${projectId}`;
  await send(admin, 'post', `${base}/members`, {
    clientUserId: adminId,
    permissions: {
      canView: true, canComment: true, canCompare: true,
      canSaveDerived: true, canRequestRecompute: true, canExport: true,
    },
  }, ws(workspaceId));
  await send(admin, 'post', `${base}/published-artifacts`, {
    artifacts: [{ artifactId, artifactType: 'chart' }],
  }, ws(workspaceId));
  const created = await send(admin, 'post', `${base}/exports`, { sourceArtifactId: artifactId }, ws(workspaceId));
  return created.id;
}

/** Fixture-only: the evidence THIS spec just created becomes client-authored. Throwaway DB only. */
async function markClientAuthored(evidenceId: string, projectId: string): Promise<void> {
  const db = new Client({ connectionString: FIXTURE_DB });
  await db.connect();
  try {
    const res = await db.query(
      `UPDATE organization_svc.derived_evidences SET actor_type = 'CLIENT' WHERE id = $1 AND project_id = $2`,
      [evidenceId, projectId],
    );
    expect(res.rowCount, 'the fixture marks exactly the evidence it created').toBe(1);
  } finally {
    await db.end();
  }
}

async function createProposal(projectId: string, workspaceId: string): Promise<string> {
  if (!FIXTURE_DB) return MISSING;
  const evidence = await send(admin, 'post', '/api/v1/derived-evidence', {
    projectId,
    workspaceId,
    datasetVersionId: `dv-${projectId}`,
    sourceArtifactType: 'VISUALIZATION_SPEC',
    sourceArtifactId: `spec-${projectId}`,
    transformationKind: 'VIEW_DECORATOR',
    operations: [],
  }, ws(workspaceId));
  await markClientAuthored(evidence.id, projectId);
  const proposal = await send(admin, 'post', `/api/v1/projects/${projectId}/${CE}/proposals`, {
    derivedEvidenceId: evidence.id,
  }, ws(workspaceId));
  return proposal.id;
}

async function provision(workspaceId: string, label: string, adminId: string): Promise<Project> {
  const id = await createProject(workspaceId, label);
  await send(admin, 'post', `/api/v1/projects/${id}/${CE}/enable`, {}, ws(workspaceId));
  const children: Children = {
    recomputeId: await createRecompute(id, workspaceId),
    exportId: await createExport(id, workspaceId, adminId),
    proposalId: await createProposal(id, workspaceId),
  };
  return { id, workspaceId, children };
}

/** The six child routes, addressed THROUGH `via` at `children`. */
function childRoutes(via: Project, children: Children) {
  const base = `/api/v1/projects/${via.id}/${CE}`;
  return {
    exportRead: () => ['get', `${base}/exports/${children.exportId}`] as const,
    recomputeRead: () => ['get', `${base}/recompute/${children.recomputeId}/status`] as const,
    proposalRead: () => ['get', `${base}/proposals/${children.proposalId}`] as const,
    approve: () => ['put', `${base}/proposals/${children.proposalId}/approve`] as const,
    reject: () => ['put', `${base}/proposals/${children.proposalId}/reject`] as const,
    annotate: () => ['put', `${base}/proposals/${children.proposalId}/annotate`] as const,
  };
}

const NOT_FOUND: Record<string, string> = {
  exportRead: 'Export not found',
  recomputeRead: 'Recompute request not found',
  proposalRead: 'Proposal not found',
  approve: 'Proposal not found',
  reject: 'Proposal not found',
  annotate: 'Proposal not found',
};

async function call(api: APIRequestContext, via: Project, children: Children, route: string) {
  const [method, path] = (childRoutes(via, children) as Record<string, () => readonly [string, string]>)[route]();
  const body = method === 'put' ? { reviewNote: 'AXI-2831 cross-project attempt' } : undefined;
  if (method === 'get') return attempt(api, 'get', path, undefined, ws(via.workspaceId).headers);
  const res = await api.put(apiUrl(path), { data: body, headers: ws(via.workspaceId).headers });
  const text = await res.text();
  return { status: res.status(), body: text ? JSON.parse(text) : null };
}

const shape = (res: { status: number; body: any }) =>
  JSON.stringify({ status: res.status, message: res.body?.message });

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(120_000);
  admin = await roleContext('admin');
  const adminId = await whoAmI(admin);
  const org = await createOrganization(admin, adminId);
  const wsA = await createWorkspace(admin, org, adminId);
  const wsB = await createWorkspace(admin, org, adminId);
  const memberA = await createUserInOrg(admin, org);
  await send(admin, 'post', `/api/v1/workspaces/${wsA}/members`, {
    userId: memberA.id,
    organizationId: org,
    role: 'admin',
  });
  A = await provision(wsA, 'A', adminId);
  B = await provision(wsB, 'B', adminId);
  member = await loginAs(memberA.email, PASSWORD);
});

test.afterAll(async () => {
  await Promise.all([admin?.dispose(), member?.dispose()]);
});

const ROUTE_NAMES = Object.keys(NOT_FOUND);
const READS = ['exportRead', 'recomputeRead', 'proposalRead'];
const PROPOSAL_ROUTES = ['proposalRead', 'approve', 'reject', 'annotate'];
const needsProposalRow = (route: string) => PROPOSAL_ROUTES.includes(route) && !FIXTURE_DB;

test.describe('AXI-2831 S1 — another project\'s child through an accessible project is a 404 identical to a miss @SI-010 @SI-018', () => {
  for (const route of ROUTE_NAMES) {
    test(`AXI-2831 AC1 AC2 — ${route}: B's child through project A is 404 "${NOT_FOUND[route]}", same as a missing id @SI-010 @SI-018`, async () => {
      test.skip(needsProposalRow(route), NO_PROPOSAL_FIXTURE);
      const foreign = await call(member, A, B.children, route);
      const missing = await call(member, A, { exportId: MISSING, recomputeId: MISSING, proposalId: MISSING }, route);
      expect(foreign.status).toBe(404);
      expect(foreign.body?.message).toBe(NOT_FOUND[route]);
      expect(shape(foreign)).toBe(shape(missing));
    });
  }

  test('AXI-2831 AC1 — every proposal route through project A answers a missing id with 404 "Proposal not found" @SI-010 @SI-018', async () => {
    const none = { exportId: MISSING, recomputeId: MISSING, proposalId: MISSING };
    for (const route of PROPOSAL_ROUTES) {
      const res = await call(member, A, none, route);
      expect(res.status, route).toBe(404);
      expect(res.body?.message, route).toBe('Proposal not found');
    }
  });

  test('AXI-2831 AC1 — the refused review writes left project B\'s proposal untouched (still pending, no note) @SI-018', async () => {
    test.skip(!FIXTURE_DB, NO_PROPOSAL_FIXTURE);
    const res = await call(admin, B, B.children, 'proposalRead');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: B.children.proposalId, projectId: B.id, status: 'pending', reviewNote: null });
  });

  for (const route of READS) {
    test(`AXI-2831 AC1 — ${route}: the platform admin through project A is refused too (role-independent binding) @SI-010`, async () => {
      test.skip(needsProposalRow(route), NO_PROPOSAL_FIXTURE);
      const res = await call(admin, A, B.children, route);
      expect(res.status).toBe(404);
      expect(res.body?.message).toBe(NOT_FOUND[route]);
    });
  }
});

test.describe('AXI-2831 S2 — the children of the project a caller names are still served @SI-010 @SI-018', () => {
  for (const route of READS) {
    test(`AXI-2831 AC1 — ${route}: member A reads project A's own child (200) @SI-010 @SI-018`, async () => {
      test.skip(needsProposalRow(route), NO_PROPOSAL_FIXTURE);
      const res = await call(member, A, A.children, route);
      expect(res.status).toBe(200);
      expect(res.body?.projectId).toBe(A.id);
    });

    test(`AXI-2831 AC1 — ${route}: the platform admin reads project B's child through project B (200) @SI-010 @SI-018`, async () => {
      test.skip(needsProposalRow(route), NO_PROPOSAL_FIXTURE);
      const res = await call(admin, B, B.children, route);
      expect(res.status).toBe(200);
      expect(res.body?.projectId).toBe(B.id);
    });
  }

  test('AXI-2831 AC1 — annotate through the proposal\'s own project still writes (200) @SI-018', async () => {
    test.skip(!FIXTURE_DB, NO_PROPOSAL_FIXTURE);
    const res = await call(admin, B, B.children, 'annotate');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: B.children.proposalId, reviewNote: 'AXI-2831 cross-project attempt' });
  });

  test('AXI-2831 — member A naming project B directly is refused by ProjectAccessGuard (unchanged) @SI-010', async () => {
    const res = await call(member, B, B.children, 'exportRead');
    expect(res.status).toBe(404);
    expect(res.body?.message).toBe('Project not found');
  });
});
