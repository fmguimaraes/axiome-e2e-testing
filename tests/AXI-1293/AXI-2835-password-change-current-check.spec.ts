import { test, expect, request as apiRequest, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { apiUrl } from '../../config/env';

/**
 * AXI-2835 (epic AXI-1293 — FR41, AC17, residual R14). `PATCH /api/v1/users/:id` no longer
 * accepts a `password` field. Before the fix, an account's session holder could set a new
 * password without knowing the current one. A password now changes only through
 * `POST /api/v1/auth/change-password` (current password required) or the reset-email flow.
 * Manual-e2e: `axiome-docs/manual-e2e/AXI-1293-Tenant-Segregation-Phase-3.md` § AXI-2835.
 *
 * API-only, no browser and no `setup` storageState (the AXI-1831 shape).
 *
 * - The spec REGISTERS fresh throwaway accounts (`POST /api/v1/auth/register`) with unique
 *   emails. Run it only against an EPHEMERAL stack, never prod or the shared demo stack (owner
 *   safety rule). It creates users and changes their passwords.
 * - SC-2835-4 also needs a platform-ADMIN login (`E2E_2835_ADMIN_EMAIL` /
 *   `E2E_2835_ADMIN_PASSWORD`). Without it, that test is skipped with a stated reason, never
 *   faked.
 */

const ADMIN_EMAIL = process.env.E2E_2835_ADMIN_EMAIL?.trim() || '';
const ADMIN_PASSWORD = process.env.E2E_2835_ADMIN_PASSWORD?.trim() || '';
const OLD = 'OldPassw0rd!';
const NEW = 'NewPassw0rd!';

interface Account {
  id: string;
  email: string;
  token: string;
}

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

async function registerFresh(ctx: APIRequestContext): Promise<Account> {
  const email = `axi2835-${randomUUID()}@e2e.invalid`;
  const res = await ctx.post(apiUrl('/api/v1/auth/register'), {
    data: { email, password: OLD, firstName: 'Ann', lastName: 'Lee' },
  });
  expect(res.status(), `register ${email}`).toBe(201);
  const token = (await res.json()).accessToken as string;
  return { id: subOf(token), email, token };
}

async function patchUser(ctx: APIRequestContext, token: string, id: string, data: Record<string, unknown>) {
  return ctx.patch(apiUrl(`/api/v1/users/${id}`), {
    headers: { authorization: `Bearer ${token}` },
    data,
  });
}

/** The caller's own record (`GET /users/:id` needs `user:read`; `/auth/me` is self-service). */
async function getMe(ctx: APIRequestContext, token: string) {
  const res = await ctx.get(apiUrl('/api/v1/auth/me'), {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(res.status()).toBe(200);
  return res.json();
}

async function expectPasswordUnchanged(ctx: APIRequestContext, email: string, attempted: string) {
  expect((await login(ctx, email, OLD)).status(), 'old password still logs in').toBe(200);
  expect((await login(ctx, email, attempted)).status(), 'attempted password does not').toBe(401);
}

test.describe('AXI-2835 PATCH /users/:id refuses a password (FR41, R14) @SI-010 @SI-011', () => {
  let ctx: APIRequestContext;
  test.beforeEach(async () => {
    ctx = await apiRequest.newContext();
  });
  test.afterEach(async () => {
    await ctx.dispose();
  });

  test('AC17 FR41 SC-2835-1 — the account holder cannot set their own password by PATCH -> 400, password unchanged @SI-010 @SI-011', async () => {
    const me = await registerFresh(ctx);

    const res = await patchUser(ctx, me.token, me.id, { password: 'Hijack3dPw' });

    expect(res.status()).toBe(400);
    expect(JSON.stringify(await res.json())).toContain('password');
    await expectPasswordUnchanged(ctx, me.email, 'Hijack3dPw');
  });

  test('AC17 FR41 SC-2835-2 — a password next to other fields refuses the whole body — no partial write @SI-010 @SI-011', async () => {
    const me = await registerFresh(ctx);

    const res = await patchUser(ctx, me.token, me.id, { firstName: 'Mallory', password: 'Hijack3dPw' });

    expect(res.status()).toBe(400);
    expect((await getMe(ctx, me.token)).firstName).toBe('Ann');
    await expectPasswordUnchanged(ctx, me.email, 'Hijack3dPw');
  });

  test('AC17 SC-2835-3 — a PATCH without a password still updates the profile @SI-010 @SI-011', async () => {
    const me = await registerFresh(ctx);

    const res = await patchUser(ctx, me.token, me.id, { firstName: 'Annie', lastName: 'Leigh' });

    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ id: me.id, firstName: 'Annie', lastName: 'Leigh' });
    expect((await login(ctx, me.email, OLD)).status()).toBe(200);
  });

  test("AC17 FR41 SC-2835-4 — a platform ADMIN cannot set another user's password by PATCH either -> 400 @SI-010 @SI-011", async () => {
    test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, 'needs E2E_2835_ADMIN_EMAIL/E2E_2835_ADMIN_PASSWORD (a platform ADMIN on the ephemeral stack)');
    const target = await registerFresh(ctx);
    const adminToken = await tokenFor(ctx, ADMIN_EMAIL, ADMIN_PASSWORD);

    const res = await patchUser(ctx, adminToken, target.id, { password: 'Hijack3dPw' });

    expect(res.status()).toBe(400);
    await expectPasswordUnchanged(ctx, target.email, 'Hijack3dPw');
    const ok = await patchUser(ctx, adminToken, target.id, { firstName: 'Renamed' });
    expect(ok.status(), 'the admin may still edit non-password fields').toBe(200);
  });

  test('FR41 SC-2835-5 — /auth/change-password with a WRONG current password is refused, password unchanged @SI-010 @SI-011', async () => {
    const me = await registerFresh(ctx);

    const res = await ctx.post(apiUrl('/api/v1/auth/change-password'), {
      headers: { authorization: `Bearer ${me.token}` },
      data: { currentPassword: 'Wr0ngPassword', newPassword: NEW },
    });

    expect(res.status()).toBe(400);
    expect((await res.json()).message).toBe('Current password is incorrect');
    await expectPasswordUnchanged(ctx, me.email, NEW);
  });

  test('FR41 SC-2835-6 — /auth/change-password with a MISSING current password is refused @SI-010 @SI-011', async () => {
    const me = await registerFresh(ctx);

    const res = await ctx.post(apiUrl('/api/v1/auth/change-password'), {
      headers: { authorization: `Bearer ${me.token}` },
      data: { newPassword: NEW },
    });

    expect(res.status()).toBe(400);
    await expectPasswordUnchanged(ctx, me.email, NEW);
  });

  test('FR41 SC-2835-7 — /auth/change-password with the CORRECT current password changes it @SI-010 @SI-011', async () => {
    const me = await registerFresh(ctx);

    const res = await ctx.post(apiUrl('/api/v1/auth/change-password'), {
      headers: { authorization: `Bearer ${me.token}` },
      data: { currentPassword: OLD, newPassword: NEW },
    });

    expect(res.status()).toBe(200);
    expect((await login(ctx, me.email, NEW)).status(), 'new password logs in').toBe(200);
    expect((await login(ctx, me.email, OLD)).status(), 'old password no longer does').toBe(401);
  });
});
