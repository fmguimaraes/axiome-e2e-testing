import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saidIn } from '../../tests/AXI-3013/harness/events';

/** UT-EVENTS-3018-001 .. 002: a search for a number in an event meets no digit that is there by chance. No network. */

const chance = {
  anonymous_id: '624444e6-1244-4244-8244-244244244244',
  session_id: '244244e6-1244-4244-8244-244244244244',
  ts_client: '2026-12-24T20:24:41.244Z',
  app_version: 'ab244cd',
};
const event = { event: 'results_draft_requested', ...chance, props: { draft_id: chance.anonymous_id, numbers: 9 } };

test('UT-EVENTS-3018-001: ids, the moment and the build are left out, and the rest is kept', () => {
  assert.doesNotMatch(saidIn([[event]]), /244/);
  assert.match(saidIn([[event]]), /results_draft_requested.*"numbers":9/);
});

test('UT-EVENTS-3018-002: the number is found in every other place, and in an id field that holds no id', () => {
  const leaks: object[] = [
    { props: { numbers: 244 } },
    { props: { note: '244 patients' } },
    { props: { deep: [{ value: '244' }] } },
    { anonymous_id: '244' },
    { props: { draft_id: 'draft of 244 patients' } },
    { ts_client: '244' },
    { app_version: 'v 244' },
    { event: 'results_244' },
  ];
  for (const leak of leaks) assert.match(saidIn([[{ ...event, ...leak }]]), /244/, JSON.stringify(leak));
});
