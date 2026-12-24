import { expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * AXI-3098: the evaluation suites of the skills, run the way CI runs them, in the image of the stack: on recorded
 * answers, with a database of its own and no way out to a model. The image holds no suites. They are read from `axiome-agents`.
 */
export const AGENTS = process.env.AXIOME_AGENTS_DIR ?? resolve('../../axiome-agents');
export const EVALS = join(AGENTS, 'evals');
export const NO_SUITES = `reads the suites of axiome-agents: set AXIOME_AGENTS_DIR (${AGENTS} has none)`;
export const HAS_SUITES = existsSync(join(EVALS, 'suites'));

const IMAGE = `${process.env.AGENTS_LOCAL_COMPOSE_PROJECT ?? 'axiome-agents-local'}/agents`;
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

export interface Verdict { code: number | null; status: string; reasons: string[] }
export interface Scorecard { provenance: { transport: string }; metrics: Array<{ name: string; value: number; denominator: number }> }

export class Evaluation {
  private readonly name = `axi-3019-${randomUUID().slice(0, 8)}`;
  readonly out = mkdtempSync(join(tmpdir(), 'axi-3019-evals-'));

  static async begin(): Promise<Evaluation> {
    const own = new Evaluation();
    docker('network', 'create', '--internal', own.name);
    docker('run', '-d', '--name', own.name, '--network', own.name, '-e', 'POSTGRES_USER=evals', '-e', 'POSTGRES_PASSWORD=evals', '-e', 'POSTGRES_DB=evals', 'pgvector/pgvector:pg15');
    const ready = () => spawnSync('docker', ['exec', own.name, 'psql', '-h', '127.0.0.1', '-U', 'evals', '-c', 'select 1'], { env: { ...process.env } }).status;
    await expect.poll(ready, { timeout: 60_000, message: 'its database answers' }).toBe(0);
    return own;
  }

  /** `python -m src.evals.gate`: its exit code, and why. More mounts put other files in the place of those of the image. */
  gate(suite: string, mounts: string[] = [], more: string[] = []): Verdict {
    const folder = `/out/${suite}`;
    const asked = ['--suite', `evals/suites/${suite}`, '--set-path', `evals/sets/${suite}`, '--out', folder, ...more];
    const { status } = spawnSync('docker', [
      'run', '--rm', '--network', this.name, '--user', `${process.getuid?.() ?? 0}`, '-e', `EVALS_DATABASE_URL=postgresql://evals:evals@${this.name}:5432/evals`,
      '-v', `${EVALS}:/app/evals:ro`, '-v', `${this.out}:/out`, ...mounts, IMAGE, 'python', '-m', 'src.evals.gate', ...asked,
    ], { encoding: 'utf8' });
    return { code: status, ...this.read<Omit<Verdict, 'code'>>(suite, 'gate.json') };
  }

  read = <T>(suite: string, file: string): T => JSON.parse(readFileSync(join(this.out, suite, file), 'utf8')) as T;

  end(): void {
    spawnSync('docker', ['rm', '-f', '-v', this.name]);
    spawnSync('docker', ['network', 'rm', this.name]);
    rmSync(this.out, { recursive: true, force: true });
  }
}
