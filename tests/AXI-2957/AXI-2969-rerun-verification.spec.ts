import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { BACK_ROOT, missingRepos } from '../AXI-1687/harness/sibling-repos';

/**
 * AXI-2969 (epic AXI-2957 — External Image Execution, area J; FR84..FR88,
 * NFR4, NFR5, EC18, EC19, AC24, AC25).
 *
 * Offline throughout, the AXI-2961/AXI-2959 shell-out pattern: Jest
 * (axiome-back) and pytest (axiome-bio-compute) are invoked and their exit
 * codes/pass counts asserted; no browser page, HTTP server, database or LLM
 * provider is reached. `E2E_LIVE_LLM` is never set.
 *
 * Scenario doc: manual-e2e/AXI-2957-External-Image-Execution.md §AXI-2969,
 * rows 1-8 (row 9, the provenance-inspector UI, is `manual` — no running
 * demo stack with a completed `ext.*` run was reachable here).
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
  'src/api/rerun_comparisons.py',
);

function jest(testFile: string, name?: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, CI: '1' };
  delete env.E2E_LIVE_LLM;
  const args = ['jest', testFile, '--silent'];
  if (name) args.push('-t', name);
  return spawnSync('npx', args, { cwd: BACK_ROOT, encoding: 'utf8', env, timeout: 5 * 60_000 });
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

test.describe('AXI-2969 (back) — reproducibility verdict decision + orchestration', () => {
  test.beforeEach(() => {
    const missing = missingRepos(['back']);
    test.skip(missing.length > 0, `sibling checkout(s) not found: ${missing.join(', ')}`);
  });

  test('1/2/3/4/5/6 — firstDifferingFactor + computeRerunVerdict (VERIFIED_EXACT/TOLERANCE/MISMATCH/NOT_COMPARABLE) @SI-017 @SI-012', () => {
    // Review round 1 (B1/A5): +3 — UT-RULES-2969-15 (null contentHash ->
    // NOT_COMPARABLE) and the two B1 regression cases (16/17).
    expectJestRan(jest('apps/organization-service/src/rule-runs/rerun/rerun-verdict.spec.ts'), 17);
  });

  test('sanitizedInputHashes/inputHashesEqual helpers @SI-017', () => {
    expectJestRan(jest('apps/organization-service/src/rule-runs/rerun/input-hashes.spec.ts'), 7);
  });

  test('7 — RerunVerdictService persists the verdict and flags a MISMATCHed version exactly once (FR88) @SI-017 @SI-016', () => {
    // Review round 1 (A5): +1 — UT-RULES-2969-28 (null contentHash on either
    // side -> NOT_COMPARABLE, never MISMATCH).
    expectJestRan(jest('apps/organization-service/src/rule-runs/rerun/rerun-verdict.service.spec.ts'), 7);
  });

  test('1 — reExecuteFromRecord/buildReplayRequest admit ext.* operations (FR84, FR85, AC24) @SI-002', () => {
    expectJestRan(jest('apps/organization-service/src/rule-runs/run-scope-cohort.linker.spec.ts'), 13);
  });
});

test.describe('AXI-2969 (bio-compute) — /v1/rerun-comparisons measurement (FR87)', () => {
  test.beforeEach(() => {
    test.skip(!BIO_ROOT, 'axiome-bio-compute checkout not found (set AXIOME_BIO_COMPUTE_ROOT)');
  });

  test('8 — positional numeric deviation, column-set/row-count refusal, zero-denominator skip, review round 1 (B1) within_tolerance @SI-020', () => {
    // Review round 1 (B1): +5 — UT-BC-API-2969-08..12 (the elementwise
    // allclose within_tolerance fix, including the large-magnitude/small-
    // relative-deviation regression fixture).
    expectPytestRan(pytest(['tests/test_api/test_rerun_comparisons.py']), 12);
  });
});
