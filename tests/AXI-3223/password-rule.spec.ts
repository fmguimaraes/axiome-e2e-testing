import { type APIRequestContext, expect, request, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { API_BASE_URL } from '../../config/env';
import { NO_STACK, PASSWORD, signIn } from '../AXI-3009/harness/agents-local';
import { API } from '../AXI-3013/harness/reports';

/** AXI-3265: the password rule of Authentication FR16 also holds when an administrator creates the account. */
const newEmail = () => `rule-${randomUUID()}@agents.local`;
const newPassword = () => `Rule-${randomUUID()}`;

test.describe('A password an administrator chooses', () => {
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

  const WEAK = [['too short', 'Abcdef1'], ['no capital', 'abcdefg1'], ['no small letter', 'ABCDEFG1'], ['no digit', 'Abcdefgh']];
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
});
