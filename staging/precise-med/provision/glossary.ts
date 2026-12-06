import { requireSuccess, workspaceHeaders, type ActingClient, type IdentityKey } from './httpActor';
import type { GlossaryTermImport } from './types';

/**
 * FR15 — import `data-dictionary.import.json` into all three workspaces
 * (upsert by column name — the service's own job, AXI-2903 does not
 * pre-filter). Route: `POST /api/v1/workspaces/:id/glossary/import`
 * (`glossary.controller.ts:86-88`, class-guarded `WorkspaceGuard` +
 * `@RequireWorkspace()` — needs `X-Workspace-Id`, review round 1).
 */
export async function importDictionary(client: ActingClient, actor: IdentityKey, workspaceId: string, terms: GlossaryTermImport[]): Promise<number> {
  const res = await client.as(actor, 'POST', `/api/v1/workspaces/${workspaceId}/glossary/import`, { terms }, workspaceHeaders(workspaceId));
  requireSuccess(res, `importing data dictionary into workspace ${workspaceId}`);
  return terms.length;
}
