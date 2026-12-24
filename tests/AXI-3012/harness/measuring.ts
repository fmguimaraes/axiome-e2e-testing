import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The agent service's checkout, the checkout of its private case sets (`axiome-agents-evals/sets`) and a throwaway Postgres. */
const { AGENTS_SRC, EVALS_SETS, EVALS_DATABASE_URL } = process.env;
export const NO_TOOLS = 'set AGENTS_SRC, EVALS_SETS and EVALS_DATABASE_URL to run the measuring tools of the agent service';
export const HAS_TOOLS = Boolean(AGENTS_SRC && EVALS_SETS && EVALS_DATABASE_URL);

/** For what is measured on the sets of the service itself and on the set of these tests. */
export const NO_SERVICE = 'set AGENTS_SRC and EVALS_DATABASE_URL to run the measuring tools of the agent service';
export const HAS_SERVICE = Boolean(AGENTS_SRC && EVALS_DATABASE_URL);
const LIVE_RUNS = fileURLToPath(new URL('live_runs.py', import.meta.url));

interface CaseScore {
  case_id: string;
  agent: { unexpected_calls: unknown[] } | null;
  errors: { seeded_errors: Array<{ id: string; found: boolean }>; false_positives: Array<{ number: string }>; pending_review: Array<{ number: string }> } | null;
}
export interface Verdict { status: 'passed' | 'failed' | 'could_not_run'; reasons: string[] }
export interface Scorecard {
  suite: { id: string }; case_set: { sha256: string; cases: number }; metrics: Array<{ name: string; value: number | null }>;
  provenance: { code_version: string; model_id: string | null; prompt_versions: Record<string, string>; evidence: string };
  runs: Array<{ metrics: Array<{ name: string; value: number | null }>; cases: CaseScore[] }>; verdict: { passed: boolean; reasons: string[] };
}
export interface Gated extends Verdict { code: number; seconds: number; card: Scorecard | null; file: (name: string) => Buffer }

export const goldSet = (id: string) => join(EVALS_SETS!, id);
export const valueOf = (card: Scorecard, name: string) => card.metrics.find((metric) => metric.name === name)?.value;

/** A copy of the service that a test may break: nothing reaches the checkout. */
export class ServiceCopy {
  readonly at = mkdtempSync(join(tmpdir(), 'agents-'));

  constructor() {
    for (const part of ['src', 'evals', 'docs', 'pyproject.toml']) cpSync(join(AGENTS_SRC!, part), join(this.at, part), { recursive: true });
  }

  remove = () => rmSync(this.at, { recursive: true, force: true });
  path = (...parts: string[]) => join(this.at, ...parts);

  change(file: string, from: string | RegExp, to: string): void {
    const before = readFileSync(this.path(file), 'utf8');
    const after = before.replace(from, to);
    if (after === before) throw new Error(`${file} does not hold ${from}`);
    writeFileSync(this.path(file), after);
  }

  python(module: string, ...args: string[]) {
    return this.interpret('-m', module, ...args);
  }

  /** A program of these tests, run inside the copy. */
  script(file: string, ...args: string[]) {
    return this.interpret(file, ...args);
  }

  private interpret(...args: string[]) {
    const { status, stdout, stderr } = spawnSync(join(AGENTS_SRC!, '.venv/bin/python'), args, { cwd: this.at, encoding: 'utf8', env: { ...process.env, PYTHONPATH: this.at } });
    return { code: status ?? -1, stdout, stderr };
  }

  /** What the build runs for one suite. */
  gate(suite: string, set: string): Gated {
    return this.gated(suite, set, ['-m', 'src.evals.gate']);
  }

  /** Three live runs of a suite of the service, kept for the publication. The model is a recording; one run may lose some words. */
  liveRuns(suite: string, model: string, words = '', leftOutIn = 0): Gated {
    const kept = ['--include-held-out', '--history', 'evals/scorecards'];
    return this.gated(suite, this.path('evals/sets', suite), [LIVE_RUNS, model, words, String(leftOutIn)], kept);
  }

  private gated(suite: string, set: string, command: string[], options: string[] = []): Gated {
    const out = mkdtempSync(this.path('out-'));
    const start = Date.now();
    const { code, stderr } = this.interpret(...command, '--suite', `evals/suites/${suite}`, '--set-path', set, '--out', out, ...options);
    const file = (name: string) => readFileSync(join(out, name));
    if (!existsSync(join(out, 'gate.json'))) throw new Error(stderr);
    const verdict = JSON.parse(file('gate.json').toString()) as Verdict;
    const card = existsSync(join(out, 'scorecard.json')) ? (JSON.parse(file('scorecard.json').toString()) as Scorecard) : null;
    return { ...verdict, code, seconds: (Date.now() - start) / 1000, card, file };
  }

  /** The suites a change asks for: `full` when it asks for every one. */
  plan(changed: string[], versionsBefore: string): { full: boolean; suites: string[]; said: string } {
    writeFileSync(this.path('changed.txt'), `${changed.join('\n')}\n`);
    const { stdout, stderr } = this.python('src.evals.plan', '--changed-files', 'changed.txt', '--base-versions', versionsBefore);
    const suites = JSON.parse(/^suites=(.*)$/m.exec(stdout)![1]) as Array<{ id: string }>;
    return { full: /^full=true$/m.test(stdout), suites: suites.map(({ id }) => id), said: stdout + stderr };
  }

  /** Writes the answer to a request the gate had no recording for, as a person does by hand. */
  answer(name: string, content: object[]): void {
    writeFileSync(this.path('answer.json'), JSON.stringify({ content, stop_reason: 'end_turn', usage: null }));
    execFileSync(join(AGENTS_SRC!, '.venv/bin/python'), ['-m', 'src.evals.agent_runtime.record', name, 'answer.json', '--author', 'synthetic:end-to-end test'], { cwd: this.at });
  }

  forgetAnswers = (callSite: string) => rmSync(this.path('evals/recordings', callSite), { recursive: true });

  /** The model's answers of one call site, changed where `edit` gives something back. */
  editRecordings(callSite: string, edit: (content: Array<Record<string, unknown>>) => object[] | null, recordings = 'evals/recordings'): void {
    const folder = this.path(recordings, callSite);
    for (const name of readdirSync(folder)) {
      const recording = JSON.parse(readFileSync(join(folder, name), 'utf8')) as { response: { content: Array<Record<string, unknown>> } };
      const content = edit(recording.response.content);
      if (content) writeFileSync(join(folder, name), JSON.stringify({ ...recording, response: { ...recording.response, content } }));
    }
  }
}

export const isPdf = (data: Buffer) => data.subarray(0, 5).toString() === '%PDF-';
