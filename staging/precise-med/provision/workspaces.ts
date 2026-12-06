import { decideNameCollision } from './decisions';
import { requireOk, type ActingClient } from './httpActor';
import { ExitCode, ProvisionError } from './types';

/**
 * FR11/EC15 — find-or-create one workspace, owned by `organizationId`.
 * Routes: `GET /api/v1/workspaces?search=&ownerOrganizationId=`,
 * `GET /api/v1/workspaces/:id`, `POST /api/v1/workspaces`,
 * `POST /api/v1/workspaces/:id/members` (`workspaces.controller.ts:80-87`
 * class guards are `AuthGuard, CallerScopeGuard` only — no `WorkspaceGuard`,
 * no class-level `@RequireWorkspace()` — unlike the dataset/subject-schema/
 * subject-promotion controllers below, so none of this file's calls need
 * `X-Workspace-Id` (review round 1 note: do not add it reflexively to every
 * `/workspaces/:id/...` path — check the controller's own guards first).
 */
export interface WorkspaceResult {
  id: string;
  action: 'created' | 'reused';
}

interface WorkspaceSummary {
  id: string;
  name: string;
  ownerOrganizationId?: string | null;
}

/** `WorkspaceType` (`libs/contracts/src/workspace/workspace.patterns.ts:35-39`)
 *  is `internal | client | consortium` — there is no `standard` member. */
export type WorkspaceType = 'internal' | 'client' | 'consortium';

export async function ensureWorkspace(
  client: ActingClient,
  actor: string,
  name: string,
  organizationId: string,
  type: WorkspaceType,
): Promise<WorkspaceResult> {
  const found = await findWorkspace(client, actor, name, organizationId);
  const accessible = found ? await workspaceIsAccessible(client, actor, found.id) : false;
  const outcome = decideNameCollision(found ? { id: found.id, accessible } : undefined);
  if (outcome === 'refuse_inaccessible') {
    throw new ProvisionError(ExitCode.StackRefused, `workspace "${name}" exists but is not accessible to the provisioner (EC15)`);
  }
  if (outcome === 'reuse' && found) return { id: found.id, action: 'reused' };
  return { id: await createWorkspace(client, actor, name, organizationId, type), action: 'created' };
}

async function findWorkspace(client: ActingClient, actor: string, name: string, organizationId: string): Promise<WorkspaceSummary | undefined> {
  const res = await client.as<{ data: WorkspaceSummary[] }>(
    actor,
    'GET',
    `/api/v1/workspaces?search=${encodeURIComponent(name)}&ownerOrganizationId=${organizationId}`,
  );
  return (res.body?.data ?? []).find((w) => w.name === name);
}

async function workspaceIsAccessible(client: ActingClient, actor: string, id: string): Promise<boolean> {
  const res = await client.as(actor, 'GET', `/api/v1/workspaces/${id}`);
  return res.ok;
}

async function createWorkspace(client: ActingClient, actor: string, name: string, organizationId: string, type: WorkspaceType): Promise<string> {
  const res = await client.as<{ id: string }>(actor, 'POST', '/api/v1/workspaces', {
    name,
    type,
    ownerOrganizationId: organizationId,
  });
  return requireOk(res, `creating workspace "${name}"`).id;
}

/**
 * FR11 — "an accepted organisation collaboration ... where workspace
 * membership across organisations requires it" + lead is a member of all
 * three workspaces (FR12). Route: `POST /api/v1/workspaces/:id/members`
 * (`workspaces.controller.ts:394-451`), body `{userId, organizationId,
 * role|roleId}` (`AddWorkspaceMemberBodyDto`, `workspace-write.dto.ts:43-56`).
 *
 * Live-run finding — "Investigator" is NOT a `WorkspaceRole` enum member
 * (`viewer|sponsor_viewer|editor|approver|admin`, `workspace.patterns.ts:42-48`)
 * and NOT an `ORGANIZATION`/`SYSTEM`-scoped role either: assigning it via
 * `POST /users/:id/roles` 400s ("Cannot assign a WORKSPACE-scoped role
 * through this endpoint", `users.service.ts:255-259`). A WORKSPACE-scoped
 * custom role is granted the same way every workspace role is: through
 * this member-add call's `roleId` field, resolved to its base `role` enum
 * value server-side (`resolveRolePair`, `workspaces.service.ts:674-687`).
 */
export async function ensureWorkspaceMember(
  client: ActingClient,
  actor: string,
  workspaceId: string,
  userId: string,
  organizationId: string,
  roleSelector: { role: 'admin' | 'editor' | 'approver' } | { roleId: string },
): Promise<void> {
  const already = await isWorkspaceMember(client, actor, workspaceId, userId);
  if (already) return;
  const res = await client.as(actor, 'POST', `/api/v1/workspaces/${workspaceId}/members`, { userId, organizationId, ...roleSelector });
  if (!res.ok && res.status !== 409) {
    throw new ProvisionError(ExitCode.StackRefused, `adding member ${userId} to workspace ${workspaceId} failed (status ${res.status})`);
  }
}

async function isWorkspaceMember(client: ActingClient, actor: string, workspaceId: string, userId: string): Promise<boolean> {
  const res = await client.as<{ members?: { userId: string }[] }>(actor, 'GET', `/api/v1/workspaces/${workspaceId}`);
  return (res.body?.members ?? []).some((m) => m.userId === userId);
}
