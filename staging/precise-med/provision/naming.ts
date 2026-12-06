import type { CentreKey, TenantKey } from './types';

/** FR11 — the exact names provisioning creates-or-reuses. Never derive these
 *  from a run token (B provisions ONE final org, unlike C's `--new-study`). */
export const ORG_NAMES: Record<TenantKey, string> = {
  krakow: 'PRECISE-MED Krakow Centre (synthetic)',
  malaga: 'PRECISE-MED Malaga Centre (synthetic)',
  consortium: 'PRECISE-MED Consortium (synthetic)',
};

export const WORKSPACE_NAMES: Record<TenantKey, string> = {
  krakow: 'PRECISE-MED Krakow',
  malaga: 'PRECISE-MED Malaga',
  consortium: 'PRECISE-MED Consortium',
};

/** Site display names mirror the §10.1 `site` enum levels (Krakow/Malaga). */
export const SITE_NAMES: Record<CentreKey, string> = {
  krakow: 'Krakow',
  malaga: 'Malaga',
};

export const TIMEPOINT_NAMES = { baseline: 'baseline', week8: 'week8' } as const;

export const CENTRE_KEYS: CentreKey[] = ['krakow', 'malaga'];
export const TENANT_KEYS: TenantKey[] = ['krakow', 'malaga', 'consortium'];

export function centreDataDir(centre: CentreKey): string {
  return centre === 'krakow' ? 'krakow' : 'malaga';
}
