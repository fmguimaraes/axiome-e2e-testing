import { expect } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';

/** What the databases of the stack on this machine hold. Only with AGENTS_LOCAL_DOCKER=1. */
const PROJECT = process.env.AGENTS_LOCAL_COMPOSE_PROJECT ?? 'axiome-agents-local';
export const NO_RECORDS = 'reads the records of the stack on this machine: set AGENTS_LOCAL_DOCKER=1';

export function containerOf(service: string): string {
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

/** The same for another database of that server: each organisation has one for its project memory. */
export const sqlIn = (name: string, statement: string): string =>
  execFileSync('docker', ['exec', '-i', containerOf('postgres'), 'sh', '-c', `psql -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d ${name}`], { encoding: 'utf8', input: statement, stdio: 'pipe' }).trim();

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

/** Nobody can wait seven days: the same proposal of the same run again, whose time ends then. */
export function copyThatExpires(id: string, when: string): string {
  const copy = randomUUID();
  const kept = 'workspace_id, project_id, target_kind, target_id, tool_id, tool_version, run_id, requested_by, dry_run_result, target_fingerprint, model_id, skill_id, skill_version';
  sql(`BEGIN;
    INSERT INTO agent_proposals (id, idempotency_key, created_at, expires_at, ${kept})
      SELECT '${copy}', '${copy}', now() - interval '8 days', now() ${when}, ${kept} FROM agent_proposals WHERE id = '${id}';
    INSERT INTO agent_proposal_versions (id, proposal_id, author, input, content_hash, created_by)
      SELECT gen_random_uuid(), '${copy}', author, input, content_hash, created_by FROM agent_proposal_versions WHERE proposal_id = '${id}';
    COMMIT;`);
  return copy;
}

/** The same, approved then by this person, whose browser was lost before the change was made. */
export function approvedCopy(id: string, by: string, when: string): string {
  const copy = copyThatExpires(id, when);
  sql(`INSERT INTO agent_proposal_decisions (id, proposal_id, phase, outcome, version_id, decided_by, created_at)
    SELECT gen_random_uuid(), '${copy}', 'decision', 'approved', id, '${by}', now() - interval '8 days'
    FROM agent_proposal_versions WHERE proposal_id = '${copy}' AND author = 'agent';`);
  return copy;
}
