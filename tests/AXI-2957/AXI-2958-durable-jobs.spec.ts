import { randomUUID } from 'node:crypto';
import { test, expect, APIRequestContext, request } from '@playwright/test';
import { bioComputeUrl, JOB_JWT_SECRET } from '../../config/env';
import { signJobToken } from './harness/job-token';

/**
 * AXI-2958 (epic AXI-2957, area A1 — FR1, FR3, FR5, AC1-AC4): durable job
 * records, the job id as an idempotency key, and cancel — exercised
 * directly against bio-compute's own `/v1/jobs` and `/v1/jobs/{id}/cancel`,
 * which no browser ever reaches (the backend dispatches to it). API-only,
 * no `page`.
 *
 * Every scenario below mints its own job token against the shared dev
 * secret bio-compute verifies with today (`JOB_JWT_SECRET`); AXI-2960/B1
 * gives bio-compute its own key later, at which point only the secret
 * value this spec signs with changes.
 *
 * The RUNNING→CANCELED, concurrency-wait and deadline-timeout scenarios
 * (AC2-AC4's positive cases) are `manual` in the scenario doc — see
 * `manual-e2e/AXI-2957-External-Image-Execution.md` §5 — because no public
 * run_type stays busy long enough without real input data, and there is no
 * `GET` job-status route to observe QUEUED/RUNNING externally. They are
 * pinned instead by `tests/test_runner.py` in axiome-bio-compute
 * (UT-BC-API-2958-007/010/013/014).
 */

let api: APIRequestContext;

test.beforeAll(async () => {
  api = await request.newContext();
});

test.afterAll(async () => {
  await api.dispose();
});

function submitBody(jobId: string, runType = 'parse_materialize') {
  return { job_id: jobId, run_type: runType };
}

function tokenFor(jobId: string, runType = 'parse_materialize'): string {
  return signJobToken({ jobId, workspaceId: 'e2e-ws', runType }, JOB_JWT_SECRET);
}

async function submitAndWaitForTerminal(jobId: string): Promise<void> {
  const token = tokenFor(jobId);
  const response = await api.post(bioComputeUrl('/v1/jobs'), {
    data: submitBody(jobId),
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.status()).toBe(202);
  // parse_materialize with no input URLs fails in well under a second
  // ("At least one input path is required") — no input data is needed for
  // this story's own contract (durability/idempotency/cancel), only a
  // run_type guaranteed to reach a terminal state fast.
  await new Promise((resolve) => setTimeout(resolve, 500));
}

test.describe('AXI-2958 — durable compute jobs @SI-020', () => {
  test('4.1 a job id is durably accepted (AC1)', async () => {
    const jobId = randomUUID();
    const response = await api.post(bioComputeUrl('/v1/jobs'), {
      data: submitBody(jobId),
      headers: { Authorization: `Bearer ${tokenFor(jobId)}` },
    });

    expect(response.status()).toBe(202);
    const body = await response.json();
    expect(body).toEqual({ job_id: jobId, status: 'accepted' });
  });

  test('4.2 a terminal job id is refused as a duplicate, not re-run (AC1)', async () => {
    const jobId = randomUUID();
    await submitAndWaitForTerminal(jobId);

    const duplicate = await api.post(bioComputeUrl('/v1/jobs'), {
      data: submitBody(jobId),
      headers: { Authorization: `Bearer ${tokenFor(jobId)}` },
    });

    expect(duplicate.status()).toBe(409);
  });

  test('4.3 cancel on an unknown job id returns 404 (AC3)', async () => {
    const jobId = randomUUID();
    const response = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/cancel`), {
      headers: { Authorization: `Bearer ${tokenFor(jobId)}` },
    });

    expect(response.status()).toBe(404);
  });

  test('4.4 cancel is scoped to the token\'s own job (AC3)', async () => {
    const jobA = randomUUID();
    const jobB = randomUUID();
    await submitAndWaitForTerminal(jobA);

    const response = await api.post(bioComputeUrl(`/v1/jobs/${jobA}/cancel`), {
      headers: { Authorization: `Bearer ${tokenFor(jobB)}` },
    });

    expect(response.status()).toBe(403);
  });

  test('4.5 cancel with no auth header returns 401 (AC3)', async () => {
    const jobId = randomUUID();
    const response = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/cancel`));
    expect(response.status()).toBe(401);
  });

  test('4.6 a terminal job is left unchanged by cancel (AC3)', async () => {
    const jobId = randomUUID();
    await submitAndWaitForTerminal(jobId);

    const first = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/cancel`), {
      headers: { Authorization: `Bearer ${tokenFor(jobId)}` },
    });
    expect(first.status()).toBe(200);
    const firstStatus = (await first.json()).status;
    expect(firstStatus).not.toBe('CANCELED');

    const second = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/cancel`), {
      headers: { Authorization: `Bearer ${tokenFor(jobId)}` },
    });
    expect((await second.json()).status).toBe(firstStatus);
  });
});
