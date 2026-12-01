/**
 * AXI-2605/AXI-2606 (epic AXI-2598 — FR8, FR37, EC14) — who acts where for `provision`/`verify`,
 * and the fail-closed tripwire: refuse anything other than the explicitly named target study.
 *
 * Three independent checks, all before any write:
 *  1. the configured workspace really is owned by the configured org (never "whatever org the
 *     workspace happens to belong to");
 *  2. every project in that workspace OTHER than the named target is put on the request
 *     tripwire (`HandoverClient.forbid`, the same primitive `AXI-2318`'s isolation guard and
 *     the AXI-2601 rehearsal path already use) — no request of this run can name one;
 *  3. {@link noBindNoRun} (`write-guard.ts`) additionally forbids the two write shapes
 *     (data binding, run start) that would turn a provisioning run into a rehearsal.
 */
import { connectHandoverClient, type HandoverClient } from './http';
import type { TargetConfig } from './target-config';
import { listAllProjects } from './world';

export class TargetMismatchError extends Error {}

export interface TargetWorld {
  investigator: HandoverClient;
  provisioner: HandoverClient | null;
  organizationId: string;
  workspaceId: string;
  /** Every project visible in the target workspace before this run. */
  existingProjects: Array<{ id: string; name: string }>;
}

export async function connectTargetWorld(cfg: TargetConfig): Promise<TargetWorld> {
  const investigator = await connectHandoverClient({
    label: 'investigator', apiBaseUrl: cfg.apiBaseUrl, ...cfg.investigator, workspaceId: cfg.targetWorkspaceId,
  });
  const ws = await investigator.get(`/api/v1/workspaces/${cfg.targetWorkspaceId}`);
  if (ws.status !== 200) {
    throw new TargetMismatchError(`HANDOVER_TARGET_WORKSPACE_ID (${cfg.targetWorkspaceId}) is not readable (HTTP ${ws.status})`);
  }
  const organizationId = String(ws.body?.ownerOrganizationId ?? '');
  if (organizationId !== cfg.targetOrgId) {
    throw new TargetMismatchError(
      `workspace ${cfg.targetWorkspaceId} is owned by org ${organizationId || 'unknown'}, not the configured HANDOVER_TARGET_ORG_ID ${cfg.targetOrgId} — refusing (fail closed, EC14)`,
    );
  }
  const existingProjects = await listAllProjects(investigator);
  let provisioner: HandoverClient | null = null;
  if (cfg.provisioner) {
    provisioner = await connectHandoverClient({
      label: 'provisioner', apiBaseUrl: cfg.apiBaseUrl, ...cfg.provisioner, workspaceId: cfg.targetWorkspaceId,
    });
  }
  return { investigator, provisioner, organizationId, workspaceId: cfg.targetWorkspaceId, existingProjects };
}

/**
 * Arm the request tripwire: forbid every project id in the workspace except `targetProjectId`
 * (null when the target does not exist yet — then every pre-existing project is forbidden, so
 * nothing already there can be mistaken for the one this run is allowed to create or read).
 */
export function armTargetTripwire(world: TargetWorld, targetProjectId: string | null): void {
  const forbidIds = world.existingProjects.map((p) => p.id).filter((id) => id !== targetProjectId);
  world.investigator.forbid(forbidIds);
  world.provisioner?.forbid(forbidIds);
}
