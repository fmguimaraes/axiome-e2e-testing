import { expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * AXI-3011: a second agent service of our own, from the image of the local stack, with its own empty database
 * and its own copy of the skill files. A skill is written, published and retired in those files and never through
 * the platform, so this is the only way to see it done without touching the stack or its data.
 */
export const MAY_USE_DOCKER = process.env.AGENTS_LOCAL_DOCKER === '1';
export const NO_DOCKER = 'starts containers of its own from the image of the stack: set AGENTS_LOCAL_DOCKER=1';

const STACK = process.env.AGENTS_LOCAL_COMPOSE_PROJECT ?? 'axiome-agents-local';
const IMAGE = `${STACK}/agents`;
const DATABASE_IMAGE = 'pgvector/pgvector:pg15';
const SKILLS = '/app/src/skills';
const TOOLS = '/app/src/tools/catalogue.json';

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export interface Outcome { ok: boolean; said: string }
export type Manifest = Record<string, unknown> & { id: string; version: string };
export type Releases = Record<string, Record<string, { state: string; evaluation: string | null; digest: string; tools: Record<string, number> }>>;

/** A copy of the files the image ships with, which its commands may change. */
export class SkillFolder {
  readonly root = mkdtempSync(join(tmpdir(), 'axi-3011-skills-'));

  constructor() {
    const box = docker('create', IMAGE);
    try {
      for (const name of ['system', 'role_packs', 'releases.json']) docker('cp', `${box}:${SKILLS}/${name}`, join(this.root, name));
      docker('cp', `${box}:${TOOLS}`, join(this.root, 'catalogue.json'));
    } finally {
      docker('rm', box);
    }
    this.write('evals/model-versions.json', { model_ids: {}, prompt_versions: {} });
    chmodSync(this.root, 0o755);
  }

  remove = () => rmSync(this.root, { recursive: true, force: true });

  private path = (file: string) => join(this.root, file);
  read = <T>(file: string): T => JSON.parse(readFileSync(this.path(file), 'utf8')) as T;

  write(file: string, content: unknown): void {
    mkdirSync(dirname(this.path(file)), { recursive: true });
    writeFileSync(this.path(file), JSON.stringify(content, null, 2));
  }

  manifest = (skill: string, version = '1.0.0') => this.read<Manifest>(`system/${skill}/${version}.json`);
  releases = () => this.read<Releases>('releases.json');

  /** The skill “Update this project” under another name, with these fields changed. A field given as undefined is left out. */
  writeSkill(id: string, changes: Record<string, unknown> = {}, version = '1.0.0'): void {
    this.write(`system/${id}/${version}.json`, { ...this.manifest('update-this-project'), id, version, ...changes });
  }

  readonly mounts = [
    ...['system', 'role_packs', 'releases.json'].flatMap((name) => ['-v', `${this.path(name)}:${SKILLS}/${name}`]),
    '-v', `${this.path('catalogue.json')}:${TOOLS}`, '-v', `${this.path('evals')}:/app/evals`,
  ];

  /** `python -m src.skills …`, the way a skill changes state. No network: nothing is asked of a model. */
  command(...args: string[]): Outcome {
    return this.python(['-m', 'src.skills', ...args]);
  }

  script(code: string, ...args: string[]): Outcome {
    return this.python(['-', ...args], code);
  }

  private python(args: string[], input = ''): Outcome {
    const user = `${process.getuid?.() ?? 0}`;
    const { status, stdout, stderr } = spawnSync('docker', ['run', '--rm', '-i', '--network', 'none', '--user', user, ...this.mounts, IMAGE, 'python', ...args], { encoding: 'utf8', input });
    return { ok: status === 0, said: `${stdout}${stderr}` };
  }
}

interface Answer<T> { status: number; body: T }
export interface Listed { id: string; version: string; evaluated: boolean; scope: string }

/** Who asks, as the gateway would say. The roles are those of nobody: only the pack for everyone is offered. */
const HEADERS = { 'X-Axiome-User-Id': 'u-1', 'X-Axiome-Organization-Id': 'o-1', 'X-Axiome-Workspace-Id': 'w-1', 'Content-Type': 'application/json' };

const PUBLISHED = '{{.State.Running}} {{with index .NetworkSettings.Ports "8100/tcp"}}{{(index . 0).HostPort}}{{end}}';

export class OwnService {
  private readonly name = `axi-3011-${randomUUID().slice(0, 8)}`;
  private readonly secret = randomUUID() + randomUUID();
  private address = '';

  constructor(private readonly folder: SkillFolder) {
    docker('network', 'create', this.name);
    docker('run', '-d', '--name', `${this.name}-db`, '--network', this.name, '-e', 'POSTGRES_USER=agents', '-e', `POSTGRES_PASSWORD=${this.secret}`, '-e', 'POSTGRES_DB=agents', DATABASE_IMAGE);
  }

  /** Starts it on the files as they are now, again if it ran before. The database stays. */
  async start(settings: Record<string, string> = {}): Promise<void> {
    await this.databaseAnswers();
    this.stop();
    const env = Object.entries({
      AGENTS_ENVIRONMENT: 'development', AGENTS_GATEWAY_URL: 'http://nobody:3000', AGENTS_GATEWAY_SECRET: this.secret, AGENTS_LLM_TRANSPORT: 'demo',
      AGENTS_DATABASE_URL: `postgresql://agents:${this.secret}@${this.name}-db:5432/agents`, ...settings,
    }).flatMap(([name, value]) => ['-e', `${name}=${value}`]);
    docker('run', '-d', '--name', this.name, '--network', this.name, '-p', '127.0.0.1::8100', ...env, ...this.folder.mounts, IMAGE);
    await expect.poll(() => this.isUp(), { timeout: 60_000, message: 'the service of our own is up, or has given up' }).not.toBe('starting');
  }

  private async databaseAnswers(): Promise<void> {
    const ready = () => spawnSync('docker', ['exec', `${this.name}-db`, 'psql', '-h', '127.0.0.1', '-U', 'agents', '-c', 'select 1'], { env: process.env }).status;
    await expect.poll(ready, { timeout: 60_000, message: 'its database answers' }).toBe(0);
  }

  async isUp(): Promise<'up' | 'stopped' | 'starting'> {
    // One reading of both: a service that refuses its settings can stop between two questions.
    const [running, port] = docker('inspect', '-f', PUBLISHED, this.name).split(' ');
    if (running !== 'true') return 'stopped';
    this.address = `http://127.0.0.1:${port}`;
    const answer = await fetch(`${this.address}/healthz`).catch(() => null);
    return answer?.ok ? 'up' : 'starting';
  }

  logs = () => {
    const { stdout, stderr } = spawnSync('docker', ['logs', this.name], { encoding: 'utf8' });
    return `${stdout}${stderr}`;
  };
  private stop = () => void spawnSync('docker', ['rm', '-f', this.name]);

  remove(): void {
    this.stop();
    spawnSync('docker', ['rm', '-f', '-v', `${this.name}-db`]);
    spawnSync('docker', ['network', 'rm', this.name]);
  }

  async ask<T>(path: string, body?: unknown, method = body ? 'POST' : 'GET', more: Record<string, string> = {}): Promise<Answer<T>> {
    const headers = { ...HEADERS, 'X-Axiome-Gateway-Secret': this.secret, ...more };
    const answer = await fetch(`${this.address}/internal/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: answer.status, body: (await answer.json()) as T };
  }

  async turnAgentsOn(): Promise<void> {
    const { status } = await this.ask('governance/settings', { enabled: true }, 'PATCH', { 'X-Axiome-Agents-Admin': 'true' });
    expect(status).toBe(200);
  }

  async offered(): Promise<Listed[]> {
    const { status, body } = await this.ask<{ skills: Listed[] }>('skills');
    expect(status).toBe(200);
    return body.skills;
  }

  startRun(skillId: string) {
    const ids = { runId: randomUUID(), clientRequestId: randomUUID(), token: 'of-nobody' };
    const pageContext = { version: 1, route: 'projects/detail', scope: { projectId: 'p-1' }, entities: [], selection: [], mentions: [], tools: [] };
    return this.ask<Record<string, string>>('runs', { ...ids, skillId, userMessage: 'Change the name', pageContext, grants: { roleIds: [], permissions: [] } });
  }
}
