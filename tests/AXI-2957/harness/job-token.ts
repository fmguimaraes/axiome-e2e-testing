import { createHmac } from 'node:crypto';

/**
 * A minimal HS256 job-token signer (AXI-2958) — no `jsonwebtoken` dependency
 * added just for one call site. Mirrors exactly what
 * `axiome-bio-compute/src/auth/jwt.py`'s `validate_job_token` decodes:
 * `{job_id, workspace_id, run_type, exp}`, HS256, against the shared dev
 * secret (`JOB_JWT_SECRET` from `config/env.ts` — AXI-2960/B1 gives
 * bio-compute its own key; this helper only needs whatever secret the
 * target stack actually verifies against).
 */

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

export interface JobTokenClaims {
  jobId: string;
  workspaceId: string;
  runType: string;
  /** Seconds from now; default matches bio-compute's own long-lived test tokens. */
  expiresInSeconds?: number;
}

/** Sign a bio-compute job token (HS256) with `secret`. */
export function signJobToken(claims: JobTokenClaims, secret: string): string {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({
      job_id: claims.jobId,
      workspace_id: claims.workspaceId,
      run_type: claims.runType,
      exp: Math.floor(Date.now() / 1000) + (claims.expiresInSeconds ?? 3600),
    }),
  );
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}
