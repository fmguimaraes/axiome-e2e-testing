import { expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { containerOf } from '../../AXI-3008/harness/records';

/**
 * AXI-3097, AXI-3106: the service that keeps the memory, with other settings. It takes the place of the one of the
 * stack for as long as the test acts: both read the same queue, so they cannot answer side by side. Nobody else may
 * be using the stack meanwhile.
 */
const SERVICE = 'organization-service';
const ALIVE = ['wget', '--spider', '-q', 'http://localhost:3004/health/live'];

interface Container {
  Config: { Env: string[]; Cmd: string[]; Image: string };
  HostConfig: { Binds: string[] | null };
  NetworkSettings: { Networks: Record<string, unknown> };
}

const docker = (args: string[], env = process.env) => execFileSync('docker', args, { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const isAlive = (container: string) => spawnSync('docker', ['exec', container, ...ALIVE]).status === 0;
const untilAlive = (container: string) => expect.poll(() => isAlive(container), { timeout: 150_000, message: `${SERVICE} answers` }).toBe(true);

/** The settings reach the container through the environment of the command, so that no list of processes shows them. */
function start(name: string, { Config, HostConfig, NetworkSettings }: Container, changes: Record<string, string>): void {
  const kept = Object.fromEntries(Config.Env.map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
  delete kept.PATH;
  const settings = { ...kept, ...changes };
  const networks = Object.keys(NetworkSettings.Networks).flatMap((network) => ['--network', `name=${network},alias=${SERVICE}`]);
  const mounts = (HostConfig.Binds ?? []).flatMap((bind) => ['-v', bind]);
  const named = Object.keys(settings).flatMap((key) => ['-e', key]);
  docker(['run', '-d', '--rm', '--name', name, ...networks, ...mounts, ...named, Config.Image, ...Config.Cmd], { ...process.env, ...settings });
}

/** `logs` gives what the service wrote so far. */
export async function withOrganizationService(changes: Record<string, string>, act: (logs: () => string) => Promise<void>): Promise<void> {
  const own = containerOf(SERVICE);
  const found = (JSON.parse(docker(['inspect', own])) as Container[])[0];
  const name = `axi-agents-e2e-${randomUUID().slice(0, 8)}`;
  try {
    docker(['stop', own]);
    start(name, found, changes);
    await untilAlive(name);
    await act(() => {
      const { stdout, stderr } = spawnSync('docker', ['logs', name], { encoding: 'utf8' });
      return `${stdout}${stderr}`;
    });
  } finally {
    spawnSync('docker', ['rm', '-f', name]);
    docker(['start', own]);
    await untilAlive(own);
  }
}
