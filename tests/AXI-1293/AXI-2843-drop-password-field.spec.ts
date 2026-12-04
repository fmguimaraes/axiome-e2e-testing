import { test, expect, request as apiRequest, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { apiUrl } from '../../config/env';

/**
 * AXI-2843 (epic AXI-1293 — AXI-2835 follow-up, FR41/AC17). AXI-2835 made
 * `PATCH /api/v1/users/:id` refuse a `password` field entirely; the front end
 * (`UserEdit.tsx`/`EditUserModal.tsx`) still sent one whenever the admin filled
 * "New password", so that save 400'd and skipped the role/team follow-up calls
 * too. The fix drops `password` from the front's `UpdateUserData` and from the
 * gateway's own `UpdateUserBodyDto`/`UpdateUserRequest` (caught at the edge,
 * not forwarded one hop further), and replaces the removed field with a "Send
 * Password Reset Email" action against the already-public
 * `POST /auth/request-password-reset`.
 * Manual-e2e: `axiome-docs/manual-e2e/AXI-1293-Tenant-Segregation-Phase-3.md`
 * § AXI-2835, SC-2835-8.
 *
 * API-only, no browser and no `setup` storageState (the AXI-1831 shape) — the
 * front-end unit tests (`UserEdit.test.tsx`, `EditUserModal.test.tsx`) already
 * pin that the rendered form sends this exact shape; this spec proves the
 * BACKEND accepts that shape end to end and the reset-email action works.
 *
 * - The spec REGISTERS fresh throwaway accounts. Run only against an
 *   EPHEMERAL stack, never prod or the shared demo stack.
 * - SC-2843-1/2/3 need a platform-ADMIN login (`E2E_2843_ADMIN_EMAIL` /
 *   `E2E_2843_ADMIN_PASSWORD`). Without it they are skipped, never faked.
 */

const ADMIN_EMAIL = process.env.E2E_2843_ADMIN_EMAIL?.trim() || '';
const ADMIN_PASSWORD = process.env.E2E_2843_ADMIN_PASSWORD?.trim() || '';
const SKIP_ADMIN = 'set E2E_2843_ADMIN_EMAIL/E2E_2843_ADMIN_PASSWORD to a platform ADMIN on the ephemeral stack';

function subOf(token: string): string {
  const payload = token.split('.')[1];
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).sub as string;
}

async function login(ctx: APIRequestContext, email: string, password: string) {
  return ctx.post(apiUrl('/api/v1/auth/login'), { data: { email, password } });
}

async function tokenFor(ctx: APIRequestContext, email: string, password: string): Promise<string> {
  const res = await login(ctx, email, password);
  expect(res.status(), `login ${email}`).toBe(200);
  return (await res.json()).accessToken as string;
}

async function registerFresh(ctx: APIRequestContext): Promise<{ id: string; email: string }> {
  const email = `axi2843-${randomUUID()}@e2e.invalid`;
  const res = await ctx.post(apiUrl('/api/v1/auth/register'), {
    data: { email, password: 'OldPassw0rd!', firstName: 'Ann', lastName: 'Lee' },
  });
  expect(res.status(), `register ${email}`).toBe(201);
  const token = (await res.json()).accessToken as string;
  return { id: subOf(token), email };
}

test.describe('AXI-2843 PATCH /users/:id never sees a password, role/team follow-ups still run @SI-010 @SI-011', () => {
  let ctx: APIRequestContext;
  test.beforeEach(async () => {
    ctx = await apiRequest.newContext();
  });
  test.afterEach(async () => {
    await ctx.dispose();
  });

  test('SC-2843-1 — the admin edit form\'s exact new PATCH shape (no password) succeeds for an admin editing another user @SI-010 @SI-011', async () => {
    test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, SKIP_ADMIN);
    const target = await registerFresh(ctx);
    const adminToken = await tokenFor(ctx, ADMIN_EMAIL, ADMIN_PASSWORD);

    // The exact body UserEdit.tsx/EditUserModal.tsx send since AXI-2843 — no
    // `password` key at all, even though the form used to be able to carry one.
    const res = await ctx.patch(apiUrl(`/api/v1/users/${target.id}`), {
      headers: { authorization: `Bearer ${adminToken}` },
      data: { firstName: 'Renamed', lastName: 'ByAdmin', status: 'ACTIVE' },
    });

    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ id: target.id, firstName: 'Renamed', lastName: 'ByAdmin' });
  });

  test('SC-2843-2 — a resurfaced password in that same body is rejected at the gateway edge (regression guard) @SI-010 @SI-011', async () => {
    test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, SKIP_ADMIN);
    const target = await registerFresh(ctx);
    const adminToken = await tokenFor(ctx, ADMIN_EMAIL, ADMIN_PASSWORD);

    const res = await ctx.patch(apiUrl(`/api/v1/users/${target.id}`), {
      headers: { authorization: `Bearer ${adminToken}` },
      data: { firstName: 'Renamed', password: 'Hijack3dPw' },
    });

    // AXI-2843: the gateway's own UpdateUserBodyDto no longer declares `password`,
    // so the whitelist pipe refuses it BEFORE user-service is even reached.
    expect(res.status()).toBe(400);
  });

  test('SC-2843-3 — after a successful no-password PATCH, the role follow-up call still runs (the exact regression: role/team calls used to be skipped) @SI-010 @SI-011', async () => {
    test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, SKIP_ADMIN);
    const target = await registerFresh(ctx);
    const adminToken = await tokenFor(ctx, ADMIN_EMAIL, ADMIN_PASSWORD);
    const admin = await apiRequest.newContext({ extraHTTPHeaders: { authorization: `Bearer ${adminToken}` } });

    const role = await admin.post(apiUrl('/api/v1/roles'), {
      data: { name: `E2E AXI-2843 ${randomUUID().slice(0, 8)}`, scope: 'SYSTEM', permissions: [] },
    });
    expect(role.status(), 'create SYSTEM role').toBe(201);
    const roleId = (await role.json()).id as string;

    const patchRes = await admin.patch(apiUrl(`/api/v1/users/${target.id}`), {
      data: { firstName: 'Renamed' },
    });
    expect(patchRes.status(), 'PATCH with no password succeeds').toBe(200);

    const assignRes = await admin.post(apiUrl(`/api/v1/users/${target.id}/roles`), { data: { roleId } });
    expect(assignRes.status(), 'the role follow-up call runs (never skipped by a prior 400)').toBe(204);

    await admin.delete(apiUrl(`/api/v1/roles/${roleId}`));
    await admin.dispose();
  });

  test('SC-2843-4 — "Send Password Reset Email" (the field\'s replacement) succeeds for the target user\'s address @SI-010', async () => {
    const target = await registerFresh(ctx);

    // Public/unauthenticated by design (AXI-2835's note: "An admin reset already
    // exists in the reset-email flow") — no admin token needed to exercise it.
    const res = await ctx.post(apiUrl('/api/v1/auth/request-password-reset'), {
      data: { email: target.email },
    });

    expect(res.status()).toBe(200);
  });
});
