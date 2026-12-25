import { expect, test, type APIRequestContext } from '@playwright/test';
import { NO_STACK, PASSWORD, Person, signIn } from '../AXI-3009/harness/agents-local';
import { register } from './harness/stranger';

/**
 * AXI-3348: whoever registers has an account at once and belongs to no workspace. Such a person reads nothing in the
 * audit log. A failure names counts only, never an entry.
 */
const LOG = '/api/v1/audit-logs';
interface Entry { workspaceId: string | null }
interface Seen { status: number; total: number; workspaces: number }

async function listed(api: APIRequestContext): Promise<Seen & { ids: Set<string | null> }> {
  const answer = await api.get(`${LOG}?limit=100`);
  const { logs = [], total = 0 } = (await answer.json()) as { logs?: Entry[]; total?: number };
  const ids = new Set(logs.map(({ workspaceId }) => workspaceId));
  return { status: answer.status(), total, workspaces: ids.size, ids };
}

async function exportedLines(api: APIRequestContext): Promise<number> {
  const answer = await api.get(`${LOG}/export`);
  expect(answer.status(), 'the export answers').toBe(200);
  const lines = (await answer.text()).trim().split('\n');
  expect(lines[0], 'the first line names the columns').toMatch(/^id,timestamp,action,/);
  return lines.length - 1;
}

test.skip(!PASSWORD, NO_STACK);

test('AXI-3348 — an account that belongs to no workspace reads no entry of the audit log', async () => {
  const platform = await signIn('platform');
  expect((await listed(platform)).total, 'the log holds entries').toBeGreaterThan(0);
  await platform.dispose();

  const stranger = await register();
  try {
    const { status, total, workspaces } = await listed(stranger.api);
    expect.soft({ status, total, workspaces }, 'the list').toEqual({ status: 200, total: 0, workspaces: 0 });
    expect.soft(await exportedLines(stranger.api), 'entries in the export').toBe(0);
  } finally {
    await stranger.remove();
  }
});

test('AXI-3348 — a member reads the entries of their own workspace, a platform administrator those of every one', async () => {
  const scientist = await Person.scientist();
  const own = await listed(scientist.api);
  expect(own.total, 'the member sees entries').toBeGreaterThan(0);
  expect([...own.ids], 'and only those of the own workspace').toEqual([scientist.place.workspaceId]);
  expect(await exportedLines(scientist.api), 'the export holds entries').toBeGreaterThan(0);
  await scientist.api.dispose();

  const platform = await signIn('platform');
  const all = await listed(platform);
  expect(all.total, 'the administrator sees more than the member').toBeGreaterThan(own.total);
  await platform.dispose();
});
