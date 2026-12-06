import { requireOk, workspaceHeaders, type ActingClient, type IdentityKey } from './httpActor';

/**
 * FR13 — timepoints `baseline` (ordinal 0) and `week8` (ordinal 1).
 * Routes: `GET/POST /api/v1/workspaces/:id/subject-timepoints`
 * (`subject-timepoints.controller.ts:67-69`, class-guarded `WorkspaceGuard`
 * + `@RequireWorkspace()` — needs `X-Workspace-Id`, review round 1).
 */
export interface TimepointIds {
  baseline: string;
  week8: string;
}

interface TimepointSummary {
  id: string;
  name: string;
  ordinal: number;
}

export async function ensureTimepoints(client: ActingClient, actor: IdentityKey, workspaceId: string): Promise<TimepointIds> {
  const existing = await listTimepoints(client, actor, workspaceId);
  const baseline = existing.find((t) => t.name === 'baseline')?.id ?? (await createTimepoint(client, actor, workspaceId, 'baseline', 0));
  const week8 = existing.find((t) => t.name === 'week8')?.id ?? (await createTimepoint(client, actor, workspaceId, 'week8', 1));
  return { baseline, week8 };
}

/**
 * Live-run finding — `ListSubjectTimepointsResponse`
 * (`libs/contracts/src/subject/subject-timepoint.patterns.ts:51-54`) is
 * `{timepoints: SubjectTimepointResponse[], total: number}`, never a bare
 * array (same wrapped-envelope class as `sites.ts`'s `{sites, total}` fix).
 */
async function listTimepoints(client: ActingClient, actor: IdentityKey, workspaceId: string): Promise<TimepointSummary[]> {
  const res = await client.as<{ timepoints: TimepointSummary[]; total: number }>(
    actor,
    'GET',
    `/api/v1/workspaces/${workspaceId}/subject-timepoints`,
    undefined,
    workspaceHeaders(workspaceId),
  );
  return res.body?.timepoints ?? [];
}

async function createTimepoint(client: ActingClient, actor: IdentityKey, workspaceId: string, name: string, ordinal: number): Promise<string> {
  const res = await client.as<{ id: string }>(
    actor,
    'POST',
    `/api/v1/workspaces/${workspaceId}/subject-timepoints`,
    { name, ordinal, reason: 'PRECISE-MED demo provisioning (AXI-2903)' },
    workspaceHeaders(workspaceId),
  );
  return requireOk(res, `creating timepoint "${name}" in workspace ${workspaceId}`).id;
}
