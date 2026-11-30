import { test, expect } from '@playwright/test';
import { runRpcStackHarness, type RpcStackHarnessResult } from './harness/rpc-stack-harness';

/**
 * AXI-1305 (epic AXI-1292, Wave 2) — Part B, AC2 "real stack" half (FR20,
 * AC2, AC10, NFR6 — @SI-042). manual-e2e/AXI-1292-Tenant-Segregation-Phase-2.md.
 *
 * Drives AXI-1302's REAL production routing code (interceptor, routing
 * service, resolver, credential adapter, `create-local-tenant.sh`) over a
 * REAL ephemeral Postgres AND a REAL ephemeral RabbitMQ broker, through a
 * REAL NestJS microservice — never the demo/shared stack, never the gateway's
 * own HTTP/JWT layer (see `harness/rpc-fixtures/*.template` for exactly what
 * is and is not exercised, and why).
 *
 * Opt-in, same shape as AXI-1156/Part A: skips unless `RUN_TENANT_HARNESS_RPC=1`
 * AND `AXIOME_BACK_WORKTREE` point at a THROWAWAY axiome-back worktree
 * checked out from origin/main (never the primary checkout — this harness
 * writes two scratch files into that worktree's own `__livedb__` directory
 * and removes them again; it never touches anything under version control).
 * Needs `docker` on PATH (starts and removes its own Postgres + RabbitMQ
 * containers) and the worktree's own `node_modules` installed/symlinked.
 */

const RUN = process.env.RUN_TENANT_HARNESS_RPC === '1';
test.skip(!RUN, 'opt-in: set RUN_TENANT_HARNESS_RPC=1 and AXIOME_BACK_WORKTREE (a throwaway axiome-back worktree off origin/main)');

test.describe.configure({ mode: 'serial', timeout: 240_000 });

let result: RpcStackHarnessResult;

test.beforeAll(async () => {
  const axiomeBackWorktree = process.env.AXIOME_BACK_WORKTREE;
  if (!axiomeBackWorktree) {
    throw new Error('RUN_TENANT_HARNESS_RPC=1 requires AXIOME_BACK_WORKTREE to be set');
  }
  result = await runRpcStackHarness({ axiomeBackWorktree });
});

test('AC2 (AXI-1305.B1) — the real-RMQ harness ran to completion and wrote a parseable jest result', async () => {
  expect(result.ran, result.stdout.slice(-4000)).toBe(true);
});

test('AC2 (AXI-1305.B2) — every real-stack assertion passed (6/6: isolation A, isolation B, refusal, transition rule, no credential crossing, AC10 unreachable-DB refusal)', async () => {
  expect(result.failedTestTitles, JSON.stringify(result.failedTestTitles)).toEqual([]);
  expect(result.numFailedTests).toBe(0);
  expect(result.numPassedTests).toBe(result.numTotalTests);
  expect(result.numTotalTests).toBe(6);
});

test('AC2 (AXI-1305.B3) — a benign post-assertion teardown race, if it occurred, is recorded and does not count as a test failure', async () => {
  // Documents the known amqp-connection-manager teardown quirk (see the
  // harness module header) rather than silently absorbing it: this
  // assertion is informational, never a pass/fail gate on its own, because
  // B2 above already proves every real assertion's outcome independently of
  // whether this quirk fired on this particular run.
  expect(typeof result.teardownNoiseObserved).toBe('boolean');
});
