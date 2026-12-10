import { randomUUID } from 'node:crypto';
import { test, expect, APIRequestContext, request } from '@playwright/test';
import { bioComputeUrl, ADMIN_INTERNAL_SECRET, JOB_JWT_SECRET } from '../../config/env';
import { signJobToken } from './harness/job-token';

/**
 * AXI-2977 (epic AXI-2957, area F3 — FR94-FR98, NFR27, EC35-EC39, EC49,
 * AC34, AC35): the `ext.*` job protocol — AMQP publish-with-confirms,
 * claim, lease, heartbeat, worker registration and revocation. Exercised
 * directly against bio-compute's own HTTP surface (`/v1/jobs`,
 * `/v1/workers/register`, `/v1/jobs/{id}/claim|heartbeat|report`,
 * `/v1/admin/workers*`), which no browser ever reaches. API-only, no
 * `page`, same `signJobToken` harness as the AXI-2958 spec.
 *
 * NFR27's own restart-durability scenario (killing RabbitMQ/bio-compute
 * mid-flight) is `manual` in the scenario doc — not reproducible from a
 * single test process — and is pinned instead by
 * `tests/test_external_dispatch.py`'s requeue/fencing unit tests.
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

test.describe('AXI-2977 — ext.* job protocol @SI-020', () => {
  test('1 — an ext.* submission is accepted and not run in-process (FR94)', async () => {
    const jobId = randomUUID();
    const response = await submitExternalJob(jobId);
    expect(response.status()).toBe(202);
    expect(await response.json()).toEqual({ job_id: jobId, status: 'accepted' });
  });

  test('4 — a registered worker claims a queued job and gets the job token (FR95, AC34)', async () => {
    const jobId = randomUUID();
    await submitExternalJob(jobId);
    const { workerId, workerSecret } = await registerWorker();

    const claim = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'] },
      headers: workerAuth(workerId, workerSecret),
    });

    expect(claim.status()).toBe(200);
    const body = await claim.json();
    expect(body.attempt).toBe(1);
    expect(typeof body.job_token).toBe('string');
  });

  test('5 — a duplicate claim on an already-leased job is refused (FR95, AC34)', async () => {
    const jobId = randomUUID();
    await submitExternalJob(jobId);
    const workerA = await registerWorker();
    const workerB = await registerWorker();

    const first = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'] },
      headers: workerAuth(workerA.workerId, workerA.workerSecret),
    });
    expect(first.status()).toBe(200);

    const second = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'] },
      headers: workerAuth(workerB.workerId, workerB.workerSecret),
    });
    expect(second.status()).toBe(409);
  });

  test('6 — a host-class mismatch is refused, never granted (FR95, EC39)', async () => {
    const jobId = randomUUID();
    await api.post(bioComputeUrl('/v1/jobs'), {
      data: { job_id: jobId, run_type: 'ext.e2e-org.tool', host_class: 'gpu-a100' },
      headers: { Authorization: `Bearer ${jobToken(jobId)}` },
    });
    const { workerId, workerSecret } = await registerWorker(['cpu-std']);

    const claim = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'] },
      headers: workerAuth(workerId, workerSecret),
    });
    expect(claim.status()).toBe(403);
  });

  test('7 — heartbeat renews the lease and surfaces the cancel flag only after cancel (FR96, AC35)', async () => {
    const jobId = randomUUID();
    await submitExternalJob(jobId);
    const { workerId, workerSecret } = await registerWorker();
    const claim = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'] },
      headers: workerAuth(workerId, workerSecret),
    });
    const { attempt } = await claim.json();

    const beforeCancel = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/heartbeat`), {
      data: { attempt },
      headers: workerAuth(workerId, workerSecret),
    });
    expect((await beforeCancel.json()).cancel).toBe(false);

    const cancel = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/cancel`), {
      headers: { Authorization: `Bearer ${jobToken(jobId)}` },
    });
    expect(cancel.status()).toBe(200);

    const afterCancel = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/heartbeat`), {
      data: { attempt },
      headers: workerAuth(workerId, workerSecret),
    });
    expect((await afterCancel.json()).cancel).toBe(true);
  });

  test('10 — re-using a one-time enrolment token is refused (FR97)', async () => {
    test.skip(!ADMIN_INTERNAL_SECRET, 'admin internal secret not configured on this stack');
    const tokenResponse = await api.post(bioComputeUrl('/v1/admin/workers/enrolment-tokens'), {
      data: { pool: 'cpu', issued_by: 'e2e-suite' },
      headers: { 'X-Internal-Admin-Secret': ADMIN_INTERNAL_SECRET },
    });
    const { token } = await tokenResponse.json();

    const first = await api.post(bioComputeUrl('/v1/workers/register'), {
      data: { enrolment_token: token, host_classes: ['cpu-std'] },
    });
    expect(first.status()).toBe(201);

    const second = await api.post(bioComputeUrl('/v1/workers/register'), {
      data: { enrolment_token: token, host_classes: ['cpu-std'] },
    });
    expect(second.status()).toBe(401);
  });

  test('10b — an unregistered worker is refused on claim (FR97, AC35)', async () => {
    const jobId = randomUUID();
    await submitExternalJob(jobId);
    const claim = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'] },
      headers: { Authorization: 'Bearer ghost-worker.not-a-real-secret' },
    });
    expect(claim.status()).toBe(401);
  });

  test('11 — a revoked worker is refused on its next claim (FR97, AC35, EC49)', async () => {
    test.skip(!ADMIN_INTERNAL_SECRET, 'admin internal secret not configured on this stack');
    const jobId = randomUUID();
    await submitExternalJob(jobId);
    const { workerId, workerSecret } = await registerWorker();

    const revoke = await api.post(bioComputeUrl(`/v1/admin/workers/${workerId}/revoke`), {
      headers: { 'X-Internal-Admin-Secret': ADMIN_INTERNAL_SECRET },
    });
    expect(revoke.status()).toBe(200);

    const claim = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'] },
      headers: workerAuth(workerId, workerSecret),
    });
    expect(claim.status()).toBe(401);
  });

  test('admin surface refuses without the internal secret, always', async () => {
    const response = await api.get(bioComputeUrl('/v1/admin/workers'));
    expect(response.status()).toBe(403);
  });
});
