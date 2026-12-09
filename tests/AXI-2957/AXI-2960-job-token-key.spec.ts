import { test, expect, request as apiRequest } from '@playwright/test';
import { createHmac } from 'crypto';
import { adminToken } from '../AXI-1400/harness/api';
import { apiUrl, BIOCOMPUTE_BASE_URL } from '../../config/env';

/**
 * Minimal HS256 JWT signer — no `jsonwebtoken`/`jose` dependency exists in
 * this repo's lockfile, and this spec needs exactly one forged token.
 */
function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function signHs256Jwt(payload: Record<string, unknown>, secret: string): string {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(JSON.stringify(payload));
  const signature = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

/**
 * AXI-2960 (epic AXI-2957) — Dedicated job-token key.
 *
 * API-only, own admin login over the API (`adminToken()`), no `page`/browser
 * `context`, no dependency on the fixture-org `setup` project's storageState —
 * same shape as the AXI-2410/AXI-2549 API-only specs (see playwright.config.ts).
 *
 * FR10/NFR18's "service refuses to start when JOB_JWT_SECRET is missing or
 * equals JWT_SECRET" is a BOOT-time refusal with no HTTP surface to hit, so
 * it is NOT covered here — pinned by unit tests instead (see the manual-e2e
 * doc's gap note). Likewise, FR12/EC29's terminal-run token refusal and the
 * job_id-mismatch check live on organization-service's internal callback
 * route (`/internal/rule-runs/:id/result`), which is container-internal only
 * in this topology (not published by docker-compose, not gateway-proxied) —
 * also pinned by unit tests only (`rule-runs.callback.controller.spec.ts`).
 */

test.describe('AXI-2960 — job-token key separation', () => {
  // AC5/FR11: a session token presented at a bio-compute job route is refused.
  test('1.1 — a user session token is refused at a bio-compute job route', async () => {
    const sessionToken = await adminToken();
    const ctx = await apiRequest.newContext({ baseURL: BIOCOMPUTE_BASE_URL });

    const response = await ctx.post('/v1/jobs', {
      data: { job_id: 'AXI-2960-e2e-session-token-probe', run_type: 'parse_materialize' },
      headers: { Authorization: `Bearer ${sessionToken}` },
    });

    expect(response.status()).toBe(401);
    await ctx.dispose();
  });

  // AC5/FR11, reverse direction: a syntactically-valid job token (signed with
  // the LOCAL-DEV default job-token key every worktree's docker-compose.yml
  // falls back to when JOB_JWT_SECRET is unset) is refused as a session
  // token. If this worktree overrode JOB_JWT_SECRET, the signature simply
  // mismatches instead — either way the session guard must still refuse it,
  // so the assertion holds regardless.
  test('1.2 — a job-shaped token is refused at a session-protected route', async () => {
    const forgedJobToken = signHs256Jwt(
      {
        job_id: 'AXI-2960-e2e-job-token-probe',
        workspace_id: 'ws-e2e-probe',
        run_type: 'parse_materialize',
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      'local-dev-job-jwt-secret-change-in-production',
    );
    const ctx = await apiRequest.newContext();

    const response = await ctx.get(apiUrl('/api/v1/auth/me'), {
      headers: { Authorization: `Bearer ${forgedJobToken}` },
    });

    expect(response.status()).toBe(401);
    await ctx.dispose();
  });
});
