import { expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';

const PROJECT = process.env.AGENTS_LOCAL_COMPOSE_PROJECT ?? 'axiome-agents-local';
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();

/** What the platform recorded of a run: everything the tools gave the model, and what it answered. */
export function contentOfRun(runId: string): string {
  expect(runId).toMatch(/^[0-9a-f-]{36}$/);
  const of = (label: string, value: string) => ['--filter', `label=com.docker.compose.${label}=${value}`];
  const container = docker('ps', '-q', ...of('project', PROJECT), ...of('service', 'agents-db'));
  expect(container, `the store of agent runs in ${PROJECT}`).toMatch(/^[0-9a-f]+$/);
  const query = `SELECT kind || ': ' || body FROM agent_run_content WHERE run_id = '${runId}' ORDER BY position`;
  return docker('exec', container, 'psql', '-U', 'agents', '-d', 'agents', '-tAc', query);
}
