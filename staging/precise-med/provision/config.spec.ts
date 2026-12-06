import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRecordedLlmTransport, resolveProvisionConfig } from './config';

const FULL_ENV = {
  API_BASE_URL: 'http://localhost:3000/',
  PRECISE_MED_DIR: '/tmp/precise-med',
  PM_PROVISIONER_EMAIL: 'provisioner@axiome.example',
  PM_PROVISIONER_PASSWORD: 'p1',
  PM_LEAD_EMAIL: 'lead@axiome.example',
  PM_LEAD_PASSWORD: 'p2',
  PM_INVESTIGATOR_EMAIL: 'investigator@axiome.example',
  PM_INVESTIGATOR_PASSWORD: 'p3',
  PM_PARTNER_EMAIL: 'partner@axiome.example',
  PM_PARTNER_PASSWORD: 'p4',
};

// UT-STAGE-300
test('resolveProvisionConfig returns ok with every required var present', () => {
  const result = resolveProvisionConfig(FULL_ENV as NodeJS.ProcessEnv);
  assert.equal(result.ok, true);
});

// UT-STAGE-301
test('resolveProvisionConfig strips a trailing slash from the base URL', () => {
  const result = resolveProvisionConfig(FULL_ENV as NodeJS.ProcessEnv);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.config.baseUrl, 'http://localhost:3000');
});

// UT-STAGE-302
test('resolveProvisionConfig names the first missing variable, in declared order', () => {
  const env = { ...FULL_ENV, PM_LEAD_PASSWORD: '' };
  const result = resolveProvisionConfig(env as NodeJS.ProcessEnv);
  assert.deepEqual(result, { ok: false, missingVar: 'PM_LEAD_PASSWORD' });
});

// UT-STAGE-303
test('resolveProvisionConfig never reads STAGING_BASE_URL or any default', () => {
  const env = { ...FULL_ENV };
  delete (env as Record<string, string>).API_BASE_URL;
  const result = resolveProvisionConfig(env as NodeJS.ProcessEnv);
  assert.deepEqual(result, { ok: false, missingVar: 'API_BASE_URL' });
});

// UT-STAGE-304
test('isRecordedLlmTransport is true only for the exact string "recorded"', () => {
  assert.equal(isRecordedLlmTransport({ GUIDED_ANALYSIS_LLM_TRANSPORT: 'recorded' } as NodeJS.ProcessEnv), true);
  assert.equal(isRecordedLlmTransport({ GUIDED_ANALYSIS_LLM_TRANSPORT: 'live' } as NodeJS.ProcessEnv), false);
  assert.equal(isRecordedLlmTransport({} as NodeJS.ProcessEnv), false);
});
