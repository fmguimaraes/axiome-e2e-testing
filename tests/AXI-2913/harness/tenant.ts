import type { Api } from './api';
import { workspaceHeader, asList } from './api';

/**
 * AXI-2945 (epic AXI-2913). Dedicated org/workspace/project for this epic's
 * acceptance suite, named so it never collides with another epic's residue
 * tenant on the shared demo DB (same reasoning as `tests/AXI-1603/harness/planner.ts`).
 */
const NAMES = {
  org: 'AXI-2913 E2E Org',
  workspace: 'AXI-2913 Rule Catalogue Completion',
  project: 'AXI-2913 Rule Catalogue Completion',
};

export interface Tenant {
  orgId: string;
  workspaceId: string;
  projectId: string;
  headers: Record<string, string>;
}

async function findByName(api: Api, path: string, name: string): Promise<string | undefined> {
  const res = await api.get(`${path}?limit=100`);
  return asList(res.body).find((x: any) => x.name === name)?.id;
}

/** Ensure the epic's dedicated org/workspace/project exist; reuse by name across runs. */
export async function ensureTenant2913(api: Api): Promise<Tenant> {
  const orgId =
    (await findByName(api, '/api/v1/organizations', NAMES.org)) ??
    (await api.post('/api/v1/organizations', { name: NAMES.org, type: 'biotech' })).body.id;

  let workspaceId = await findByName(api, '/api/v1/workspaces', NAMES.workspace);
  if (!workspaceId) {
    const res = await api.post('/api/v1/workspaces', { name: NAMES.workspace, type: 'internal', ownerOrganizationId: orgId });
    workspaceId = res.body.id;
  }
  const headers = workspaceHeader(workspaceId!);

  const projects = await api.get(`/api/v1/projects?workspaceId=${workspaceId}&limit=100`, headers);
  let projectId = asList(projects.body).find((p: any) => p.name === NAMES.project)?.id;
  if (!projectId) {
    const res = await api.post('/api/v1/projects', { name: NAMES.project, workspaceId }, headers);
    projectId = res.body.id;
  }
  return { orgId, workspaceId: workspaceId!, projectId: projectId!, headers };
}
