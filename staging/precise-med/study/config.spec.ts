import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasFlag, readStudyConfig } from './config';

const BASE_ENV = {
  API_BASE_URL: 'http://localhost:3000',
  BASE_URL: 'http://localhost:5173',
  PRECISE_MED_DIR: '/data/precise-med',
  PM_LEAD_EMAIL: 'lead@precise-med.example',
  PM_LEAD_PASSWORD: 'secret-lead',
  PM_INVESTIGATOR_EMAIL: 'inv@precise-med.example',
  PM_INVESTIGATOR_PASSWORD: 'secret-inv',
  GUIDED_ANALYSIS_LLM_TRANSPORT: 'recorded',
};

// UT-STAGE-354: every §10.7 variable present and recorded transport set -> ok config, no flags.
test('UT-STAGE-354: readStudyConfig accepts a complete environment', () => {
  const result = readStudyConfig(BASE_ENV);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.config.dryRun, false);
    assert.equal(result.config.newStudy, false);
    assert.equal(result.config.g2Override, null);
  }
});

// UT-STAGE-355: a missing credential is named, nothing is called (exit 2 is the caller's to raise).
test('UT-STAGE-355: readStudyConfig names each missing variable', () => {
  const { PM_LEAD_PASSWORD, ...rest } = BASE_ENV;
  const result = readStudyConfig(rest);
  assert.equal(result.ok, false);
  if (!result.ok) assert.deepEqual(result.problems, ['PM_LEAD_PASSWORD']);
});

// UT-STAGE-356: a transport other than "recorded" is refused (NFR3) even with every credential present.
test('UT-STAGE-356: readStudyConfig refuses a non-recorded LLM transport', () => {
  const result = readStudyConfig({ ...BASE_ENV, GUIDED_ANALYSIS_LLM_TRANSPORT: 'live' });
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.problems.some((p) => p.includes('recorded')));
});

// UT-STAGE-357: --dry-run and --new-study are read independently of their position in argv.
test('UT-STAGE-357: readStudyConfig reads --dry-run and --new-study from argv', () => {
  const result = readStudyConfig(BASE_ENV, ['--new-study', '--dry-run']);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.config.dryRun, true);
    assert.equal(result.config.newStudy, true);
  }
});

test('readStudyConfig reads a valid PRECISE_MED_G2 override, ignores an invalid one', () => {
  const adjusted = readStudyConfig({ ...BASE_ENV, PRECISE_MED_G2: 'adjusted' });
  const bogus = readStudyConfig({ ...BASE_ENV, PRECISE_MED_G2: 'nonsense' });
  assert.equal(adjusted.ok && adjusted.config.g2Override, 'adjusted');
  assert.equal(bogus.ok && bogus.config.g2Override, null);
});

test('hasFlag finds a flag anywhere in argv, order-independent', () => {
  assert.equal(hasFlag(['--dry-run', '--new-study'], '--new-study'), true);
  assert.equal(hasFlag([], '--new-study'), false);
});
