/**
 * AXI-2605/AXI-2606 (epic AXI-2598 — FR2, FR3, FR8, FR37) — configuration for the `provision`
 * and `verify` modes, read from the environment ONLY. Pure: an env map in, a config (or every
 * missing variable) out — no constant changes between the local stack and prod (FR2).
 *
 * Deliberately SEPARATE from `HandoverConfig` (rehearsal's config, AXI-2601/`config.ts`):
 * rehearsal's guard REFUSES a forbidden org (it must never touch the client's org); provision
 * and verify exist to act INSIDE one (the client's own org) and nowhere else. Reusing
 * `HANDOVER_WORKSPACE_ID` / `PROD_E2E_FORBIDDEN_ORG_IDS` here would let one misconfigured env
 * var point a rehearsal run at the client's real study, or a provisioning run at the rehearsal
 * workspace. Separate env names make that structurally impossible, never just documented.
 *
 * No client identifier (org name, workspace name, study name) is ever a default or a literal in
 * this file or its callers — every one of them is read from the environment, so the same commit
 * provisions no org by accident when it is pointed at a different `HANDOVER_TARGET_*` set.
 */
import { investigatorRole } from '../../../config/roles';
import { isLocalTarget } from './config';

export interface TargetConfig {
  baseUrl: string;
  apiBaseUrl: string;
  /** The ONE org this run may act in (FR8/EC14 — the explicitly named target). */
  targetOrgId: string;
  /** The ONE workspace this run may act in. */
  targetWorkspaceId: string;
  /** The ONE study (project) this run may create/read — never any other (EC14). */
  targetStudyName: string;
  investigator: { email: string; password: string };
  /** Null ⇒ `provision` can only verify an EXISTING study (it cannot create one). */
  provisioner: { email: string; password: string } | null;
  targetLabel: string;
  reportRoot: string;
  runDate: string;
}

export type TargetConfigResult = { ok: true; config: TargetConfig } | { ok: false; missing: string[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const read = (env: Record<string, string | undefined>, name: string) => env[name]?.trim() ?? '';

export function readTargetConfig(env: Record<string, string | undefined>, now = new Date()): TargetConfigResult {
  const missing: string[] = [];
  const baseUrl = read(env, 'BASE_URL');
  const apiBaseUrl = read(env, 'API_BASE_URL');
  if (!baseUrl) missing.push('BASE_URL');
  if (!apiBaseUrl) missing.push('API_BASE_URL');
  const targetOrgId = read(env, 'HANDOVER_TARGET_ORG_ID');
  const targetWorkspaceId = read(env, 'HANDOVER_TARGET_WORKSPACE_ID');
  const targetStudyName = read(env, 'HANDOVER_TARGET_STUDY_NAME');
  // FR8 symmetry: fail closed on a non-local target with no explicit, well-formed pin — never
  // "whatever org/workspace the identity happens to resolve" (EC14).
  if (!UUID.test(targetOrgId)) missing.push('HANDOVER_TARGET_ORG_ID (uuid)');
  if (!UUID.test(targetWorkspaceId)) missing.push('HANDOVER_TARGET_WORKSPACE_ID (uuid)');
  if (!targetStudyName) missing.push('HANDOVER_TARGET_STUDY_NAME');
  const role = investigatorRole(env);
  if (!role.password) missing.push('E2E_INVESTIGATOR_PASSWORD');
  const pEmail = read(env, 'HANDOVER_PROVISIONER_EMAIL');
  const pPassword = read(env, 'HANDOVER_PROVISIONER_PASSWORD');
  if (apiBaseUrl && !isLocalTarget(apiBaseUrl) && (!UUID.test(targetOrgId) || !UUID.test(targetWorkspaceId))) {
    if (!missing.includes('HANDOVER_TARGET_ORG_ID (uuid)')) missing.push('HANDOVER_TARGET_ORG_ID (uuid)');
    if (!missing.includes('HANDOVER_TARGET_WORKSPACE_ID (uuid)')) missing.push('HANDOVER_TARGET_WORKSPACE_ID (uuid)');
  }
  if (missing.length > 0) return { ok: false, missing };
  return {
    ok: true,
    config: {
      baseUrl: baseUrl.replace(/\/+$/, ''),
      apiBaseUrl: apiBaseUrl.replace(/\/+$/, ''),
      targetOrgId,
      targetWorkspaceId,
      targetStudyName,
      investigator: { email: role.email, password: role.password },
      provisioner: pEmail && pPassword ? { email: pEmail, password: pPassword } : null,
      targetLabel: read(env, 'HANDOVER_TARGET_LABEL') || 'local',
      reportRoot: read(env, 'HANDOVER_REPORT_ROOT') || 'reports/AXI-2598',
      runDate: now.toISOString().slice(0, 10),
    },
  };
}
