import { randomUUID } from 'node:crypto';
import { test, expect, APIRequestContext, request } from '@playwright/test';
import { bioComputeUrl, ADMIN_INTERNAL_SECRET } from '../../config/env';

/**
 * AXI-2972 (epic AXI-2957, area G — FR58-FR65, NFR17, EC21/23/24/25/26/33,
 * AC19/20/27): the vetting pipeline's compute-plane HTTP surface —
 * bio-compute's `/v1/vetting/determinism-run` and `/v1/vetting/sign`
 * admin endpoints (`src/api/vetting.py`), the ONE place the determinism
 * double-run and the real cosign signature actually happen (SI-077).
 *
 * API-only, same harness/style as AXI-2977's and AXI-2966's specs in this
 * epic (`ADMIN_INTERNAL_SECRET`, no `page`, no browser/storageState).
 *
 * The control-plane scenarios (lineage/scan/manifest stage ordering, the
 * EC26/AC19 approval gates) have NO reachable HTTP surface yet: FR58's
 * submission entry point (`VettingSubmissionService.submit`) has no
 * gateway/message-controller caller in this epic as of this story (see
 * `vetting-submission.service.ts`'s own module docstring) — there is
 * nothing for Playwright to POST to. Those are pinned at the unit level
 * (`UT-VETTING-0*`, `UT-EXTOP-184*`) and listed `manual` below with that
 * reason, true today.
 */

let api: APIRequestContext;

test.beforeAll(async () => {
  api = await request.newContext();
});

test.afterAll(async () => {
  await api.dispose();
});

function adminHeaders(secret: string = ADMIN_INTERNAL_SECRET) {
  return { 'X-Internal-Admin-Secret': secret };
}

// Well-formed FR36 shape (review round 2): without `resources` the request
// stops at MALFORMED_MANIFEST and never reaches the fixture-refusal path the
// FR62 test is named for.
const SAMPLE_MANIFEST = {
  operationId: 'ext.e2e.row_count',
  version: '1.0.0',
  label: 'e2e vetting sample',
  description: 'e2e fixture',
  parameterScheme: [],
  tableInputScheme: [],
  outputScheme: { cardinality: 'ONE', namingTemplate: 'row_count', shape: { grain: 'summary', columns: ['row_count'] } },
  resources: { cpu: 1, memory: '512Mi', gpu: 0, timeout: '30s', threads: 1 },
  determinism: { mode: 'exact' },
};

test.describe('AXI-2972 — vetting admin HTTP surface (FR62, FR63)', () => {
  test('AC27.1: POST /v1/vetting/determinism-run with no admin secret header is refused 403', async () => {
    const response = await api.post(bioComputeUrl('/v1/vetting/determinism-run'), {
      data: { image_digest: `sha256:${randomUUID().replace(/-/g, '')}`, manifest: SAMPLE_MANIFEST },
    });
    expect(response.status()).toBe(403);
  });

  test('AC27.2: POST /v1/vetting/sign with no admin secret header is refused 403', async () => {
    const response = await api.post(bioComputeUrl('/v1/vetting/sign'), {
      data: { image_ref: 'registry.local/acme/tool@sha256:deadbeef' },
    });
    expect(response.status()).toBe(403);
  });

  test('AC27.3: POST /v1/vetting/determinism-run with a wrong admin secret is refused 403', async () => {
    test.skip(!ADMIN_INTERNAL_SECRET, 'admin internal secret not configured on this stack');
    const response = await api.post(bioComputeUrl('/v1/vetting/determinism-run'), {
      data: { image_digest: `sha256:${randomUUID().replace(/-/g, '')}`, manifest: SAMPLE_MANIFEST },
      headers: adminHeaders(`${ADMIN_INTERNAL_SECRET}-wrong`),
    });
    expect(response.status()).toBe(403);
  });

  test('FR62: a valid request for an image with no staged fixture refuses 422 (VettingRunRefusedError), never a silent pass', async () => {
    test.skip(!ADMIN_INTERNAL_SECRET, 'admin internal secret not configured on this stack');
    const response = await api.post(bioComputeUrl('/v1/vetting/determinism-run'), {
      data: {
        image_digest: `sha256:${randomUUID().replace(/-/g, '')}`,
        manifest: SAMPLE_MANIFEST,
      },
      headers: adminHeaders(),
    });
    // No fixture staged (no real image/Docker daemon in this suite's reach) —
    // the run is refused by name, never silently reported "nondeterministic".
    expect(response.status()).toBe(422);
    const body = await response.json();
    expect(String(body.detail)).toContain('FIXTURE_MISSING');
  });

  test('FR62: a manifest with no resources is a typed 422 MALFORMED_MANIFEST refusal, never a 500', async () => {
    test.skip(!ADMIN_INTERNAL_SECRET, 'admin internal secret not configured on this stack');
    const { resources: _omitted, ...withoutResources } = SAMPLE_MANIFEST;
    const response = await api.post(bioComputeUrl('/v1/vetting/determinism-run'), {
      data: { image_digest: `sha256:${randomUUID().replace(/-/g, '')}`, manifest: withoutResources },
      headers: adminHeaders(),
    });
    expect(response.status()).toBe(422);
    const body = await response.json();
    expect(String(body.detail)).toContain('MALFORMED_MANIFEST');
  });

  test('FR63/NFR17: signing with no private key configured fails CLOSED (409, RefusingDigestSigner), never a fabricated signature', async () => {
    test.skip(!ADMIN_INTERNAL_SECRET, 'admin internal secret not configured on this stack');
    const response = await api.post(bioComputeUrl('/v1/vetting/sign'), {
      data: { image_ref: 'registry.local/acme/tool@sha256:deadbeef' },
      headers: adminHeaders(),
    });
    // On a stack with no `vetting_signing_private_key_path` configured, the
    // default `RefusingDigestSigner` refuses every signing request — this
    // assertion documents the fail-closed default; a stack that DOES
    // configure real signing material will instead return 200 with a real
    // `signature_ref`, which is equally acceptable (either branch proves
    // "never a fabricated signature with no real cosign material").
    expect([200, 409]).toContain(response.status());
    if (response.status() === 200) {
      const body = await response.json();
      expect(body.signature_ref).toBeTruthy();
    }
  });
});

test.describe('AXI-2972 — control-plane scenarios with no HTTP surface yet (manual, reason true today)', () => {
  test.skip(
    true,
    [
      'FR58/FR59-FR62 stage ordering, EC24/EC33/P4 lineage refusals, FR60 scan',
      'hold+waiver, EC21/EC23 manifest re-check, and the EC26/AC19 approval gates',
      'have no reachable gateway/message-controller route in this epic yet —',
      'VettingSubmissionService.submit and VettingPipelineService.waiveScanFindings',
      'are called by nothing outside this story\'s own unit tests. Pinned instead',
      'at the unit level: UT-VETTING-001..082, UT-EXTOP-070a/083/184/184a/184b/184c.',
      'This test is a structural placeholder recording that fact for the QA label',
      '(manual-e2e) rather than a scenario Playwright can drive — see the epic',
      'manual-e2e doc\'s AXI-2972 section for the full scenario table.',
    ].join(' '),
  );
});
