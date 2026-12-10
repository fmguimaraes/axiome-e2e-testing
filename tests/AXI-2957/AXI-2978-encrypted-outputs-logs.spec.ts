import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { BACK_ROOT, missingRepos } from '../AXI-1687/harness/sibling-repos';

/**
 * AXI-2978 (epic AXI-2957 — External Image Execution, area H2; FR70, FR71,
 * FR72, FR73, FR74, FR113, FR114, NFR11, EC14, AC21, AC22, AC41).
 *
 * Offline throughout, the AXI-2961/AXI-2969 shell-out pattern: Jest
 * (axiome-back) and pytest (axiome-bio-compute) are invoked and their exit
 * codes/pass counts asserted; no browser page, HTTP server, database or LLM
 * provider is reached. `E2E_LIVE_LLM` is never set.
 *
 * This story's own HTTP surface (`/v1/query`, `/v1/key-uniqueness`,
 * `/v1/cells/melt`, `/v1/cells/pivot`, all on `axiome-bio-compute`) is NOT
 * driven live here: the running demo stack serves `origin/main`, which does
 * not yet carry this branch's code, so a live request against it would
 * exercise the OLD behaviour and falsely pass. The shell-out below runs the
 * REAL new code (this worktree's own checkout) through the real test
 * runner instead of a mocked Playwright assertion — the AXI-2961/AXI-2969
 * precedent for a story whose behaviour is not yet deployed to a reachable
 * stack.
 *
 * FR71 (the ephemeral job-volume `dmcrypt` encryption) is NOT exercised
 * here at all, including via shell-out: `DmCryptJobVolumeManager` calls
 * `losetup`/`cryptsetup`/`mkfs.ext4`/`mount`, none of which this sandboxed
 * test-runner container can run (no loop-device/CAP_SYS_ADMIN access) —
 * `manual`, covered by `tests/test_worker/test_job_volume.py` (10 cases,
 * including the EC14 key-withdrawn-mid-teardown case) and the 3
 * `TestJobVolumeFr71` cases in `tests/test_worker/test_run_loop.py`.
 *
 * Scenario doc: manual-e2e/AXI-2957-External-Image-Execution.md §AXI-2978.
 */
test.use({ storageState: { cookies: [], origins: [] } });

function resolveSibling(envName: string, dirName: string, marker: string): string | undefined {
  const fromEnv = process.env[envName];
  if (fromEnv) {
    if (!existsSync(path.join(fromEnv, marker))) {
      throw new Error(`${envName}=${fromEnv} does not look like ${dirName} (missing ${marker})`);
    }
    return fromEnv;
  }
  const parent = path.dirname(BACK_ROOT ?? '');
  const suffix = path.basename(BACK_ROOT ?? '').replace(/^axiome-back/, '');
  return [path.join(parent, `${dirName}${suffix}`), path.join(parent, dirName)].find((c) =>
    existsSync(path.join(c, marker)),
  );
}

const BIO_ROOT = resolveSibling(
  'AXIOME_BIO_COMPUTE_ROOT',
  'axiome-bio-compute',
  'src/io/job_output_io.py',
);

function jest(testFile: string, name?: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, CI: '1' };
  delete env.E2E_LIVE_LLM;
  const args = ['jest', testFile, '--silent', '--maxWorkers=2'];
  if (name) args.push('-t', name);
  return spawnSync('npx', args, { cwd: BACK_ROOT, encoding: 'utf8', env, timeout: 5 * 60_000 });
}

function pytest(args: string[]) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.E2E_LIVE_LLM;
  const venvPython = BIO_ROOT ? path.join(BIO_ROOT, '.venv', 'bin', 'python') : 'python3';
  const pythonBin = BIO_ROOT && existsSync(venvPython) ? venvPython : 'python3';
  return spawnSync(pythonBin, ['-m', 'pytest', ...args, '-q'], {
    cwd: BIO_ROOT,
    encoding: 'utf8',
    env,
    timeout: 5 * 60_000,
  });
}

function expectJestRan(r: ReturnType<typeof jest>, atLeast: number) {
  expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
  const m = /Tests:[^\n]*?(\d+) passed/.exec(r.stderr);
  expect(r.stderr, 'no failed test').not.toMatch(/Tests:[^\n]*\d+ failed/);
  expect(Number(m?.[1] ?? 0), r.stderr).toBeGreaterThanOrEqual(atLeast);
}

function expectPytestRan(r: ReturnType<typeof pytest>, atLeast: number) {
  expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
  const m = /(\d+) passed/.exec(r.stdout);
  expect(Number(m?.[1] ?? 0), r.stdout).toBeGreaterThanOrEqual(atLeast);
}

test.describe('AXI-2978 (bio-compute) — FR113/FR114 reader chokepoint on the job-output HTTP endpoints', () => {
  test.beforeEach(() => {
    test.skip(!BIO_ROOT, 'axiome-bio-compute checkout not found (set AXIOME_BIO_COMPUTE_ROOT)');
  });

  test('1 — /v1/query decrypts an AXEN object before DuckDB, passes plaintext through unchanged, and refuses CLIENT_KEY_UNAVAILABLE naming the key ref (FR113, FR114, AC41) @SI-079', () => {
    expectPytestRan(pytest(['tests/test_api/test_query_client_key.py']), 4);
  });

  test('2 — /v1/cells/melt decrypts input, /v1/cells/pivot uploads ciphertext under a configured key and plaintext otherwise (FR113, FR114, NFR11) @SI-079', () => {
    expectPytestRan(pytest(['tests/test_api/test_cell_storage_client_key.py']), 5);
  });

  test('3 — /v1/key-uniqueness decrypts before checking uniqueness and refuses CLIENT_KEY_UNAVAILABLE with no key available (FR113, FR114) @SI-079', () => {
    expectPytestRan(pytest(['tests/test_api/test_key_uniqueness_client_key.py']), 2);
  });
});

test.describe('AXI-2978 (bio-compute) — FR70/FR72 worker stage-out re-verification + F2 review advisories', () => {
  test.beforeEach(() => {
    test.skip(!BIO_ROOT, 'axiome-bio-compute checkout not found (set AXIOME_BIO_COMPUTE_ROOT)');
  });

  test('4 — the worker provisions the job volume before stage-in and destroys it after a success, a provisioning failure, or a key withdrawn mid-run (FR71, EC14) @SI-021', () => {
    expectPytestRan(pytest(['tests/test_worker/test_run_loop.py', '-k', 'JobVolumeFr71']), 3);
  });

  test('5 — F2 advisory: SubprocessDockerRunner bounds captured log memory at read time via a capped, fully-drained stream, never buffering an unbounded container output before the cap applies @SI-021', () => {
    expectPytestRan(pytest(['tests/test_worker/test_docker_runner.py']), 16);
  });

  test('6 — F2 advisory: the dead-letter sweeper acks only after a successful DB write (nack+requeue on failure) and never fails a job under a still-live lease @SI-040', () => {
    expectPytestRan(pytest(['tests/test_dead_letter_consumer.py']), 9);
  });

  test('7 — FR70/FR72 (pre-existing F1/F2 coverage, re-verified by this story): stage_out envelope-encrypts outputs and client logs under the resolved client key @SI-079', () => {
    expectPytestRan(pytest(['tests/test_worker/test_staging.py']), 1);
  });
});

test.describe('AXI-2978 (back) — FR113 backend clause: audit-report CSV export reads through the SAME chokepoint', () => {
  test.beforeEach(() => {
    const missing = missingRepos(['back']);
    test.skip(missing.length > 0, `sibling checkout(s) not found: ${missing.join(', ')}`);
  });

  test('8 — PrismaAuditRunResultPort resolves the result parquet\'s client_key_reference and threads it into bio-compute\'s /v1/query (FR113) @SI-078', () => {
    expectJestRan(
      jest('apps/organization-service/src/provenance/audit-report/audit-run-result.prisma-adapter.spec.ts'),
      7,
    );
  });

  test('9 — bio-compute-client.service maps CLIENT_KEY_UNAVAILABLE/ENVELOPE_INVALID to typed exceptions, never a scrubbed 500, and checkKeyUniqueness reuses the same mapper (FR114, AC41) @SI-078', () => {
    expectJestRan(jest('apps/organization-service/src/ingestions/bio-compute-client.service.spec.ts'), 19);
  });

  test('10 — S3Service.resolveClientKeyReference reuses the existing encryptionContext resolution, byte-identical for a non-client-key org (NFR11, NFR30) @SI-078', () => {
    expectJestRan(jest('apps/organization-service/src/datasets/s3.service.spec.ts'), 1);
  });
});
