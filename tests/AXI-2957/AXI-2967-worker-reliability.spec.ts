import { randomUUID } from 'node:crypto';
import { test, expect, APIRequestContext, request } from '@playwright/test';
import { bioComputeUrl, ADMIN_INTERNAL_SECRET, JOB_JWT_SECRET } from '../../config/env';
import { signJobToken } from './harness/job-token';

/**
 * AXI-2967 (epic AXI-2957, area F2 — FR56, FR57, FR92, FR93, NFR9, EC1,
 * EC2, EC3, EC4, EC7, EC17, EC31, AC18, AC27, AC29, FR115, EC46, AC46):
 * worker reliability — retries, client logs, capacity, single-use GPU
 * hosts.
 *
 * This spec drives the TWO scenarios of this story reachable from a single
 * API test process with no background-sweep timing and no feature-flag
 * dependency: a client-caused failure's report is terminal (FR56 negative
 * case — "a client failure is NEVER retried") and a terminal job cannot be
 * re-claimed. Everything else in this story is either (a) a periodic
 * background sweep (`requeue_lapsed_leases`, `fail_unmet_capacity`,
 * `DeadLetterSweeper`) that needs real elapsed time or a broker outage to
 * trigger, not reproducible by driving the HTTP surface from one test
 * process, or (b) behind `BIO_COMPUTE_EXTERNAL_GPU_SANDBOX_ENABLED` /
 * `BIO_COMPUTE_EXTERNAL_CLIENT_LOGS_ENABLED` (P1/P3), both off by default
 * pending the owner's ruling — same precedent as AXI-2968/AXI-2980's
 * `CLIENT_KEY_ENCRYPTION` scenarios. See the manual-e2e doc's scenario
 * table for the exact mapping to unit/API-level pytest coverage
 * (`tests/test_external_dispatch.py`, `tests/test_dead_letter_consumer.py`,
 * `tests/test_gpu_sandbox.py`, `tests/test_api_workers.py`,
 * `tests/test_worker/test_run_loop.py`, `tests/test_worker/test_docker_runner.py`
 * in `axiome-bio-compute`).
 *
 * Same harness/style as AXI-2966/AXI-2977's specs (`signJobToken`,
 * API-only, no `page`).
 */

let api: APIRequestContext;

test.beforeAll(async () => {
  api = await request.newContext();
});

test.afterAll(async () => {
  await api.dispose();
});

function jobToken(jobId: string, runType = 'ext.e2e-org.tool'): string {
  return signJobToken({ jobId, workspaceId: 'e2e-ws', runType }, JOB_JWT_SECRET);
}

async function submitExternalJob(jobId: string, runType = 'ext.e2e-org.tool') {
  return api.post(bioComputeUrl('/v1/jobs'), {
    data: { job_id: jobId, run_type: runType },
    headers: { Authorization: `Bearer ${jobToken(jobId, runType)}` },
  });
}

async function registerWorker(hostClasses: string[] = ['cpu-std']) {
  test.skip(!ADMIN_INTERNAL_SECRET, 'admin internal secret not configured on this stack');
  const tokenResponse = await api.post(bioComputeUrl('/v1/admin/workers/enrolment-tokens'), {
    data: { pool: 'cpu', issued_by: 'e2e-suite' },
    headers: { 'X-Internal-Admin-Secret': ADMIN_INTERNAL_SECRET },
  });
  expect(tokenResponse.status()).toBe(200);
  const { token } = await tokenResponse.json();

  const registerResponse = await api.post(bioComputeUrl('/v1/workers/register'), {
    data: { enrolment_token: token, host_classes: hostClasses },
  });
  expect(registerResponse.status()).toBe(201);
  const body = await registerResponse.json();
  return { workerId: body.worker_id as string, workerSecret: body.worker_secret as string };
}

function workerAuth(workerId: string, workerSecret: string) {
  return { Authorization: `Bearer ${workerId}.${workerSecret}` };
}

test.describe('AXI-2967 — worker reliability: a client failure is terminal, never retried @SI-020', () => {
  test('1 — a client-caused FAILED report is terminal: a heartbeat under the SAME attempt is refused afterwards (FR56)', async () => {
    const jobId = randomUUID();
    await submitExternalJob(jobId);
    const { workerId, workerSecret } = await registerWorker();
    const claim = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'] },
      headers: workerAuth(workerId, workerSecret),
    });
    expect(claim.status()).toBe(200);
    const { attempt } = await claim.json();

    const report = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/report`), {
      data: { attempt, status: 'FAILED', error_code: 'CLIENT_EXIT_NONZERO' },
      headers: workerAuth(workerId, workerSecret),
    });
    expect(report.status()).toBe(200);
    expect((await report.json()).status).toBe('FAILED');

    // FR56: a client-caused failure is NEVER retried — the job is already
    // terminal, so even the SAME worker/attempt that just reported it is
    // refused on a heartbeat (there is no lease to renew any more).
    const heartbeatAfter = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/heartbeat`), {
      data: { attempt },
      headers: workerAuth(workerId, workerSecret),
    });
    expect(heartbeatAfter.status()).toBe(409);
  });

  test('2 — a job FAILED by a client-caused report cannot be re-claimed by a different worker (FR56)', async () => {
    const jobId = randomUUID();
    await submitExternalJob(jobId);
    const { workerId, workerSecret } = await registerWorker();
    const claim = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'] },
      headers: workerAuth(workerId, workerSecret),
    });
    const { attempt } = await claim.json();
    await api.post(bioComputeUrl(`/v1/jobs/${jobId}/report`), {
      data: { attempt, status: 'FAILED', error_code: 'CLIENT_OOM' },
      headers: workerAuth(workerId, workerSecret),
    });

    const other = await registerWorker();
    const reclaim = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'] },
      headers: workerAuth(other.workerId, other.workerSecret),
    });
    expect(reclaim.status()).toBe(409);
  });
});
