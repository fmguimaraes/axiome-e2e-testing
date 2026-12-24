import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { signatory } from '../AXI-3013/harness/reports';
import { certify, claimOf, openCard, overviewOf, statuses, stepOf, type Passport } from './harness/passport';
import { FROZEN_FILE, numberIn, Passports, WRONG } from './harness/number';
import { wordsOf } from './harness/pdf';

/** What the stack was started with (SCENARIOS.md, "Test record"): a record that must not count, and why. */
const REFUSED = {
  only_test_record: 'Only a test record exists for this version of the method, and a test record proves nothing.',
  only_study_record: 'Only a record of one study exists for this version of the method.',
} as const;
const GAP = process.env.PASSPORT_REFUSED_RECORD as keyof typeof REFUSED | undefined;

/** AXI-3333: a validation record that proves nothing. A chain of its own: the stack of the other passport tests accepts test records. */
test.describe('The passport of a number whose validation record does not count', { tag: ['@SI-088', '@SI-091', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!GAP, 'needs a stack whose validation record must be refused: set PASSPORT_REFUSED_RECORD to only_test_record or only_study_record');
  test.describe.configure({ timeout: 240_000 });

  test(`AC17 FR29 AXI-3333 — a record that must not count (${GAP}) leaves the step missing, says why, and proves nothing on the card and the certificate`, async ({ page }, info) => {
    const passports = await Passports.start('Age by arm');
    try {
      const at = await passports.checked('Refused record');
      const passport = await numberIn(at);
      expect(statuses(passport)).toMatchObject({ run: 'verified', snapshot: 'verified', method_validation: 'missing' });
      expect(stepOf(passport, 'method_validation')).not.toHaveProperty('recordKind');
      expect(stepOf(passport, 'method_validation').entries[0].reason).toBe(GAP);
      expect(passport.provenEndToEnd).toBe(false);
      const overview = await overviewOf(at);
      expect(overview.coverage).toMatchObject({ provenToTable: 2, provenEndToEnd: 0 });
      expect(overview).not.toHaveProperty('methodRecords');

      await openCard(page, at, /^0\.03/);
      const step = page.getByTestId('passport-step-method_validation');
      await expect(step).toHaveAttribute('data-status', 'missing');
      await expect(step).toContainText(REFUSED[GAP!]);

      const { id } = await certify(at, [(await claimOf(at, WRONG)).id]);
      const { content } = await at.space.get<{ content: { passportCoverage: object } }>(`/certificates/${id}`);
      expect(content.passportCoverage).toMatchObject({ provenEndToEnd: 0 });
      expect(content.passportCoverage).not.toHaveProperty('methodRecords');
      const file = await passports.person.api.get(at.space.path(`/certificates/${id}/file?format=pdf`));
      writeFileSync(info.outputPath('certificate.pdf'), await file.body());
      expect(wordsOf(info.outputPath('certificate.pdf'))).not.toContain('Test record');
    } finally {
      await passports.close();
    }
  });

  test('AC17 NFR2 AXI-3333 — a version frozen while test records were accepted keeps its chain after the setting is switched off', async () => {
    test.skip(!FROZEN_FILE || !existsSync(FROZEN_FILE), 'needs the version that number-passport-record.spec.ts froze on this stack before the setting was switched off: set PASSPORT_FROZEN_FILE for both runs');
    const { path, passport: before } = JSON.parse(readFileSync(FROZEN_FILE!, 'utf8')) as { path: string; passport: Passport };
    const person = await signatory();
    try {
      const answer = await person.api.get(path);
      expect(answer.ok(), await answer.text()).toBe(true);
      const now = (await answer.json()) as Passport;
      expect(stepOf(now, 'method_validation')).toMatchObject({ status: 'verified', recordKind: 'test' });
      expect(now.steps).toEqual(before.steps);
      expect(now.provenEndToEnd).toBe(true);
    } finally {
      await person.api.dispose();
    }
  });
});
