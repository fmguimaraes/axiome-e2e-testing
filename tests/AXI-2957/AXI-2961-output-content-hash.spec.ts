import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { BACK_ROOT, missingRepos } from '../AXI-1687/harness/sibling-repos';

/**
 * AXI-2961 (epic AXI-2957 — External Image Execution, area B2; FR13, FR14, EC20, AC6).
 *
 * Offline throughout, the AXI-1687 W5-step-3 pattern: Jest (axiome-back) and pytest
 * (axiome-bio-compute) are shelled out to and their exit codes/pass counts asserted;
 * no browser page, HTTP server, database or LLM provider is reached. `E2E_LIVE_LLM`
 * is never set.
 *
 * Scenario doc: manual-e2e/AXI-2957-External-Image-Execution.md §B2, B2-1 to B2-3, B2-5
 * (B2-4 is `manual`, covered by UT-RULES-2961-02 and UT-BC-API-2961-17/18 instead).
 *
 * Round-1 review bounce: the hash used to cover `bundle.metrics`/`summaryJson`
 * only — never the run's output TABLES. B2-5 below exercises the fix
 * (UT-BC-API-2961-20..24, `src/api/jobs.py`'s `_output_tables_for_hash`,
 * wired through `axiome_sdk.canonical` per AXI-2964/D).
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
  'src/callbacks/canonical_output.py',
);

function jest(name: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, CI: '1' };
  delete env.E2E_LIVE_LLM;
  return spawnSync(
    'npx',
    ['jest', 'apps/organization-service/src/rule-runs/rule-runs.service.spec.ts', '--silent', '-t', name],
    { cwd: BACK_ROOT, encoding: 'utf8', env, timeout: 5 * 60_000 },
  );
}

function pytest(args: string[]) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.E2E_LIVE_LLM;
  return spawnSync('uv', ['run', '--all-extras', 'pytest', ...args, '-q'], {
    cwd: BIO_ROOT,
    encoding: 'utf8',
    env,
    timeout: 5 * 60_000,
  });
}

/** A `-t`/`-k` filter that matches nothing exits 0 with "0 total" — refuse that. */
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

test.describe('AXI-2961 (back) — RuleRun.contentHash is persisted from the callback', () => {
  test.beforeEach(() => {
    const missing = missingRepos(['back']);
    test.skip(missing.length > 0, `sibling checkout(s) not found: ${missing.join(', ')}`);
  });

  test('B2-1 — a SUCCEEDED callback persists a 64-char contentHash (FR13, AC6) @SI-017 @SI-002', () => {
    expectJestRan(jest('UT-RULES-2961-01'), 1);
  });

  test('B2-4-adjacent — EC2: a callback omitting contentHash leaves the column untouched @SI-017', () => {
    expectJestRan(jest('UT-RULES-2961-02'), 1);
  });
});

test.describe('AXI-2961 (bio-compute) — the canonical-output hash itself (FR14, EC20, AC6)', () => {
  test.beforeEach(() => {
    test.skip(!BIO_ROOT, 'axiome-bio-compute checkout not found (set AXIOME_BIO_COMPUTE_ROOT)');
  });

  test('B2-1/B2-3 — SUCCEEDED fills the hash, FAILED never does @SI-020', () => {
    expectPytestRan(
      pytest(['tests/test_callbacks.py', '-k', 'TestFillContentHash']),
      7,
    );
  });

  test('B2-2 — AC6: the same canonical output hashes identically across two computations @SI-020', () => {
    expectPytestRan(
      pytest(['tests/test_canonical_output.py', '-k', 'test_same_inputs_give_same_hash']),
      1,
    );
  });

  test('EC20 — NaN and signed-zero canonicalisation @SI-020', () => {
    expectPytestRan(pytest(['tests/test_canonical_output.py']), 12);
  });

  test('B2-5 — the hash covers the output TABLE, not just metrics (round-1 bounce fix, FR13, FR14) @SI-020', () => {
    expectPytestRan(pytest(['tests/test_jobs.py', '-k', '2961']), 5);
  });

  test('B2-5-adjacent — axiome_sdk.canonical golden vectors stay pinned (AXI-2964/D, vendored) @SI-020', () => {
    expectPytestRan(pytest(['tests/test_sdk/test_canonical.py']), 17);
  });
});
