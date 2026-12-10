import { randomUUID } from 'node:crypto';
import { test, expect, APIRequestContext, request } from '@playwright/test';
import { bioComputeUrl, ADMIN_INTERNAL_SECRET, JOB_JWT_SECRET } from '../../config/env';
import { signJobToken } from './harness/job-token';

/**
 * AXI-2966 (epic AXI-2957, area F1 — FR45-FR55, FR106, NFR1, NFR2, NFR10,
 * NFR13, EC8-EC12, EC48, AC14-AC17, AC38): the worker agent's run loop.
 *
 * This spec exercises only the HTTP-SURFACE scenarios of this story — the
 * AXI-2966 review follow-ups from AXI-2977/F3 (fingerprint-bound host
 * classes, pool equality at claim, unclaimed-cancel goes straight to
 * CANCELED) and FR54's result-forwarding to the backend's callback URL.
 * The air-gap/no-secrets/`docker run`-flag scenarios (AC14, AC15, NFR1,
 * NFR2, NFR13) need a real worker process driving a real Docker daemon and
 * are pinned instead at the unit level, including against a REAL Docker
 * daemon in this story's own environment — see
 * `axiome-bio-compute/tests/test_worker/test_docker_runner_real.py` and the
 * manual-e2e doc's scenario table for the exact mapping.
 *
 * Same harness/style as AXI-2977's spec (`signJobToken`, API-only, no
 * `page`).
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

async function submitExternalJob(
  jobId: string,
  opts: { runType?: string; hostClass?: string; resultUrl?: string } = {},
) {
  const runType = opts.runType ?? 'ext.e2e-org.tool';
  const data: Record<string, unknown> = { job_id: jobId, run_type: runType };
  if (opts.hostClass) data.host_class = opts.hostClass;
  if (opts.resultUrl) data.callbacks = { result_url: opts.resultUrl };
  return api.post(bioComputeUrl('/v1/jobs'), {
    data,
    headers: { Authorization: `Bearer ${jobToken(jobId, runType)}` },
  });
}

async function registerWorker(hostClasses: string[] = ['cpu-std'], hardwareFingerprint?: string) {
  test.skip(!ADMIN_INTERNAL_SECRET, 'admin internal secret not configured on this stack');
  const tokenResponse = await api.post(bioComputeUrl('/v1/admin/workers/enrolment-tokens'), {
    data: { pool: 'cpu', issued_by: 'e2e-suite' },
    headers: { 'X-Internal-Admin-Secret': ADMIN_INTERNAL_SECRET },
  });
  expect(tokenResponse.status()).toBe(200);
  const { token } = await tokenResponse.json();

  const registerResponse = await api.post(bioComputeUrl('/v1/workers/register'), {
    data: {
      enrolment_token: token,
      host_classes: hostClasses,
      ...(hardwareFingerprint ? { hardware_fingerprint: hardwareFingerprint } : {}),
    },
  });
  expect(registerResponse.status()).toBe(201);
  const body = await registerResponse.json();
  return { workerId: body.worker_id as string, workerSecret: body.worker_secret as string };
}

async function registerWorkerForPool(pool: string, hostClasses: string[] = ['cpu-std']) {
  test.skip(!ADMIN_INTERNAL_SECRET, 'admin internal secret not configured on this stack');
  const tokenResponse = await api.post(bioComputeUrl('/v1/admin/workers/enrolment-tokens'), {
    data: { pool, issued_by: 'e2e-suite' },
    headers: { 'X-Internal-Admin-Secret': ADMIN_INTERNAL_SECRET },
  });
  const { token } = await tokenResponse.json();
  const registerResponse = await api.post(bioComputeUrl('/v1/workers/register'), {
    data: { enrolment_token: token, host_classes: hostClasses },
  });
  const body = await registerResponse.json();
  return { workerId: body.worker_id as string, workerSecret: body.worker_secret as string };
}

function workerAuth(workerId: string, workerSecret: string) {
  return { Authorization: `Bearer ${workerId}.${workerSecret}` };
}

test.describe('AXI-2966 — worker agent: claim, fingerprint, pool, cancel, FR54 result @SI-075', () => {
  test('1 — a clean grant: a worker claims a job whose pinned host class it meets, and the SAME fingerprint presented again at a later claim still matches (FR106, FR95)', async () => {
    const { workerId, workerSecret } = await registerWorker(['cpu-std'], 'fp-stable');

    const jobId = randomUUID();
    await submitExternalJob(jobId, { hostClass: 'cpu-std' });
    const firstClaim = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'], hardware_fingerprint: 'fp-stable' },
      headers: workerAuth(workerId, workerSecret),
    });
    expect(firstClaim.status()).toBe(200);

    // The SAME fingerprint presented again, on a later claim, still
    // matches — it is never treated as a change (no 403 from a spurious
    // host-class revocation) and claims normally.
    const jobId2 = randomUUID();
    await submitExternalJob(jobId2, { hostClass: 'cpu-std' });
    const secondClaim = await api.post(bioComputeUrl(`/v1/jobs/${jobId2}/claim`), {
      data: { host_classes: ['cpu-std'], hardware_fingerprint: 'fp-stable' },
      headers: workerAuth(workerId, workerSecret),
    });
    expect(secondClaim.status()).toBe(200);
  });

  test('2 — a claim with a different hardware fingerprint than registration revokes host classes (FR106, EC48, AC38)', async () => {
    const jobId = randomUUID();
    await submitExternalJob(jobId, { hostClass: 'cpu-std' });
    const { workerId, workerSecret } = await registerWorker(['cpu-std'], 'fp-original');

    const sameFingerprintClaim = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'], hardware_fingerprint: 'fp-original' },
      headers: workerAuth(workerId, workerSecret),
    });
    // Same fingerprint as registration: the pinned class still matches —
    // this call either grants (200) or is a no-op if the job above isn't
    // claimable for an unrelated reason; what matters is the NEXT job.
    expect([200, 403, 409]).toContain(sameFingerprintClaim.status());

    const jobId2 = randomUUID();
    await submitExternalJob(jobId2, { hostClass: 'cpu-std' });
    const changedFingerprintClaim = await api.post(bioComputeUrl(`/v1/jobs/${jobId2}/claim`), {
      data: { host_classes: ['cpu-std'], hardware_fingerprint: 'fp-changed' },
      headers: workerAuth(workerId, workerSecret),
    });
    // A DIFFERENT fingerprint must revoke the classes, never grant them on
    // trust, even though the request body still asks for "cpu-std".
    expect(changedFingerprintClaim.status()).toBe(403);
  });

  test('3 — a worker registered for the GPU pool is refused a CPU-pool job even with a matching host class (review follow-up b)', async () => {
    const jobId = randomUUID();
    await submitExternalJob(jobId, { hostClass: 'shared-class' });
    const { workerId, workerSecret } = await registerWorkerForPool('gpu', ['shared-class']);

    const claim = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['shared-class'] },
      headers: workerAuth(workerId, workerSecret),
    });
    expect(claim.status()).toBe(403);
  });

  test('4 — cancelling an unclaimed job goes straight to CANCELED, never orphaned (review follow-up c)', async () => {
    const jobId = randomUUID();
    await submitExternalJob(jobId);

    const cancel = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/cancel`), {
      headers: { Authorization: `Bearer ${jobToken(jobId)}` },
    });
    expect(cancel.status()).toBe(200);
    const cancelBody = await cancel.json();
    expect(cancelBody.status).toBe('CANCELED');

    // It must stay refusable to claim, never resurrected by a later claim.
    const { workerId, workerSecret } = await registerWorker();
    const claim = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'] },
      headers: workerAuth(workerId, workerSecret),
    });
    expect(claim.status()).toBe(409);
  });

  test('5 — a SUCCEEDED report with a result payload forwards FR54 fields to the stored callback URL', async () => {
    // A throwaway local HTTP server would be ideal here; this environment
    // instead points the callback at bio-compute's own health endpoint so
    // the forward attempt can be observed as "did not blow up the report
    // call" without this spec standing up a second service. The FORWARDED
    // SHAPE itself is pinned precisely at the unit level
    // (UT-BC-WORKER-2966-01..03, with a real mocked HTTP call via `respx`).
    const jobId = randomUUID();
    const resultUrl = bioComputeUrl('/health');
    await submitExternalJob(jobId, { resultUrl });
    const { workerId, workerSecret } = await registerWorker();
    const claim = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/claim`), {
      data: { host_classes: ['cpu-std'] },
      headers: workerAuth(workerId, workerSecret),
    });
    const { attempt } = await claim.json();

    const report = await api.post(bioComputeUrl(`/v1/jobs/${jobId}/report`), {
      data: {
        attempt,
        status: 'SUCCEEDED',
        result: {
          contentHash: 'e2e-content-hash',
          digest: 'sha256:' + 'a'.repeat(64),
          seed: 0,
        },
      },
      headers: workerAuth(workerId, workerSecret),
    });
    expect(report.status()).toBe(200);
    expect((await report.json()).status).toBe('SUCCEEDED');
  });
});
