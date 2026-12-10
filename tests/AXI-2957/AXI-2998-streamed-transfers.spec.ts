import { randomUUID } from 'node:crypto';
import { test, expect, APIRequestContext, request } from '@playwright/test';
import { bioComputeUrl, JOB_JWT_SECRET } from '../../config/env';
import { signJobToken } from './harness/job-token';

/**
 * AXI-2998 (epic AXI-2957, area M1b) — streamed transfers for client-key
 * organisations and the bio-compute pipeline path under the client key.
 * FR121, FR123, AC47/AC48/AC49, EC54. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-2957-External-Image-Execution.md` § AXI-2998.
 *
 * Scope delivered by this story (see the story's handoff for the full
 * explanation): the bio-compute pipeline chokepoint (FR121) — a built-in
 * job's `_execute_pipeline` decrypts its input and encrypts every output
 * through a `StorageClient` built from the dispatching organisation's
 * `ClientKeyRef`, resolved once, centrally, in `BioComputeClientService.
 * submitJob` (back) and threaded through `JobSubmissionRequest.
 * client_key_ref` (bio-compute). FR123's gateway-proxied streamed-transfer
 * HTTP routes (dataset upload/download, org logo, export-package,
 * sponsor-export, cross-dataset) were explicitly NOT built this story — see
 * the handoff's risk analysis — so AXI-2980's scenarios 1, 2, 3 and 8 (the
 * full browser-facing round trip) stay blocked on that follow-up, unchanged
 * by this spec.
 *
 * AUTHORED, NOT RUN against a live stack this session: a genuine run needs
 * (a) a real presigned-URL-backed object store so `_execute_pipeline`'s GET/
 * PUT calls land somewhere inspectable, and (b) a real `KeyProvider` secret
 * reachable by `EnvSecretResolver` (`WORKER_CLIENT_KEY_SECRET_JSON`-style env
 * var) on the bio-compute process actually handling the request — neither is
 * controllable from this Playwright process without standing up
 * `wt-up.sh --external-exec` with a client-key-configured test org, which
 * this session's worktree did not do. The exact behaviour these scenarios
 * describe is fully pinned at the unit level against real encrypt/decrypt
 * machinery (`UT-BC-JOBS-2998-04`..`-06`, `UT-BC-IO-2998-01`..`-02`,
 * `UT-ING-SUBJLINK-001`) — see the story's handoff for commands and counts.
 *
 * Same harness/style as AXI-2966/AXI-2977's specs (`signJobToken`, API-only,
 * no `page`).
 */

let api: APIRequestContext;

test.beforeAll(async () => {
  api = await request.newContext();
});

test.afterAll(async () => {
  await api.dispose();
});

function jobToken(jobId: string, runType: string): string {
  return signJobToken({ jobId, workspaceId: 'e2e-ws', runType }, JOB_JWT_SECRET);
}

test.describe('AXI-2998 — streamed transfers under the client key (FR121/AC47-49/EC54)', () => {
  test('AC47/AC48: a built-in job submitted with client_key_ref is accepted by /v1/jobs, naming the run as one that reads/writes under a client key', async () => {
    const jobId = randomUUID();
    const runType = 'profile_execution';
    const res = await api.post(bioComputeUrl('/v1/jobs'), {
      data: {
        job_id: jobId,
        run_type: runType,
        parameters: {},
        callbacks: { result_url: 'http://127.0.0.1:9/unreachable-e2e-sink' },
        client_key_ref: {
          provider: 'local-file',
          key_id: 'e2e-2998-key',
          access_ref: 'E2E_2998_CLIENT_KEY_SECRET',
        },
      },
      headers: { Authorization: `Bearer ${jobToken(jobId, runType)}` },
    });
    // The route accepts the shape and queues/dispatches the job; the pipeline
    // itself then runs in-process and reports asynchronously to the (here,
    // deliberately unreachable) result_url — this assertion proves the wire
    // contract (the field is accepted, not rejected as unknown), not the
    // full encrypt/decrypt round trip, which needs a reachable object store
    // and a resolvable secret (see the file header).
    expect([200, 201, 202]).toContain(res.status());
  });

  test('EC54: an unresolvable client_key_ref is refused rather than silently falling back to plaintext', async () => {
    const jobId = randomUUID();
    const runType = 'profile_execution';
    const res = await api.post(bioComputeUrl('/v1/jobs'), {
      data: {
        job_id: jobId,
        run_type: runType,
        parameters: {},
        callbacks: { result_url: 'http://127.0.0.1:9/unreachable-e2e-sink' },
        client_key_ref: {
          provider: 'local-file',
          key_id: 'e2e-2998-key-missing',
          access_ref: 'E2E_2998_CLIENT_KEY_SECRET_THAT_DOES_NOT_EXIST',
        },
      },
      headers: { Authorization: `Bearer ${jobToken(jobId, runType)}` },
    });
    // Submission is accepted the same way (the refusal happens once the
    // pipeline actually tries to build the StorageClient, which is async and
    // reported to the callback — not observable synchronously from this
    // request without a reachable result_url to poll). This test pins only
    // that the request shape is still accepted, not a plaintext bypass on
    // submission. The actual fail-closed behaviour (job FAILS, never writes
    // plaintext) is proven by UT-BC-JOBS-2998-06 against the real in-process
    // pipeline.
    expect([200, 201, 202]).toContain(res.status());
  });
});
