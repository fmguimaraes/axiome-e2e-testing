/**
 * AXI-2904 (FR10 rules reused by C per FR19, FR19, NFR3, NFR4, §10.7). PURE: decides whether the
 * run may start, from the environment only. No `.env` file is ever read (NFR4); no credential has
 * a default. `--dry-run` (the CLI flag this story adds) never performs a write — `caller.ts` reads
 * `dryRun` off this config to decide which `Caller` implementation to build.
 */

export interface StudyConfig {
  apiBaseUrl: string;
  appBaseUrl: string;
  preciseMedDir: string;
  lead: { email: string; password: string };
  investigator: { email: string; password: string };
  newStudy: boolean;
  dryRun: boolean;
  g2Override: 'adjusted' | 'per_centre' | null;
}

export type ConfigResult = { ok: true; config: StudyConfig } | { ok: false; problems: string[] };

const REQUIRED = [
  'API_BASE_URL',
  'BASE_URL',
  'PRECISE_MED_DIR',
  'PM_LEAD_EMAIL',
  'PM_LEAD_PASSWORD',
  'PM_INVESTIGATOR_EMAIL',
  'PM_INVESTIGATOR_PASSWORD',
] as const;

function missingVars(env: Record<string, string | undefined>): string[] {
  return REQUIRED.filter((name) => !env[name]?.trim());
}

function transportProblem(env: Record<string, string | undefined>): string[] {
  if (env.GUIDED_ANALYSIS_LLM_TRANSPORT?.trim() === 'recorded') return [];
  return ['GUIDED_ANALYSIS_LLM_TRANSPORT must be "recorded" (NFR3): this run makes no paid LLM call'];
}

function g2OverrideOf(env: Record<string, string | undefined>): StudyConfig['g2Override'] {
  const raw = env.PRECISE_MED_G2?.trim();
  return raw === 'adjusted' || raw === 'per_centre' ? raw : null;
}

/** `--dry-run` anywhere in argv (order-independent, same convention as `--new-study`). */
export function hasFlag(argv: readonly string[], flag: string): boolean {
  return argv.includes(flag);
}

export function readStudyConfig(env: Record<string, string | undefined>, argv: readonly string[] = []): ConfigResult {
  const problems = [...missingVars(env), ...transportProblem(env)];
  if (problems.length > 0) return { ok: false, problems };
  const config: StudyConfig = {
    apiBaseUrl: env.API_BASE_URL!.trim(),
    appBaseUrl: env.BASE_URL!.trim(),
    preciseMedDir: env.PRECISE_MED_DIR!.trim(),
    lead: { email: env.PM_LEAD_EMAIL!.trim(), password: env.PM_LEAD_PASSWORD! },
    investigator: { email: env.PM_INVESTIGATOR_EMAIL!.trim(), password: env.PM_INVESTIGATOR_PASSWORD! },
    newStudy: hasFlag(argv, '--new-study'),
    dryRun: hasFlag(argv, '--dry-run'),
    g2Override: g2OverrideOf(env),
  };
  return { ok: true, config };
}
