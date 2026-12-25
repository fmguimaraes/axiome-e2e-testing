import { expect, test, type APIRequestContext } from '@playwright/test';
import { NO_STACK, PASSWORD, signIn } from '../AXI-3009/harness/agents-local';
import { inventedPassword } from '../AXI-3015/harness/signing';
import { register } from '../AXI-3348/harness/stranger';

/**
 * AXI-3354 (the period of the audit log) and AXI-3355 (whom a list of users shows). A failure names counts and days
 * only, never an entry or a person.
 */
const LOG = '/api/v1/audit-logs';
const LISTS = [LOG, `${LOG}/admin/cross-tenant`];
const today = () => new Date().toISOString().slice(0, 10);
const daysOf = (moments: string[]) => [...new Set(moments.map((moment) => moment.slice(0, 10)))];

async function listed(api: APIRequestContext, list: string, params: Record<string, string>) {
  const answer = await api.get(list, { params: { limit: '100', ...params } });
  expect(answer.status(), `${list} answers`).toBe(200);
  const { logs, total } = (await answer.json()) as { logs: { timestamp: string }[]; total: number };
  return { total, days: daysOf(logs.map(({ timestamp }) => timestamp)) };
}

async function exported(api: APIRequestContext, params: Record<string, string>): Promise<string[]> {
  const answer = await api.get(`${LOG}/export`, { params });
  expect(answer.status(), 'the export answers').toBe(200);
  const moments = (await answer.text()).match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g) ?? [];
  return daysOf(moments);
}

/** A refused change of a password is recorded, so today has an entry whatever the stack holds. */
async function leaveAnEntry(): Promise<void> {
  const somebody = await register();
  const data = { currentPassword: inventedPassword(), newPassword: inventedPassword() };
  const answer = await somebody.api.post('/api/v1/auth/change-password', { data });
  expect(answer.status(), 'the wrong password is refused').toBe(400);
  await somebody.remove();
}

test.skip(!PASSWORD, NO_STACK);

test('AXI-3354 — the audit log and its export answer for a period; a day that ends it counts whole', async () => {
  const from = today();
  await leaveAnEntry();
  const platform = await signIn('platform');
  const ofToday = async () => (await listed(platform, LOG, { startDate: from, endDate: today() })).total;
  // The entry goes through a queue. A last day that ended at its first moment would never show it.
  await expect.poll(ofToday, { message: 'entries of today' }).toBeGreaterThan(0);
  for (const list of LISTS) {
    const now = await listed(platform, list, { startDate: from, endDate: today() });
    expect.soft(now.total, `${list}: entries of today`).toBeGreaterThan(0);
    expect.soft(now.days.every((day) => day >= from), `${list}: none from before`).toBe(true);
    const past = await listed(platform, list, { startDate: '2001-01-01', endDate: '2001-12-31' });
    expect.soft(past, `${list}: a year without entries`).toEqual({ total: 0, days: [] });
  }
  expect.soft((await exported(platform, { startDate: from, endDate: today() })).length, 'export of today').toBeGreaterThan(0);
  expect.soft(await exported(platform, { endDate: '2001-12-31' }), 'export of a year without entries').toEqual([]);
  await platform.dispose();
});

test('AXI-3354 — a text that is no date is refused with a reason, in the lists and in the export', async () => {
  const platform = await signIn('platform');
  for (const route of [...LISTS, `${LOG}/export`]) {
    for (const [name, value] of [['startDate', 'yesterday'], ['endDate', '2026-02-30'], ['endDate', 'tomorrow']]) {
      const answer = await platform.get(route, { params: { [name]: value } });
      expect.soft(answer.status(), `${route} with a wrong ${name}`).toBe(400);
      expect.soft(await answer.text(), 'the reason names the field').toContain(`${name} is not a date`);
    }
  }
  await platform.dispose();
});

test('AXI-3355 — whoever belongs to no workspace sees no other user; an administrator sees them all', async () => {
  const stranger = await register();
  const platform = await signIn('platform');
  try {
    for (const list of ['/api/v1/users', '/api/v1/users/extended/list']) {
      const seen = async (api: APIRequestContext) => {
        const answer = await api.get(list, { params: { limit: '100' } });
        expect(answer.status(), `${list} answers`).toBe(200);
        return (await answer.json()) as { data: { id: string }[] };
      };
      const own = await seen(stranger.api);
      expect.soft(own.data.filter(({ id }) => id !== stranger.id).length, `${list}: other users`).toBe(0);
      expect.soft((await seen(platform)).data.length, `${list}: users for the administrator`).toBeGreaterThan(1);
    }
  } finally {
    await platform.dispose();
    await stranger.remove();
  }
});
