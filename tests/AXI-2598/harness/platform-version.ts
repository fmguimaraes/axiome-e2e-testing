/**
 * AXI-2605 (epic AXI-2598 — FR33/AC16: "every run records the deployed commits it ran against") —
 * reads the live `GET /api/v1/version` endpoint (axiome-back `apps/gateway/src/version/`), which
 * composes the back's own build and the bio-compute build it is talking to
 * (`PlatformVersion { platform: {version, hash}, back, biocompute, ts }`). This is a FACT the
 * target states about itself, independent of (and preferred over) the caller-supplied
 * `HANDOVER_COMMITS` env var that `config.ts` already reads — a run never has to trust what the
 * operator typed when the target can be asked directly.
 *
 * `back.buildSha` / `biocompute.buildSha` are null unless the box sets `BUILD_SHA` (deploy-time).
 * There is today no equivalent endpoint for the FRONTEND build — the version endpoint cannot
 * name it, so every report built from this module says so explicitly rather than going silent.
 */

export interface ServiceVersionFact {
  service: string;
  version: string;
  buildSha: string | null;
  reachable: boolean;
}

export interface PlatformVersionFacts {
  ok: boolean;
  platformVersion: string | null;
  platformHash: string | null;
  back: ServiceVersionFact | null;
  biocompute: ServiceVersionFact | null;
  /** FR33 — always present: what this fact does NOT cover (today: the frontend build). */
  note: string;
  reason?: string;
}

const FRONTEND_NOTE = 'GET /api/v1/version names back + bio-compute only; there is no equivalent endpoint for the frontend build — record HANDOVER_COMMITS (front=…) if that fact is needed too';

export async function fetchPlatformVersion(apiBaseUrl: string): Promise<PlatformVersionFacts> {
  const url = `${apiBaseUrl.replace(/\/+$/, '')}/api/v1/version`;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      return { ok: false, platformVersion: null, platformHash: null, back: null, biocompute: null, note: FRONTEND_NOTE, reason: `GET /api/v1/version -> HTTP ${res.status}` };
    }
    const body = await res.json();
    return {
      ok: true,
      platformVersion: body?.platform?.version ?? null,
      platformHash: body?.platform?.hash ?? null,
      back: body?.back ?? null,
      biocompute: body?.biocompute ?? null,
      note: FRONTEND_NOTE,
    };
  } catch (err) {
    return { ok: false, platformVersion: null, platformHash: null, back: null, biocompute: null, note: FRONTEND_NOTE, reason: `GET /api/v1/version unreachable: ${(err as Error).message}` };
  }
}
