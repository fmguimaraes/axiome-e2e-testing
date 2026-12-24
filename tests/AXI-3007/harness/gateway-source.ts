import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

/**
 * AXI-3036, AXI-3038: the API definition, made again from the source of the gateway, and the two comparisons the CI
 * of axiome-back and of axiome-agents make with it. The commands are those the CI runs. What is changed is a copy.
 */
const PLACES = ['../axiome-back', '../../axiome-back'].map((place) => resolve(place));
export const BACK = process.env.AXIOME_BACK_DIR ?? PLACES.find((place) => existsSync(join(place, 'node_modules'))) ?? PLACES[0];
export const HAS_GATEWAY_SOURCE = existsSync(join(BACK, 'node_modules'));
export const NO_GATEWAY_SOURCE = `reads the source of axiome-back, with its packages installed: set AXIOME_BACK_DIR (${BACK})`;
const IMAGE = `${process.env.AGENTS_LOCAL_COMPOSE_PROJECT ?? 'axiome-agents-local'}/agents`;
const DEFINITION = 'apps/gateway/api-definition/gateway-api.v1.json';

export interface Outcome { code: number | null; says: string }

function run(command: string, args: string[], cwd?: string): Outcome {
  const { status, stdout, stderr } = spawnSync(command, args, { cwd, encoding: 'utf8' });
  return { code: status, says: `${stdout}${stderr}`.trim() };
}

/** The comparison of axiome-back: is the committed definition, byte for byte, what the source gives? */
export const checkDefinition = (root: string) => run('npm', ['run', '-s', 'gateway-api:check'], root);
export const writeDefinition = (root: string) => run('npm', ['run', '-s', 'gateway-api:generate'], root);

/** The comparison of axiome-agents: is the definition its tools were made from the one of this gateway? */
export const checkToolsAgainst = (root: string) =>
  run('docker', ['run', '--rm', '--network', 'none', '-v', `${join(root, DEFINITION)}:/tmp/gateway.json:ro`, IMAGE, 'python', '-m', 'src.tools', 'vendor', '/tmp/gateway.json', '--check']);

export class GatewayCopy {
  readonly root = mkdtempSync(join(tmpdir(), 'axi-3007-gateway-'));

  constructor() {
    chmodSync(this.root, 0o755);
    const wanted = (path: string) => !['node_modules', 'dist', '.turbo'].includes(basename(path)) && !basename(path).startsWith('.env');
    for (const part of ['apps', 'libs', 'scripts', 'package.json', 'tsconfig.json']) cpSync(join(BACK, part), join(this.root, part), { recursive: true, filter: wanted });
    symlinkSync(realpathSync(join(BACK, 'node_modules')), join(this.root, 'node_modules'));
  }

  replace(file: string, before: string, after: string): void {
    const text = readFileSync(join(this.root, file), 'utf8');
    if (!text.includes(before)) throw new Error(`${file} no longer holds “${before}”`);
    writeFileSync(join(this.root, file), text.replace(before, after));
  }

  remove = () => rmSync(this.root, { recursive: true, force: true });
}
