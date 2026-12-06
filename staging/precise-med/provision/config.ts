import type { ConfigResult, ProvisionConfig } from './types';

/**
 * FR10/EC7 — read §10.7 configuration from environment variables only, no
 * `.env` file, no defaults for any credential. The first missing variable is
 * named (never a value) and nothing has been called yet. Pure (NFR8).
 */
const REQUIRED_VARS = [
  'API_BASE_URL',
  'PRECISE_MED_DIR',
  'PM_PROVISIONER_EMAIL',
  'PM_PROVISIONER_PASSWORD',
  'PM_LEAD_EMAIL',
  'PM_LEAD_PASSWORD',
  'PM_INVESTIGATOR_EMAIL',
  'PM_INVESTIGATOR_PASSWORD',
  'PM_PARTNER_EMAIL',
  'PM_PARTNER_PASSWORD',
] as const;

export function resolveProvisionConfig(env: NodeJS.ProcessEnv): ConfigResult {
  for (const name of REQUIRED_VARS) {
    if (!env[name]?.trim()) return { ok: false, missingVar: name };
  }
  const config: ProvisionConfig = {
    baseUrl: env.API_BASE_URL!.trim().replace(/\/+$/, ''),
    dir: env.PRECISE_MED_DIR!.trim(),
    provisioner: { email: env.PM_PROVISIONER_EMAIL!.trim(), password: env.PM_PROVISIONER_PASSWORD! },
    lead: { email: env.PM_LEAD_EMAIL!.trim(), password: env.PM_LEAD_PASSWORD! },
    investigator: { email: env.PM_INVESTIGATOR_EMAIL!.trim(), password: env.PM_INVESTIGATOR_PASSWORD! },
    partnerModel: { email: env.PM_PARTNER_EMAIL!.trim(), password: env.PM_PARTNER_PASSWORD! },
  };
  return { ok: true, config };
}

/** NFR3 — every script in this epic refuses to start unless the recorded
 *  transport is declared, even one (B) that never calls an LLM path itself;
 *  a later area's accidental `live` default must never be inherited silently. */
export function isRecordedLlmTransport(env: NodeJS.ProcessEnv): boolean {
  return env.GUIDED_ANALYSIS_LLM_TRANSPORT?.trim() === 'recorded';
}
