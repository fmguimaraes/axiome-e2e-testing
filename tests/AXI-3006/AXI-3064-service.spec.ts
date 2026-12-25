import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { besideTheService, configuredWith } from './harness/evidence';
import { containersOf, docker, MAY_STOP, NO_DOCKER } from './harness/runs';

const only = (service: string) => containersOf(service)[0];
const inspected = <T>(container: string, what: string): T => JSON.parse(docker('inspect', '--format', `{{json ${what}}}`, container)) as T;
const environmentOf = (container: string) => inspected<string[]>(container, '.Config.Env').map((each) => each.split('=')[0]);

const CONNECT = `
import socket, sys
try:
    socket.create_connection((sys.argv[1], int(sys.argv[2])), 3)
    print("open")
except (TimeoutError, ConnectionRefusedError, socket.gaierror) as closed:
    print("closed", type(closed).__name__)
except OSError as closed:
    print("closed", closed.strerror)`;

/**
 * What a program on the network of this service meets at that address. The program comes with the image of the agent service,
 * so that it is the same for every service. An error of the program itself fails the test: it is not a closed door.
 */
function doorSeenFrom(service: string, host: string, port: string): string {
  const [image, network] = [inspected<string>(only('agents'), '.Image'), `container:${only(service)}`];
  const said = docker('run', '--rm', '--network', network, '--entrypoint', 'python', image, '-c', CONNECT, host, port).trim();
  expect(said, `${service} to ${host}`).toMatch(/^(open|closed .+)$/);
  return said.split(' ')[0];
}

/** AXI-3064 (epic AXI-3006): the agent service as it is deployed. Scenarios and how to run them: `tests/AXI-3006/SCENARIOS.md`. */
test.describe('Agent service: a separate service', { tag: ['@SI-081', '@SI-041'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!MAY_STOP, NO_DOCKER);
  const PORT = '8100';

  test('FR1 (AXI-3064) — the gateway reaches the service, and the browser, the web server and the other services do not', () => {
    const networks = Object.values(inspected<Record<string, { IPAddress: string }>>(only('agents'), '.NetworkSettings.Networks'));
    // Its name, and its addresses as well: a name that is not known somewhere does not show that the door is closed there.
    const addresses = networks.map(({ IPAddress }) => IPAddress);
    expect(doorSeenFrom('gateway', 'agents', PORT), 'control: the gateway').toBe('open');
    expect(addresses.map((address) => doorSeenFrom('gateway', address, PORT)), 'control: the gateway, by address').toContain('open');
    for (const service of ['web', 'organization-service', 'user-service', 'event-service', 'biocompute', 'unit-host'])
      for (const host of ['agents', ...addresses]) expect(doorSeenFrom(service, host, PORT), `${service} to ${host}`).toBe('closed');
    const ports = inspected<Record<string, unknown[] | null>>(only('agents'), '.NetworkSettings.Ports');
    expect(Object.values(ports).flatMap((each) => each ?? []), 'ports open to this machine').toEqual([]);
    const door = inspected<Record<string, unknown[] | null>>(only('web'), '.NetworkSettings.Ports');
    expect(Object.values(door).flatMap((each) => each ?? []).length, 'control: the web server has one').toBeGreaterThan(0);
  });

  test('FR1 (AXI-3064) — a caller at the address of the gateway who does not sign as the gateway is refused', () => {
    const ask = 'fetch("http://agents:8100/internal/runs").then((answer) => console.log(answer.status))';
    expect(docker('exec', only('gateway'), 'node', '-e', ask).trim()).toMatch(/^40[13]$/);
  });

  test('FR4 (AXI-3064) — the service holds no key to the data of the platform, and cannot reach a database or a store of it', () => {
    const foreign = /^(?!AGENTS_DATABASE_URL$)(.*DATABASE_URL|S3_.*|BIO_COMPUTE_.*|MONGODB_URL|REDIS_URL|RABBITMQ_URL|(?:JWT|JWT_REFRESH|JOB_JWT|AGENT_RUN_JWT)_SECRET|CONTROL_ASSERTION_SIGNING_KEY|INTERNAL_SERVICE_TOKEN)$/;
    expect(environmentOf(only('organization-service')).filter((name) => foreign.test(name)).length, 'control: another service has some').toBeGreaterThan(0);
    expect(environmentOf(only('agents')).filter((name) => foreign.test(name))).toEqual([]);
    const connect = 'import socket, sys; socket.create_connection((sys.argv[1], int(sys.argv[2])), 5)';
    const connects = (host: string, port: string) => besideTheService({}, 'python', '-c', connect, host, port).status === 0;
    expect(connects('gateway', '3000'), 'control: the gateway').toBe(true);
    for (const [host, port] of [['postgres', '5432'], ['mongodb', '27017'], ['minio', '9000'], ['organization-service', '3004']]) expect(connects(host, port), host).toBe(false);
  });

  test('FR4 (AXI-3064) — given such a key, the service refuses to start and names it without showing it', () => {
    expect(configuredWith({}).said, 'control: its own configuration').toContain('accepted');
    const { status, said } = configuredWith({ S3_SECRET_KEY: 'never-shown', DATABASE_URL: 'never-shown' });
    expect(status).not.toBe(0);
    expect(said).toContain('platform credentials present: DATABASE_URL, S3_SECRET_KEY');
    expect(said).not.toContain('never-shown');
  });

  test('NFR1 (AXI-3064) — the service starts in a region of the EU only, and has no way out to the internet', () => {
    expect(configuredWith({ AGENTS_REGION: 'eu-central-1' }).said, 'control').toContain('accepted');
    for (const name of ['AGENTS_REGION', 'AWS_REGION', 'AWS_DEFAULT_REGION']) {
      const { status, said } = configuredWith({ [name]: 'us-east-1' });
      expect(status, name).not.toBe(0);
      expect(said, name).toContain('must be in the EU');
    }
    const networks = Object.values(inspected<Record<string, { NetworkID: string }>>(only('agents'), '.NetworkSettings.Networks'));
    expect(networks.length).toBeGreaterThan(0);
    for (const { NetworkID } of networks) expect(docker('network', 'inspect', '--format', '{{.Internal}}', NetworkID).trim()).toBe('true');
  });
});
