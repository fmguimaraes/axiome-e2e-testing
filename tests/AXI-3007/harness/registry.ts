import { expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';

/**
 * AXI-3007: the tool registry of the running stack, read from its containers. Nothing is changed in
 * them: files are read, and the commands of the registry run in a container of their own, made from
 * the same image, without network, and removed at the end.
 */
export const MAY_READ_CONTAINERS = process.env.AGENTS_LOCAL_DOCKER === '1';
export const NO_CONTAINERS = 'reads the containers of the stack on this machine: set AGENTS_LOCAL_DOCKER=1';
const PROJECT = process.env.AGENTS_LOCAL_COMPOSE_PROJECT ?? 'axiome-agents-local';
const TOOLS = '/app/src/tools';

export interface Schema {
  type: string[];
  properties?: Record<string, Schema>;
  items?: Schema;
  enum?: unknown[];
}
export interface CatalogueTool {
  id: string;
  version: number;
  tier: 'read' | 'propose' | 'write' | 'forbidden';
  family: string;
  operation: string;
  permissions: string[];
  call: { method: string; path: string; parameters: Record<string, string>; run: Record<string, string> };
  input_schema: { properties?: Record<string, { maxLength?: number }>; required?: string[] };
  output_schema: Schema;
}
export interface Catalogue { version: string; gateway_api: string; tools: CatalogueTool[] }
export interface ApiOperation { operationId?: string; parameters?: Array<{ name: string; in: string }> }
export type ApiPaths = Record<string, Record<string, ApiOperation>>;

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

function containerOf(service: string): string {
  const labels = [`project=${PROJECT}`, `service=${service}`, 'oneoff=False'].flatMap((label) => ['--filter', `label=com.docker.compose.${label}`]);
  const [found] = docker('ps', '-q', ...labels).split('\n').filter(Boolean);
  expect(found, `no running container of ${service} in ${PROJECT}`).toBeTruthy();
  return found;
}

/** The catalogue the running agent service loads, its drafting tools included, with the schemas its API does not show. */
const LOADED = 'from src.drafting.files import joined_catalogue; print(joined_catalogue().to_text())';
export const servedCatalogue = () => JSON.parse(docker('exec', containerOf('agents'), 'python', '-c', LOADED)) as Catalogue;

/** The digest of the gateway definition that the catalogue says it was generated from. */
export const definitionOfTools = () => (JSON.parse(docker('exec', containerOf('agents'), 'cat', `${TOOLS}/catalogue.json`)) as Catalogue).gateway_api;

/** The gateway definition those tools were generated from. */
export const toolDefinition = () =>
  JSON.parse(docker('exec', containerOf('agents'), 'cat', `${TOOLS}/gateway_api.json`)) as { source: { digest: string }; paths: ApiPaths };

/** What the running gateway says about itself. Its address is not open outside the stack. */
export const liveDefinition = () =>
  JSON.parse(docker('exec', containerOf('gateway'), 'wget', '-qO-', 'http://localhost:3000/docs/v1-json')) as { openapi: string; paths: ApiPaths };

/** Every place where the platform's answer is not what the tool's schema says. */
export function misfits(value: unknown, schema: Schema, at = 'answer'): string[] {
  const kind = kindOf(value);
  const fits = schema.type.includes(kind) || (kind === 'integer' && schema.type.includes('number'));
  if (!fits) return value === null || value === undefined ? [] : [`${at} is ${kind}, not ${schema.type.join('|')}`];
  if (schema.enum && value !== null && !schema.enum.includes(value)) return [`${at} is outside its list of values`];
  if (Array.isArray(value)) return value.flatMap((entry, i) => misfits(entry, schema.items!, `${at}[${i}]`));
  if (kind !== 'object') return [];
  const fields = value as Record<string, unknown>;
  return Object.entries(schema.properties ?? {}).flatMap(([name, child]) => (name in fields ? misfits(fields[name], child, `${at}.${name}`) : []));
}

function kindOf(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return 'array';
  return Number.isInteger(value) ? 'integer' : typeof value;
}

/** The changes a developer could make to a copy of the registry, as `edit(...)` in `inACopy`. */
const COPY = `
import json, pathlib, subprocess, sys
sys.path.insert(0, "/tmp/copy")
from src.tools.canonical import digest_of, file_text
MANIFESTS = pathlib.Path("src/tools/manifests")
DEFINITION = pathlib.Path("src/tools/gateway_api.json")
def registry(*arguments):
    done = subprocess.run([sys.executable, "-m", "src.tools", *arguments], capture_output=True, text=True)
    return {"code": done.returncode, "says": (done.stdout + done.stderr).strip()}
def manifest(name): return json.loads((MANIFESTS / f"{name}.json").read_text())
def write(content): (MANIFESTS / f"{content['id']}.json").write_text(json.dumps(content))
def remove(name): (MANIFESTS / f"{name}.json").unlink()
def definition(): return json.loads(DEFINITION.read_text())
def redefine(content):
    content.pop("digest")
    DEFINITION.write_text(file_text({**content, "digest": digest_of(content)}))
def say(value): print("SAID" + json.dumps(value))
assert registry("build")["code"] == 0
`;

/** Runs a script on a fresh copy of the registry of the running image, and returns what it `say`s. */
export function inACopy<T>(script: string): T {
  const image = docker('inspect', containerOf('agents'), '--format', '{{.Image}}').trim();
  const start = 'mkdir -p /tmp/copy/docs && cp -r /app/src /tmp/copy/ && cd /tmp/copy && cat > /tmp/script.py && python /tmp/script.py';
  const done = spawnSync('docker', ['run', '-i', '--rm', '--network', 'none', '--entrypoint', 'sh', image, '-c', start], { input: COPY + script, encoding: 'utf8' });
  const said = done.stdout.split('\n').find((line) => line.startsWith('SAID'));
  expect(said, `the registry said nothing: ${done.stderr}`).toBeTruthy();
  return JSON.parse(said!.slice(4)) as T;
}
