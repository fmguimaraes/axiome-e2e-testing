import { spawnSync } from 'node:child_process';
import { test, expect } from '@playwright/test';
import { BACK_ROOT, missingRepos } from '../AXI-1687/harness/sibling-repos';

/**
 * AXI-2959 (epic AXI-2957 — External Image Execution, area A2; FR6, FR8, FR9,
 * NFR7, NFR8, EC5, EC6, AC3, AC4).
 *
 * Offline throughout, the AXI-1687 W5-step-3 pattern already used by
 * `AXI-2961-output-content-hash.spec.ts`: Jest (axiome-back) is shelled out to
 * and its exit code/pass count asserted; no browser page, HTTP server,
 * database or bio-compute process is reached. There is no `GET` job/run-status
 * route to externally observe `QUEUED`->`RUNNING` (the same gap
 * `AXI-2958-durable-jobs.spec.ts` names for bio-compute's own cancel/deadline),
 * and standing up gateway + organization-service + bio-compute + Postgres +
 * RabbitMQ for a true live run was out of scope for this session — see the
 * story's handoff report.
 *
 * Scenario doc: manual-e2e/AXI-2957-External-Image-Execution.md section
 * AXI-2959, scenarios 1-5 and 9 below; scenarios 6-8 are `manual` for the
 * stated reasons.
 *
 * Resumed round (2026-12-10): scenario 9 covers FR6's second clause (an
 * `ext.*` run's owning-organisation `external_operation:run` holder may
 * cancel it too), wired once AXI-2963/C2 landed on `main`.
 */
test.use({ storageState: { cookies: [], origins: [] } });

function jest(name: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, CI: '1' };
  delete env.E2E_LIVE_LLM;
  return spawnSync(
    'npx',
    ['jest', 'apps/organization-service/src/rule-runs/rule-runs.service.spec.ts', '--silent', '-t', name],
    { cwd: BACK_ROOT, encoding: 'utf8', env, timeout: 5 * 60_000 },
  );
}

function jestFile(file: string, name?: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, CI: '1' };
  delete env.E2E_LIVE_LLM;
  const args = ['jest', file, '--silent'];
  if (name) args.push('-t', name);
  return spawnSync('npx', args, { cwd: BACK_ROOT, encoding: 'utf8', env, timeout: 5 * 60_000 });
}

/** A `-t`/`-k` filter that matches nothing exits 0 with "0 total" — refuse that. */
function expectJestRan(r: ReturnType<typeof jest>, atLeast: number) {
  expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
  const m = /Tests:[^\n]*?(\d+) passed/.exec(r.stderr);
  expect(r.stderr, 'no failed test').not.toMatch(/Tests:[^\n]*\d+ failed/);
  expect(Number(m?.[1] ?? 0), r.stderr).toBeGreaterThanOrEqual(atLeast);
}

test.describe('AXI-2959 (back) — rule-run cancel route, timeout sweep, terminal-callback guard', () => {
  test.beforeEach(() => {
    const missing = missingRepos(['back']);
    test.skip(missing.length > 0, `sibling checkout(s) not found: ${missing.join(', ')}`);
  });

  test('1 - the launcher cancels their own never-dispatched QUEUED run, no bio-compute call (FR6, AC3) @SI-017 @SI-002', () => {
    expectJestRan(jest('UT-RULES-2959-001'), 1);
  });

  test('2 - the launcher cancels their own dispatched RUNNING run with a fresh job token (FR6, NFR8, AC3) @SI-017', () => {
    expectJestRan(jest('UT-RULES-2959-002'), 1);
  });

  test('3 - a second cancel on an already-CANCELED run is a no-op (AC3, AC4) @SI-017', () => {
    expectJestRan(jest('UT-RULES-2959-003'), 1);
  });

  test('4 - a non-launcher, non-admin caller is refused cancelling someone else\'s run (FR6) @SI-017', () => {
    expectJestRan(jest('UT-RULES-2959-004|UT-RULES-2959-005'), 2);
  });

  test('5 - EC5: a late callback after cancel/success-race changes nothing @SI-017', () => {
    expectJestRan(jest('UT-RULES-2959-006|UT-RULES-2959-007'), 2);
  });

  test('the gateway route forwards only the verified caller identity, never a client-sent flag @SI-010', () => {
    expectJestRan(jestFile('apps/gateway/src/proxy/rule-runs.controller.spec.ts', 'UT-GW-2959'), 3);
  });

  test('the sweep scheduler + failTimedOutRuns (scenarios 6-7 coverage, manual in the e2e doc) @SI-017', () => {
    expectJestRan(
      jestFile(
        'apps/organization-service/src/rule-runs/rule-run-timeout-sweep.scheduler.spec.ts',
      ),
      2,
    );
    expectJestRan(jest('UT-RULES-2959-010|UT-RULES-2959-011|UT-RULES-2959-012|UT-RULES-2959-013'), 4);
  });

  test('8 - handleCallback already ignores a terminal run at the service level (FR9, AC4) @SI-017', () => {
    expectJestRan(jest('UT-RULES-2959-014'), 1);
  });

  test('BioComputeClientService.cancelJob - fresh-token POST, typed 404, opaque 5xx (FR6, NFR8) @SI-017', () => {
    expectJestRan(
      jestFile('apps/organization-service/src/ingestions/bio-compute-client.service.spec.ts', 'UT-RULES-2959-02'),
      3,
    );
  });

  test('9 - FR6 second clause: a holder of external_operation:run in the owning org may cancel an ext.* run; the SAME caller is refused on a built-in run (FR6, AC3) @SI-017', () => {
    expectJestRan(
      jest(
        'UT-RULES-2959-032|UT-RULES-2959-033|UT-RULES-2959-034|UT-RULES-2959-035|UT-RULES-2959-036',
      ),
      5,
    );
  });

  test('ExternalOperationCallerFactResolver resolves the ext.* caller facts the cancel route needs, server-side (FR6) @SI-017', () => {
    expectJestRan(
      jestFile(
        'apps/organization-service/src/external-operations/external-operation-caller-fact-resolver.spec.ts',
      ),
      6,
    );
  });
});
