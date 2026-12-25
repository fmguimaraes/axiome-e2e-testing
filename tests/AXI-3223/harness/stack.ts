import { expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';

/** What a test does to the containers of the stack on this machine. The second gateway below shares the message queue with the real one while it runs, so an open page can miss a live update. */
const PROJECT = process.env.AGENTS_LOCAL_COMPOSE_PROJECT ?? 'axiome-agents-local';
const SQL = ['psql', '-U', 'axiome', '-d', 'axiome', '-v', 'ON_ERROR_STOP=1', '-tAc'];

function containerOf(service: string): string {
  const label = (name: string, value: string) => ['--filter', `label=com.docker.compose.${name}=${value}`];
  const found = execFileSync('docker', ['ps', '-q', ...label('project', PROJECT), ...label('service', service)], { encoding: 'utf8' }).trim();
  expect(found, `${service} in ${PROJECT}`).toMatch(/^[0-9a-f]+$/);
  return found;
}

/** What the database says to a statement of somebody who has the password of the application. Nothing is kept: it is rolled back. */
export function saidByDatabase(statement: string): string {
  const { stdout, stderr } = spawnSync('docker', ['exec', containerOf('postgres'), ...SQL, `BEGIN; ${statement}; ROLLBACK;`], { encoding: 'utf8' });
  return `${stdout}${stderr}`.trim();
}

/** Writes to the database of the test stack and keeps it. Only for what no route makes any more, such as a record of an earlier version. */
export function keptByDatabase(statement: string): void {
  const { status, stderr } = spawnSync('docker', ['exec', containerOf('postgres'), ...SQL, statement], { encoding: 'utf8' });
  expect(status, stderr).toBe(0);
}

export type Switches = Record<'REPORT_VERIFICATION_ENABLED' | 'REPORT_DRAFTING_ENABLED', string>;
export interface Call { method: string; path: string; headers: Record<string, string> }
export interface Said { status: number; code: string | null }

/** Runs in the container: a second gateway of the same build, beside the real one, is asked and then stopped. */
const ASK = `
const { spawn } = require('node:child_process');
const calls = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const at = 'http://127.0.0.1:' + process.env.PORT;
const gateway = spawn('node', ['dist/apps/gateway/main.js'], { stdio: 'ignore' });
const ask = async ({ method, path, headers }) => {
  const answer = await fetch(at + path, { method, headers });
  const body = await answer.text();
  let code = null;
  try { const read = JSON.parse(body); code = read.errorCode ?? read.code ?? null; } catch {}
  return { status: answer.status, code };
};
const ready = async (end) => {
  for (;;) {
    try { await fetch(at + '/api/v1/surface'); return; } catch (error) { if (Date.now() > end) throw error; }
    await new Promise((next) => setTimeout(next, 500));
  }
};
setTimeout(() => { gateway.kill('SIGKILL'); process.exit(1); }, 170000).unref();
(async () => {
  await ready(Date.now() + 90000);
  const said = [];
  for (const call of calls) said.push(await ask(call));
  process.stdout.write('ANSWERS' + JSON.stringify(said));
})().finally(() => gateway.kill('SIGKILL')).catch((error) => { console.error(error); process.exitCode = 1; });
`;

/** The answers of a gateway that was started with other switches. */
export function askedWith(switches: Switches, calls: Call[]): Said[] {
  const env = Object.entries({ ...switches, PORT: '3999' }).flatMap(([name, value]) => ['-e', `${name}=${value}`]);
  const { stdout, stderr } = spawnSync('docker', ['exec', '-i', ...env, containerOf('gateway'), 'node', '-e', ASK], { encoding: 'utf8', input: JSON.stringify(calls), timeout: 180_000 });
  expect(stdout, stderr).toContain('ANSWERS');
  return JSON.parse(stdout.split('ANSWERS')[1]) as Said[];
}
