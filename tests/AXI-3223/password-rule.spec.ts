import { type APIRequestContext, expect, request, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { API_BASE_URL } from '../../config/env';
import { NO_STACK, PASSWORD, signIn } from '../AXI-3009/harness/agents-local';
import { API } from '../AXI-3013/harness/reports';

/** AXI-3265: the password rule of Authentication FR16 also holds when an administrator creates the account. */
const newEmail = () => `rule-${randomUUID()}@agents.local`;
const newPassword = () => `Rule-${randomUUID()}`;

/** Where a stack puts the mails it sends, for the way that starts with a mail. */
const MAILS_URL = process.env.MAILS_URL?.trim() ?? '';
const RESET = /(?:forgot|reset)-password\?token=(\w+)/;

test.describe('One rule for a new password, whoever sets it', () => {
  test.skip(!PASSWORD, NO_STACK);
  let administrator: APIRequestContext;

  test.beforeAll(async () => {
    if (PASSWORD) administrator = await signIn('platform');
  });
  test.afterAll(() => administrator?.dispose());

  const create = (email: string, password: string) => administrator.post(`${API}/users`, { data: { email, password } });
  async function signInStatus(email: string, password: string): Promise<number> {
    const door = await request.newContext({ baseURL: API_BASE_URL });
    const status = (await door.post(`${API}/auth/login`, { data: { email, password } })).status();
    await door.dispose();
    return status;
  }

  const WEAK = [
    ['too short', 'Abcdef1'], ['no capital', 'abcdefg1'], ['no small letter', 'ABCDEFG1'], ['no digit', 'Abcdefgh'],
    ['too long', `Aa1${'x'.repeat(70)}`], ['too long for what is compared at sign-in', `Aa1${'é'.repeat(35)}`],
  ];

  async function newAccount(): Promise<{ email: string; password: string }> {
    const account = { email: newEmail(), password: newPassword() };
    expect((await create(account.email, account.password)).status()).toBe(201);
    return account;
  }
  async function statusOf(path: string, data: object, token?: string): Promise<number> {
    const door = await request.newContext({ baseURL: API_BASE_URL });
    const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
    const status = (await door.post(`${API}/auth/${path}`, { data, headers })).status();
    await door.dispose();
    return status;
  }
  async function tokenOf(who: { email: string; password: string }): Promise<string> {
    const door = await request.newContext({ baseURL: API_BASE_URL });
    const { accessToken } = (await (await door.post(`${API}/auth/login`, { data: who })).json()) as { accessToken: string };
    await door.dispose();
    return accessToken;
  }
  for (const [why, password] of WEAK) {
    test(`FR16 — refused, and no account is made: ${why}`, async () => {
      const email = newEmail();
      expect((await create(email, password)).status()).toBe(400);
      expect((await create(email, newPassword())).status(), 'the address is still free').toBe(201);
    });
  }

  test('FR16 — a password that follows the rule opens the new account', async () => {
    const [email, password] = [newEmail(), newPassword()];
    expect((await create(email, password)).status()).toBe(201);
    expect(await signInStatus(email, password)).toBeLessThan(300);
  });

  test('FR16 — a person who changes their password is held to the rule, and keeps the old one after a refusal', async () => {
    const owner = await newAccount();
    const token = await tokenOf(owner);
    const change = (newPassword: string) => statusOf('change-password', { currentPassword: owner.password, newPassword }, token);
    for (const [why, weak] of WEAK) expect(await change(weak), why).toBe(400);
    expect(await signInStatus(owner.email, owner.password)).toBeLessThan(300);
    const next = newPassword();
    expect(await change(next)).toBe(200);
    expect(await signInStatus(owner.email, next)).toBeLessThan(300);
    expect(await signInStatus(owner.email, owner.password)).toBe(401);
  });

  test('FR16 — a person who registers is held to the rule', async () => {
    const email = newEmail();
    const register = (password: string) => statusOf('register', { email, password, firstName: 'Ada', lastName: 'Test' });
    for (const [why, weak] of WEAK) expect(await register(weak), why).toBe(400);
    expect(await register(newPassword()), 'the address is still free').toBe(201);
  });

  test('FR16 — a password set with a reset link is held to the rule, and a refusal does not use up the link', async () => {
    test.skip(!MAILS_URL, 'needs a stack that sends its mails to a local catcher: set MAILS_URL');
    const owner = await newAccount();
    expect(await statusOf('request-password-reset', { email: owner.email })).toBe(200);
    const link = async () => {
      const mails = (await (await fetch(MAILS_URL)).json()) as Array<{ to: string[]; text: string }>;
      return mails.filter(({ to }) => to.includes(owner.email)).map(({ text }) => RESET.exec(text)?.[1]).find(Boolean) ?? '';
    };
    await expect.poll(link, { timeout: 15_000 }).toMatch(/\w/);
    const token = await link();
    for (const [why, weak] of WEAK) expect(await statusOf('reset-password', { token, newPassword: weak }), why).toBe(400);
    const next = newPassword();
    expect(await statusOf('reset-password', { token, newPassword: next })).toBe(200);
    expect(await signInStatus(owner.email, next)).toBeLessThan(300);
  });
});
