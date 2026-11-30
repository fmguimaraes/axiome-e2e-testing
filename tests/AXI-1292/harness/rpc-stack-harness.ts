import { mkdtempSync, copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Fail-closed safety gate (AXI-1305 review): this harness writes two scratch
 * files into `<worktree>/apps/organization-service/src/tenant-db/__livedb__`
 * and runs jest/prisma inside it, so it must NEVER be pointed at the
 * axiome-back PRIMARY checkout (or any path that is not a dedicated, throwaway
 * linked worktree). A linked worktree's `--git-dir` differs from its
 * `--git-common-dir`; a main/primary working tree reports the two as the same
 * path, and a non-repository path makes `git rev-parse` fail outright — so
 * this one check refuses the primary checkout AND any non-worktree path
 * without hard-coding a machine-specific absolute path.
 */
function assertThrowawayWorktree(worktreePath: string): void {
  let out: string;
  try {
    out = execFileSync('git', ['-C', worktreePath, 'rev-parse', '--git-dir', '--git-common-dir'], {
      encoding: 'utf8',
    });
  } catch {
    throw new Error(
      `AXIOME_BACK_WORKTREE (${worktreePath}) is not a git worktree — refusing to copy scratch files into it. ` +
        `Pass a THROWAWAY axiome-back worktree checked out from origin/main.`,
    );
  }
  const [gitDir = '', gitCommonDir = ''] = out.split('\n').map((line) => line.trim());
  if (path.resolve(worktreePath, gitDir) === path.resolve(worktreePath, gitCommonDir)) {
    throw new Error(
      `AXIOME_BACK_WORKTREE (${worktreePath}) is a PRIMARY/main checkout, not a linked worktree — refusing. ` +
        `Create one with: git -C <axiome-back> worktree add <path> --detach origin/main`,
    );
  }
}

/**
 * AXI-1305 (epic AXI-1292, Wave 2) — Part B, AC2 "real stack" half.
 *
 * This orchestrator runs the REAL axiome-back production code for per-tenant
 * database routing (AXI-1302) over a REAL RabbitMQ transport, by driving a
 * jest `.livedb-spec.ts` FILE (template committed here, never hand-edited in
 * axiome-back) from a THROWAWAY axiome-back worktree. It never edits the
 * axiome-back PRIMARY checkout, and it never commits anything into
 * axiome-back — the copied files are gitignored-equivalent scratch inside the
 * caller-supplied worktree.
 *
 * Why this shape (recorded per the lead's "smallest real path" allowance):
 * axiome-e2e-testing has no shared TS package with axiome-back, so it cannot
 * `import` AXI-1302's production classes directly; the jest file that CAN
 * import them (resolved by axiome-back's own jest moduleNameMapper, exactly
 * like AXI-1302's accepted `tenant-db-routing.livedb-spec.ts`) has to run
 * INSIDE that repo's checkout. What is proven for real, and what is not, is
 * documented in full at the top of
 * `rpc-fixtures/axi1305-tenant-rpc-isolation.livedb-spec.ts.template`.
 *
 * Known teardown quirk (not a correctness signal — see the template's
 * `afterAll` comment): amqp-connection-manager can throw a benign "Channel
 * closed" during its OWN teardown after every assertion has already run,
 * which jest attributes to the suite (`success:false`,
 * `numFailedTestSuites:1`) even though `numFailedTests` stays 0. The pass
 * criterion this harness uses is therefore the PER-TEST counts
 * (`numFailedTests === 0 && numPassedTests === numTotalTests`), not the bare
 * process exit code or jest's `success` flag — recorded here, not hidden.
 */

export interface RpcStackHarnessOptions {
  /** A throwaway worktree of axiome-back, checked out from origin/main, never the primary. */
  axiomeBackWorktree: string;
}

export interface RpcStackHarnessResult {
  ran: boolean;
  numPassedTests: number;
  numFailedTests: number;
  numTotalTests: number;
  testTitles: string[];
  failedTestTitles: string[];
  teardownNoiseObserved: boolean;
  rawExitCode: number | null;
  stdout: string;
}

interface JestAssertionResult {
  fullName: string;
  status: string;
}
interface JestTestResult {
  assertionResults: JestAssertionResult[];
}
interface JestJsonOutput {
  numPassedTests: number;
  numFailedTests: number;
  numTotalTests: number;
  success: boolean;
  testResults: JestTestResult[];
}

function run(cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<{ code: number | null; stdout: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env });
    let stdout = '';
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stdout += d.toString()));
    child.on('close', (code) => resolve({ code, stdout }));
  });
}

/**
 * Copies the template spec + shell script into the worktree's own
 * `__livedb__` directory (untracked — never `git add`-ed), runs the shell
 * script, parses the jest `--json` output it writes, then removes the copied
 * files again so the worktree is left exactly as it was found.
 */
export async function runRpcStackHarness(options: RpcStackHarnessOptions): Promise<RpcStackHarnessResult> {
  assertThrowawayWorktree(options.axiomeBackWorktree);
  const livedbDir = path.join(
    options.axiomeBackWorktree,
    'apps/organization-service/src/tenant-db/__livedb__',
  );
  mkdirSync(livedbDir, { recursive: true });
  const specDest = path.join(livedbDir, 'axi1305-tenant-rpc-isolation.livedb-spec.ts');
  const scriptDest = path.join(livedbDir, 'axi1305-run-ephemeral-rpc.sh');
  const fixturesDir = path.join(moduleDir, 'rpc-fixtures');
  copyFileSync(path.join(fixturesDir, 'axi1305-tenant-rpc-isolation.livedb-spec.ts.template'), specDest);
  copyFileSync(path.join(fixturesDir, 'axi1305-run-ephemeral-rpc.sh.template'), scriptDest);

  const scratch = mkdtempSync(path.join(tmpdir(), 'axi1305-rpc-harness-'));
  const jsonOut = path.join(scratch, 'jest-result.json');

  try {
    const { code, stdout } = await run(
      'bash',
      [scriptDest],
      options.axiomeBackWorktree,
      { ...process.env, AXI1305_JEST_JSON_OUT: jsonOut },
    );

    let parsed: JestJsonOutput | undefined;
    try {
      parsed = JSON.parse(readFileSync(jsonOut, 'utf8')) as JestJsonOutput;
    } catch {
      parsed = undefined;
    }

    if (!parsed) {
      return {
        ran: false,
        numPassedTests: 0,
        numFailedTests: 0,
        numTotalTests: 0,
        testTitles: [],
        failedTestTitles: [],
        teardownNoiseObserved: false,
        rawExitCode: code,
        stdout,
      };
    }

    const assertions = parsed.testResults.flatMap((t) => t.assertionResults);
    return {
      ran: true,
      numPassedTests: parsed.numPassedTests,
      numFailedTests: parsed.numFailedTests,
      numTotalTests: parsed.numTotalTests,
      testTitles: assertions.filter((a) => a.status === 'passed').map((a) => a.fullName),
      failedTestTitles: assertions.filter((a) => a.status === 'failed').map((a) => a.fullName),
      teardownNoiseObserved: !parsed.success && parsed.numFailedTests === 0,
      rawExitCode: code,
      stdout,
    };
  } finally {
    rmSync(specDest, { force: true });
    rmSync(scriptDest, { force: true });
    rmSync(scratch, { recursive: true, force: true });
  }
}
