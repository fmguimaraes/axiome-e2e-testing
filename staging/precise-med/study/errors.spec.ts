import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StopRun, gapRow, nextGapId, recordStopRunGap, stopBlocked, stopIfRetired, stopMismatch, withGapInserted } from './errors';

// UT-STAGE-350: stopMismatch carries exit code 1 and names the step.
test('UT-STAGE-350: stopMismatch builds a StopRun with exit code 1', () => {
  const err = stopMismatch('8 launch', 'value differs');
  assert.ok(err instanceof StopRun);
  assert.equal(err.exitCode, 1);
  assert.match(err.message, /^8 launch: value differs$/);
});

// UT-STAGE-351: stopBlocked carries exit code 3.
test('UT-STAGE-351: stopBlocked builds a StopRun with exit code 3', () => {
  const err = stopBlocked('4 variables', 'route not served yet');
  assert.equal(err.exitCode, 3);
});

test('stopIfRetired does nothing below a 410', () => {
  assert.doesNotThrow(() => stopIfRetired('4 variables', 200, '/semantic-profiles/projects/:p/extensions'));
});

// UT-STAGE-352: a 410 with no successor stops, blocked, naming the route (EC13).
test('UT-STAGE-352: stopIfRetired stops on 410 with no successor', () => {
  assert.throws(() => stopIfRetired('4 variables', 410, '/semantic-profiles/projects/:p/extensions'), StopRun);
});

test('stopIfRetired is silent when a successor is configured (the additions-profile route is used instead)', () => {
  assert.doesNotThrow(() => stopIfRetired('4 variables', 410, '/extensions', 'additions-profile'));
});

test('gapRow renders id, short name, origin item and evidence in order', () => {
  const row = gapRow({ id: 'G22', shortName: 'Save-as-workflow refused', originItem: '4', evidence: 'run-trace.json step 10' });
  assert.equal(row, '| G22 | Save-as-workflow refused | 4 | — | run-trace.json step 10 |');
});

test('nextGapId is one past the highest existing id, never below G22', () => {
  assert.equal(nextGapId('| G1 | ... |\n| G21 | ... |'), 'G22');
  assert.equal(nextGapId('| G1 | ... |\n| G21 | ... |\n| G23 | ... |'), 'G24');
});

// UT-STAGE-353: withGapInserted appends right after the G21 row, leaving everything else untouched.
test('UT-STAGE-353: withGapInserted appends after G21 without reordering', () => {
  const before = '| ID | Gap |\n| G21 | last fixed gap |\n\n## Not gaps\n';
  const { text, id } = withGapInserted(before, { shortName: 'x', originItem: '4', evidence: 'y' });
  assert.equal(id, 'G22');
  assert.ok(text.includes('| G21 | last fixed gap |\n| G22 | x | 4 | — | y |\n\n## Not gaps'));
});

// UT-STAGE-400: FR38 — an exit-3 refusal records a gap (G22+) before the run exits.
test('UT-STAGE-400: recordStopRunGap records a gap for an exit-3 platform refusal', () => {
  const recorded: Array<{ shortName: string; originItem: string; evidence: string }> = [];
  const outcome = recordStopRunGap(stopBlocked('apply workflow', 'EC17: must-contain refused'), (gap) => {
    recorded.push(gap);
    return 'G22';
  });
  assert.equal(outcome.exitCode, 3);
  assert.equal(outcome.gapId, 'G22');
  assert.equal(recorded.length, 1);
  assert.match(recorded[0].evidence, /EC17: must-contain refused/);
});

// UT-STAGE-401: a value stop (exit 1) records NO gap — it names a difference the run already reports.
test('UT-STAGE-401: recordStopRunGap records no gap for an exit-1 value stop', () => {
  let calls = 0;
  const outcome = recordStopRunGap(stopMismatch('8 launch', 'rho differs'), () => {
    calls += 1;
    return 'G99';
  });
  assert.equal(outcome.exitCode, 1);
  assert.equal(outcome.gapId, null);
  assert.equal(calls, 0);
});
