import { expect, request, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { API_BASE_URL } from '../../../config/env';
import { addressOf, signIn } from '../../AXI-3009/harness/agents-local';
import { inventedPassword } from '../../AXI-3015/harness/signing';

/** Somebody who has an account and belongs to no workspace. */
export interface Stranger {
  api: APIRequestContext;
  id: string;
  remove: () => Promise<void>;
}

/** The ordinary, public route: no invitation, no administrator. */
export async function register(): Promise<Stranger> {
  const who = `stranger-${randomUUID()}`;
  const password = inventedPassword();
  const door = await request.newContext({ baseURL: API_BASE_URL });
  const answer = await door.post('/api/v1/auth/register', {
    data: { email: addressOf(who), password, firstName: 'Sam', lastName: 'Stranger' },
  });
  expect(answer.status(), 'the account is made').toBe(201);
  await door.dispose();
  const api = await signIn(who, {}, password);
  const { id } = (await (await api.get('/api/v1/auth/me')).json()) as { id: string };
  const remove = async () => {
    await api.dispose();
    const platform = await signIn('platform');
    expect.soft((await platform.delete(`/api/v1/users/${id}`)).ok(), 'the account is deleted').toBe(true);
    await platform.dispose();
  };
  return { api, id, remove };
}
