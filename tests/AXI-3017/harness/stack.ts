import { expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';

/** The containers of the local stack on this machine: the rules the database itself keeps, and a reader that is away. */
export const HAS_DOCKER = process.env.AGENTS_LOCAL_DOCKER === '1' && !!process.env.AGENTS_LOCAL_COMPOSE_PROJECT;
export const NO_DOCKER = 'reads the database of the stack, or stops its reader, on this machine: set AGENTS_LOCAL_DOCKER=1 and AGENTS_LOCAL_COMPOSE_PROJECT, the name of your own stack';
const PROJECT = process.env.AGENTS_LOCAL_COMPOSE_PROJECT ?? '';

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function containerOf(service: string): string {
  const [found] = docker('ps', '-aq', '--filter', `label=com.docker.compose.project=${PROJECT}`, '--filter', `label=com.docker.compose.service=${service}`).split('\n');
  expect(found, `no container of ${service} in ${PROJECT}`).toBeTruthy();
  return found;
}

export const container = (act: 'stop' | 'start', service: string) => void docker(act, containerOf(service));

/** Everything a service has written to its log. */
export const logOfService = (service: string) => execFileSync('sh', ['-c', 'docker logs "$0" 2>&1', containerOf(service)], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });

const psql = (sql: string) => docker('exec', containerOf('postgres'), 'psql', '-U', 'axiome', '-d', 'axiome', '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', `SET search_path TO organization_svc; ${sql}`);

/** The rows of a query that answers one JSON value for each. */
export const rowsOf = <T>(sql: string): T[] => psql(sql).split('\n').filter(Boolean).map((line) => JSON.parse(line) as T);

/** What the database says when it refuses a statement. The statement is rolled back in any case. */
export function refusalOf(sql: string): string {
  try {
    psql(`BEGIN; ${sql}; ROLLBACK`);
  } catch (error) {
    return String((error as { stderr: string }).stderr);
  }
  return '';
}
