import { expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { Person, signIn } from '../../AXI-3009/harness/agents-local';
import { sql } from '../../AXI-3008/harness/records';
import { API, containersOf, read } from './runs';

/** AXI-3006: what is left behind by a run, outside the pages: the audit trail, the databases, the service itself. */
export interface AuditEntry {
  action: string; resource: string; resourceId: string; userId: string; workspaceId: string | null;
  changes: Record<string, unknown>;
}
interface AuditPage { logs: AuditEntry[] }

/** The trail as a member of the workspace reads it. It is written shortly after the act, so callers poll. */
export const auditOfRun = async ({ api, place }: Person, runId: string): Promise<AuditEntry[]> =>
  (await read<AuditPage>(api.get(`${API}/audit-logs?resource=agent_run&resourceId=${runId}&workspaceId=${place.workspaceId}&limit=100`))).logs;

/** The trail of what belongs to no workspace, as the platform administrator reads it. The newest entries. */
export async function auditOf(resource: string, resourceId: string): Promise<AuditEntry[]> {
  const platform = await signIn('platform');
  try {
    return (await read<AuditPage>(platform.get(`${API}/audit-logs/admin/cross-tenant?resource=${resource}&resourceId=${resourceId}&limit=100`))).logs;
  } finally {
    await platform.dispose();
  }
}

/** Until the trail holds an entry that answers this description. */
export async function audited(find: () => Promise<AuditEntry[]>, wanted: (entry: AuditEntry) => boolean): Promise<AuditEntry> {
  let found: AuditEntry | undefined;
  let last: AuditEntry[] = [];
  await expect.poll(async () => {
    last = await find();
    return Boolean((found = last.find(wanted)));
  }, { timeout: 60_000, message: 'the audit trail holds the entry' }).toBe(true);
  return found!;
}

/** Why the database of the agents refuses this statement; it is undone if it does not. */
export function agentsRefusalOf(statement: string): string {
  try {
    sql(`BEGIN; ${statement}; ROLLBACK;`, 'agents-db');
    return 'not refused';
  } catch (error) {
    return String((error as { stderr?: string }).stderr);
  }
}

/** One more process in the container of the service, with these variables besides its own. */
export function besideTheService(env: Record<string, string>, ...command: string[]): { status: number | null; said: string } {
  const [service] = containersOf('agents');
  expect(service, 'the container of the agent service').toBeTruthy();
  const given = Object.entries(env).flatMap(([name, value]) => ['-e', `${name}=${value}`]);
  const { status, stdout, stderr } = spawnSync('docker', ['exec', ...given, service, ...command], { encoding: 'utf8', timeout: 60_000 });
  return { status, said: `${stdout}\n${stderr}` };
}

/** Whether the service would accept to start with this configuration: it reads it, and does nothing else. */
export const configuredWith = (env: Record<string, string>) =>
  besideTheService(env, 'python', '-c', 'from src.config import load_settings; load_settings(); print("accepted")');
