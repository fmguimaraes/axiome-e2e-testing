import { expect } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';

/** What the databases of the stack on this machine hold. Only with AGENTS_LOCAL_DOCKER=1. */
const PROJECT = process.env.AGENTS_LOCAL_COMPOSE_PROJECT ?? 'axiome-agents-local';
export const NO_RECORDS = 'reads the records of the stack on this machine: set AGENTS_LOCAL_DOCKER=1';

function containerOf(service: string): string {
  const label = (key: string, value: string) => ['--filter', `label=com.docker.compose.${key}=${value}`];
  const [found] = execFileSync('docker', ['ps', '-q', ...label('project', PROJECT), ...label('service', service)], { encoding: 'utf8' }).split('\n');
  expect(found, `no container of ${service} in ${PROJECT}`).toBeTruthy();
  return found;
}

const PSQL = { postgres: 'psql -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d axiome', 'agents-db': 'psql -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' };
type Database = keyof typeof PSQL;

export function sql(statement: string, database: Database = 'postgres'): string {
  const input = database === 'postgres' ? `SET search_path TO organization_svc, public;\n${statement}` : statement;
  return execFileSync('docker', ['exec', '-i', containerOf(database), 'sh', '-c', PSQL[database]], { encoding: 'utf8', input, stdio: 'pipe' }).trim();
}

export const rows = <T>(select: string, database?: Database): T[] =>
  JSON.parse(sql(`SELECT coalesce(json_agg(t), '[]') FROM (${select}) t;`, database)) as T[];

/** Why the database refuses this statement; it is undone if it does not. */
export function refusalOf(statement: string): string {
  try {
    sql(`BEGIN; ${statement}; ROLLBACK;`);
    return 'not refused';
  } catch (error) {
    return String((error as { stderr?: string }).stderr);
  }
}

/** Another transaction holds this study for so many seconds, so a change of it gets no answer in time. */
export function holdStudy(id: string, seconds: number): { held: Promise<unknown>; over: Promise<unknown> } {
  const child = spawn('docker', ['exec', '-i', containerOf('postgres'), 'sh', '-c', PSQL.postgres], { stdio: ['pipe', 'pipe', 'ignore'] });
  const over = once(child, 'exit');
  const held = once(child.stdout, 'data');
  child.stdin.end(`BEGIN; SELECT 'held' FROM organization_svc.projects WHERE id = '${id}' FOR UPDATE; SELECT pg_sleep(${seconds}); ROLLBACK;`);
  return { held, over };
}
