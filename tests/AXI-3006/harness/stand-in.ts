import { expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { containerOf } from '../../AXI-3008/harness/records';

/**
 * A service of the stack with other settings or other files, from the same image. It takes the place of the one of
 * the stack for as long as the test acts: they read the same queue or have the same address, so they cannot answer
 * side by side. Nobody else may be using the stack meanwhile. That of the stack is started again whatever happens.
 */
const ALIVE = {
  'organization-service': ['wget', '--spider', '-q', 'http://localhost:3004/health/live'],
  agents: ['python', '-c', "import urllib.request; urllib.request.urlopen('http://localhost:8100/healthz')"],
};
export type Service = keyof typeof ALIVE;
export interface Difference { settings?: Record<string, string>; mounts?: string[] }

interface Container {
  Config: { Env: string[]; Cmd: string[]; Image: string };
  HostConfig: { Binds: string[] | null };
  NetworkSettings: { Networks: Record<string, unknown> };
}

const docker = (args: string[], env = process.env) => execFileSync('docker', args, { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const untilAlive = (service: Service, container: string) =>
  expect.poll(() => spawnSync('docker', ['exec', container, ...ALIVE[service]]).status, { timeout: 150_000, message: `${service} answers` }).toBe(0);

/** The settings reach the container through the environment of the command, so that no list of processes shows them. */
function likeThatOfTheStack(service: Service, { Config, HostConfig, NetworkSettings }: Container, { settings = {}, mounts = [] }: Difference) {
  const kept = Object.fromEntries(Config.Env.map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
  // The command below needs the one of this machine; the container has its own from the image.
  delete kept.PATH;
  const given = { ...kept, ...settings };
  const networks = Object.keys(NetworkSettings.Networks).flatMap((network) => ['--network', `name=${network},alias=${service}`]);
  const files = [...(HostConfig.Binds ?? []).flatMap((bind) => ['-v', bind]), ...mounts];
  const named = Object.keys(given).flatMap((key) => ['-e', key]);
  return { options: [...networks, ...files, ...named, Config.Image, ...Config.Cmd], env: { ...process.env, ...given } };
}

const inspected = (own: string) => (JSON.parse(docker(['inspect', own])) as Container[])[0];
const newName = () => `axi-agents-e2e-${randomUUID().slice(0, 8)}`;

/** A service that must not start with these settings: how it ended, and what it said. The one of the stack stops meanwhile. */
export async function startAndEnd(service: Service, difference: Difference): Promise<{ status: number | null; said: string }> {
  const own = containerOf(service);
  const { options, env } = likeThatOfTheStack(service, inspected(own), difference);
  const name = newName();
  try {
    docker(['stop', own]);
    // `status` is null when it still ran after two minutes, so a service that starts after all is no refusal.
    const { status, stdout, stderr } = spawnSync('docker', ['run', '--name', name, ...options], { encoding: 'utf8', env, timeout: 120_000 });
    return { status, said: `${stdout}${stderr}` };
  } finally {
    spawnSync('docker', ['rm', '-f', name]);
    docker(['start', own]);
    await untilAlive(service, own);
  }
}

/** `logs` gives what the stand-in wrote so far. */
export async function withStandIn(service: Service, difference: Difference, act: (logs: () => string) => Promise<void>): Promise<void> {
  const own = containerOf(service);
  const { options, env } = likeThatOfTheStack(service, inspected(own), difference);
  const name = newName();
  try {
    docker(['stop', own]);
    docker(['run', '-d', '--rm', '--name', name, ...options], env);
    await untilAlive(service, name);
    await act(() => {
      const { stdout, stderr } = spawnSync('docker', ['logs', name], { encoding: 'utf8' });
      return `${stdout}${stderr}`;
    });
  } finally {
    spawnSync('docker', ['rm', '-f', name]);
    docker(['start', own]);
    await untilAlive(service, own);
  }
}
