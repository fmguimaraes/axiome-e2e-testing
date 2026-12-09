import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * AXI-2964 (epic AXI-2957, Area D) — base images, entrypoint, manifest
 * schema and client SDK. FR31/FR33/FR36/FR37/FR38/FR49, AC12. Manual-e2e:
 * `axiome-docs/manual-e2e/AXI-2957-External-Image-Execution.md` § AXI-2964.
 *
 * Process-driven, not HTTP-driven (per the story brief): this story has no
 * running server. Scenario 1 builds the real CPU base image and the FR39
 * example project ON it, then runs the FR38 local harness exactly as the
 * worker will (its `docker run` carries the same FR49 hardening flags) and
 * asserts AC12 end to end: exit 0, a canonical output hash, no output-scheme
 * violation, and a byte-identical hash across two runs (determinism).
 * Scenario 2 builds a throwaway image whose manifest violates FR36 and
 * asserts the harness refuses it, naming the violated field, before any
 * container runs. Scenario 3 builds a throwaway image whose client
 * function always raises and asserts a non-zero exit with the failure
 * reason on stderr, and no canonical hash (FR33).
 *
 * Needs a local Docker daemon and the `axiome-bio-compute` checkout
 * (`AXIOME_BIO_COMPUTE_DIR`, default: sibling of this repo under
 * `axiome-global/`) with its `.venv` containing this story's `sdk/`
 * installed (`uv pip install --python <venv> -e sdk/`).
 */

const BIO_COMPUTE_DIR =
  process.env.AXIOME_BIO_COMPUTE_DIR?.trim() || path.resolve(__dirname, '../../../axiome-bio-compute');
const HARNESS_PYTHON =
  process.env.AXIOME_HARNESS_PYTHON?.trim() || path.join(BIO_COMPUTE_DIR, '.venv', 'bin', 'python');
const FIXTURES_DIR = path.join(__dirname, 'fixtures', 'axi-2964');

const HAS_DOCKER_ENV = fs.existsSync(BIO_COMPUTE_DIR) && fs.existsSync(HARNESS_PYTHON);

function dockerBuild(dockerfile: string, tag: string, context: string): void {
  execFileSync('docker', ['build', '-f', dockerfile, '-t', tag, context], { stdio: 'pipe' });
}

function runHarness(image: string): { exitCode: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(HARNESS_PYTHON, ['-m', 'axiome_sdk.harness', image], {
      cwd: BIO_COMPUTE_DIR,
      encoding: 'utf-8',
    });
    return { exitCode: 0, stdout, stderr: '' };
  } catch (error) {
    const e = error as { status: number; stdout: Buffer | string; stderr: Buffer | string };
    return { exitCode: e.status, stdout: e.stdout.toString(), stderr: e.stderr.toString() };
  }
}

test.describe('AXI-2964 base image + harness @SI-076', () => {
  test.skip(!HAS_DOCKER_ENV, `needs ${BIO_COMPUTE_DIR} checked out with sdk/ installed into its .venv`);

  test.beforeAll(() => {
    dockerBuild(path.join(BIO_COMPUTE_DIR, 'base-images/cpu/Dockerfile'), 'axiome-base-cpu:local', BIO_COMPUTE_DIR);
    dockerBuild(
      path.join(BIO_COMPUTE_DIR, 'base-images/example/Dockerfile'),
      'axiome-example-op:local',
      BIO_COMPUTE_DIR,
    );
    dockerBuild(
      path.join(FIXTURES_DIR, 'broken-manifest/Dockerfile'),
      'axiome-2964-broken-manifest:local',
      path.join(FIXTURES_DIR, 'broken-manifest'),
    );
    dockerBuild(
      path.join(FIXTURES_DIR, 'broken-client/Dockerfile'),
      'axiome-2964-broken-client:local',
      path.join(FIXTURES_DIR, 'broken-client'),
    );
  });

  // Scenario 1 (AC12, FR31, FR33, FR38, FR49): the example project builds on
  // the CPU base image, runs in the harness with the worker's hardening
  // flags, reads /in, writes a valid /out, and reproduces the same
  // canonical hash across two runs.
  test('scenario 1 — the example project builds, runs and is deterministic (AC12)', () => {
    const first = runHarness('axiome-example-op:local');
    expect(first.exitCode, first.stdout).toBe(0);
    expect(first.stdout).toMatch(/canonical_hash=[0-9a-f]{64}/);
    expect(first.stdout).toContain('violation=None');

    const second = runHarness('axiome-example-op:local');
    expect(second.exitCode).toBe(0);
    expect(second.stdout.match(/canonical_hash=([0-9a-f]{64})/)?.[1]).toBe(
      first.stdout.match(/canonical_hash=([0-9a-f]{64})/)?.[1],
    );
  });

  // Scenario 2 (FR36, FR37): a manifest violating the schema (GPU > 0 with
  // no declared tolerance) is refused by the harness before any container
  // runs — a non-zero exit with no canonical hash in the output.
  test('scenario 2 — an image with an FR36-invalid manifest is refused before running', () => {
    const result = runHarness('axiome-2964-broken-manifest:local');
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).not.toMatch(/canonical_hash=[0-9a-f]{64}/);
    expect(result.stderr).toContain('gpu');
  });

  // Scenario 3 (FR33): the client function raises -- the entrypoint reports
  // a non-zero exit and the failure reason on stderr, never a canonical
  // hash in the output.
  test('scenario 3 — a client function that raises fails with a non-zero exit and stderr', () => {
    const result = runHarness('axiome-2964-broken-client:local');
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).not.toMatch(/canonical_hash=[0-9a-f]{64}/);
    expect(result.stderr).toContain('axi-2964 scenario 3: the client function always fails');
  });
});
