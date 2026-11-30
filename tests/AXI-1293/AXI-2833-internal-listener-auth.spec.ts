import { test, expect, request as apiRequest } from '@playwright/test';
import { apiUrl } from '../../config/env';

/**
 * AXI-2833 (epic AXI-1293, residual R11) — the internal HTTP listeners of user-service (:3002),
 * event-service (:3003) and organization-service (:3004) refuse every non-health route without
 * the service-to-service token (`x-axiome-internal-token`). Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-1293-Tenant-Segregation-Phase-3.md` § AXI-2833.
 *
 * API-only, no browser and no `setup` storageState (the AXI-1831 shape).
 *
 * - SC-2833-3 runs against any stack running AXI-2833: it logs in through the GATEWAY. That path
 *   is the gateway's tokened HTTP call to user-service `/auth/login`, so a green login proves the
 *   properly-tokened internal caller still works.
 * - SC-2833-1/2/4 need the internal listeners themselves. They are deliberately NOT published to
 *   the host, so these run only when a rehearsal exposes them:
 *   - `E2E_2833_USER_URL`, `E2E_2833_EVENT_URL`, `E2E_2833_ORG_URL` give the listener bases, e.g.
 *     an SSH/docker port-forward to `user-service:3002`;
 *   - `E2E_2833_INTERNAL_TOKEN` is needed only for SC-2833-4.
 *   Without the env they are skipped with a stated reason, never faked.
 * Never point these at prod or at the shared demo stack (owner safety rule). Use an ephemeral
 * rehearsal stack.
 */

const ADMIN_EMAIL = process.env.E2E_2833_LOGIN_EMAIL?.trim() || 'admin@cro-one.com';
const ADMIN_PASSWORD = process.env.E2E_2833_LOGIN_PASSWORD?.trim() || 'admin';
const LISTENERS = {
  user: process.env.E2E_2833_USER_URL?.trim().replace(/\/$/, '') || '',
  event: process.env.E2E_2833_EVENT_URL?.trim().replace(/\/$/, '') || '',
  org: process.env.E2E_2833_ORG_URL?.trim().replace(/\/$/, '') || '',
};
const INTERNAL_TOKEN = process.env.E2E_2833_INTERNAL_TOKEN?.trim() || '';
const HEADER = 'x-axiome-internal-token';

/** One guarded REST route per listener (no side effects: all GETs). */
const GUARDED_ROUTE: Record<keyof typeof LISTENERS, string> = {
  user: '/users',
  event: '/events',
  org: '/organizations',
};

const NO_LISTENERS = !LISTENERS.user && !LISTENERS.event && !LISTENERS.org;
const LISTENER_SKIP =
  'internal listeners are not published to the host by design; set E2E_2833_{USER,EVENT,ORG}_URL to a rehearsal port-forward';

test.describe('AXI-2833 internal HTTP listener credential (R11) @SI-011 @SI-012 @SI-013', () => {
  test('SC-2833-1 (AC3): an unauthenticated internal call is refused 401 on every listener @SI-011 @SI-012 @SI-013', async () => {
    test.skip(NO_LISTENERS, LISTENER_SKIP);
    const ctx = await apiRequest.newContext();
    try {
      for (const [name, base] of Object.entries(LISTENERS) as [keyof typeof LISTENERS, string][]) {
        if (!base) continue;
        const res = await ctx.get(`${base}${GUARDED_ROUTE[name]}`);
        expect(res.status(), `${name} ${GUARDED_ROUTE[name]} without token`).toBe(401);
        expect((await res.json()).code).toBe('INTERNAL_SERVICE_CREDENTIAL_REQUIRED');

        const docs = await ctx.get(`${base}/docs-json`);
        expect(docs.status(), `${name} /docs-json without token`).toBe(401);
      }
      if (LISTENERS.user) {
        // The sharpest R11 example: any user's record for a body-supplied id.
        const info = await ctx.post(`${LISTENERS.user}/auth/user-info`, { data: { userId: 'any' } });
        expect(info.status()).toBe(401);
      }
    } finally {
      await ctx.dispose();
    }
  });

  test('SC-2833-2 (AC1): health probes still pass unauthenticated @SI-011 @SI-012 @SI-013', async () => {
    test.skip(NO_LISTENERS, LISTENER_SKIP);
    const ctx = await apiRequest.newContext();
    try {
      for (const [name, base] of Object.entries(LISTENERS)) {
        if (!base) continue;
        const res = await ctx.get(`${base}/health/live`);
        expect(res.status(), `${name} /health/live`).toBe(200);
      }
    } finally {
      await ctx.dispose();
    }
  });

  test('SC-2833-3 (AC1): the tokened internal caller still works: login through the gateway succeeds @SI-011 @SI-010', async () => {
    const ctx = await apiRequest.newContext();
    try {
      const res = await ctx.post(apiUrl('/api/v1/auth/login'), {
        data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
      });
      // 503 here means the gateway has no INTERNAL_SERVICE_TOKEN or it does not match the
      // listeners' INTERNAL_SERVICE_TOKEN_SHA256, which is a deployment fault.
      expect(res.status(), 'gateway → user-service /auth/login').toBe(200);
      expect((await res.json()).accessToken).toBeTruthy();

      const bad = await ctx.post(apiUrl('/api/v1/auth/login'), {
        data: { email: ADMIN_EMAIL, password: `${ADMIN_PASSWORD}-wrong` },
      });
      // An end user's bad password stays the user's 401, never the service-credential 503.
      expect(bad.status()).toBe(401);
    } finally {
      await ctx.dispose();
    }
  });

  test('SC-2833-4 (AC1): a direct internal call carrying the token is served normally @SI-011 @SI-012 @SI-013', async () => {
    test.skip(NO_LISTENERS || !INTERNAL_TOKEN, `${LISTENER_SKIP}, plus E2E_2833_INTERNAL_TOKEN`);
    const ctx = await apiRequest.newContext({ extraHTTPHeaders: { [HEADER]: INTERNAL_TOKEN } });
    try {
      for (const [name, base] of Object.entries(LISTENERS) as [keyof typeof LISTENERS, string][]) {
        if (!base) continue;
        const res = await ctx.get(`${base}${GUARDED_ROUTE[name]}`);
        expect(res.status(), `${name} ${GUARDED_ROUTE[name]} with token`).not.toBe(401);
        expect(res.status()).toBeLessThan(500);
      }
    } finally {
      await ctx.dispose();
    }
  });
});
