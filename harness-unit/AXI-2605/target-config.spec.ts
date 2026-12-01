import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTargetConfig } from '../../tests/AXI-2598/harness/target-config';

/**
 * UT-TARGET-2605-001 .. UT-TARGET-2605-008 (epic AXI-2598 — AXI-2605/AXI-2606, FR2, FR8, FR37).
 * Pure coverage of `readTargetConfig`: env-only (no client identifier default), fails closed on
 * a non-local target with no explicit org/workspace pin, and never accepts a malformed uuid.
 * No network, no live endpoint call. Run via `npm run harness:unit`. See `UT.md`.
 */

const BASE_ENV = {
  BASE_URL: 'http://localhost:5173',
  API_BASE_URL: 'http://localhost:3000',
  HANDOVER_TARGET_ORG_ID: '11111111-1111-1111-1111-111111111111',
  HANDOVER_TARGET_WORKSPACE_ID: '22222222-2222-2222-2222-222222222222',
  HANDOVER_TARGET_STUDY_NAME: 'MIPP pilot study',
  E2E_INVESTIGATOR_PASSWORD: 'secret',
};

test('UT-TARGET-2605-001 — readTargetConfig resolves with every required var set', () => {
  const res = readTargetConfig(BASE_ENV);
  assert.equal(res.ok, true);
});

test('UT-TARGET-2605-002 — readTargetConfig reports every missing var at once (preflight doctrine)', () => {
  const res = readTargetConfig({});
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.ok(res.missing.includes('BASE_URL'));
  assert.ok(res.missing.includes('API_BASE_URL'));
  assert.ok(res.missing.includes('HANDOVER_TARGET_ORG_ID (uuid)'));
  assert.ok(res.missing.includes('HANDOVER_TARGET_WORKSPACE_ID (uuid)'));
  assert.ok(res.missing.includes('HANDOVER_TARGET_STUDY_NAME'));
});

test('UT-TARGET-2605-003 — a non-uuid HANDOVER_TARGET_ORG_ID is refused, never coerced', () => {
  const res = readTargetConfig({ ...BASE_ENV, HANDOVER_TARGET_ORG_ID: 'not-a-uuid' });
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.ok(res.missing.some((m) => m.startsWith('HANDOVER_TARGET_ORG_ID')));
});

test('UT-TARGET-2605-004 — an empty HANDOVER_TARGET_STUDY_NAME is refused (EC14: no client identifier default)', () => {
  const res = readTargetConfig({ ...BASE_ENV, HANDOVER_TARGET_STUDY_NAME: '  ' });
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.ok(res.missing.includes('HANDOVER_TARGET_STUDY_NAME'));
});

test('UT-TARGET-2605-005 — FR8 symmetry: a non-local API target with no org/workspace pin fails closed', () => {
  const res = readTargetConfig({ ...BASE_ENV, API_BASE_URL: 'https://platform.axiomebio.com', HANDOVER_TARGET_ORG_ID: '', HANDOVER_TARGET_WORKSPACE_ID: '' });
  assert.equal(res.ok, false);
});

test('UT-TARGET-2605-006 — the provisioner identity is optional (null when unset, verify-only runs still configure)', () => {
  const res = readTargetConfig(BASE_ENV);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.config.provisioner, null);
});

test('UT-TARGET-2605-007 — the provisioner identity resolves when both env vars are set', () => {
  const res = readTargetConfig({ ...BASE_ENV, HANDOVER_PROVISIONER_EMAIL: 'p@example.com', HANDOVER_PROVISIONER_PASSWORD: 'pw' });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.deepEqual(res.config.provisioner, { email: 'p@example.com', password: 'pw' });
});

test('UT-TARGET-2605-008 — no client identifier is ever a literal default: targetStudyName/org/workspace come only from env', () => {
  const res = readTargetConfig(BASE_ENV);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.config.targetStudyName, BASE_ENV.HANDOVER_TARGET_STUDY_NAME);
  assert.equal(res.config.targetOrgId, BASE_ENV.HANDOVER_TARGET_ORG_ID);
  assert.equal(res.config.targetWorkspaceId, BASE_ENV.HANDOVER_TARGET_WORKSPACE_ID);
});
