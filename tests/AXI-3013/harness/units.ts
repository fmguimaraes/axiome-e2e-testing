import { expect, type APIRequestContext, type APIRequest } from '@playwright/test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture } from './reports';
import { unzip } from './zip';

/** The report units asked directly over HTTP, as the organisation service asks them. */
export class Units {
  private constructor(private readonly api: APIRequestContext) {}

  static async at(playwright: { request: APIRequest }, address: string, key: string): Promise<Units> {
    return new Units(await playwright.request.newContext({ baseURL: address, extraHTTPHeaders: { 'X-Unit-Host-Key': key } }));
  }

  async readDocument(name: string): Promise<{ key: string; document: object }> {
    const headers = { 'X-Source-File': name, 'Content-Type': 'application/octet-stream' };
    const answer = await this.api.post('/units/ingestion/report', { data: fixture(name), headers });
    expect(answer.ok(), await answer.text()).toBe(true);
    return { key: name, document: ((await answer.json()) as { document: object }).document };
  }

  async readTables(name: string): Promise<object[]> {
    const form = new FormData();
    form.set('options', JSON.stringify({}));
    for (const [path, data] of Object.entries(unzip(fixture(name))))
      if (!path.startsWith('l_')) form.append('files', new File([new Uint8Array(data)], path));
    const answer = await this.api.post('/units/ingestion/delivery', { multipart: form, timeout: 60_000 });
    expect(answer.ok(), await answer.text()).toBe(true);
    return ((await answer.json()) as { tables: object[] }).tables;
  }

  async verify<T>(documents: object[], tables: object[]): Promise<T> {
    const answer = await this.api.post('/units/verifier/verify', { data: { documents, tables, conventions: {} } });
    expect(answer.ok(), await answer.text()).toBe(true);
    return (await answer.json()) as T;
  }

  isUp = async () => (await this.api.get('/healthz').catch(() => null))?.ok() ?? false;
  close = () => this.api.dispose();
}

/** All that `docker/unit-host.Dockerfile` installs, and what runs the tests. No model library. */
const LIBRARIES = ['fastapi', 'uvicorn[standard]', 'defusedxml', 'pdfminer-six', 'pydantic', 'reportlab', 'pytest'];

/** Every file of the repository, so that a new folder is copied too. What git ignores, such as settings, stays behind. */
function filesOf(source: string): string[] {
  const { status, stdout, stderr } = spawnSync('git', ['-C', source, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (status !== 0) throw new Error(`git ls-files in ${source}: ${stderr}`);
  return stdout.split('\0').filter(Boolean);
}

/** The code of the units in an environment of their own, made for one test. */
export class UnitsAlone {
  private readonly at = mkdtempSync(join(tmpdir(), 'units-'));
  private host: ChildProcess | null = null;

  constructor(source: string) {
    for (const file of filesOf(source)) cpSync(join(source, file), join(this.at, file));
    this.must('uv', 'export', '--frozen', '--no-hashes', '--output-file', 'locked.txt');
    this.must('uv', 'venv');
    this.must('uv', 'pip', 'install', '--constraint', 'locked.txt', ...LIBRARIES);
  }

  private get env(): NodeJS.ProcessEnv {
    return { PATH: process.env.PATH, HOME: process.env.HOME, VIRTUAL_ENV: join(this.at, '.venv'), PYTHONPATH: this.at };
  }

  private must(command: string, ...args: string[]): void {
    const { status, stderr } = spawnSync(command, args, { cwd: this.at, env: this.env, encoding: 'utf8' });
    if (status !== 0) throw new Error(`${command} ${args[0]}: ${stderr}`);
  }

  python(...args: string[]) {
    const { status, stdout, stderr } = spawnSync(join(this.at, '.venv/bin/python'), args, { cwd: this.at, env: this.env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return { code: status, said: stdout + stderr };
  }

  serve(port: number, key: string): void {
    const command = ['-m', 'uvicorn', '--factory', 'src.unit_host.app:create_app', '--host', '127.0.0.1', '--port', String(port)];
    this.host = spawn(join(this.at, '.venv/bin/python'), command, { cwd: this.at, env: { ...this.env, AGENTS_UNIT_HOST_KEY: key }, stdio: 'ignore' });
  }

  remove(): void {
    this.host?.kill();
    rmSync(this.at, { recursive: true, force: true });
  }
}
