import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from './csv';

// UT-STAGE-309
test('parseCsv maps the header onto every row', () => {
  const rows = parseCsv('subject_id,timepoint,site\nKRK-001,baseline,Krakow\nKRK-001,week8,Krakow\n');
  assert.deepEqual(rows, [
    { subject_id: 'KRK-001', timepoint: 'baseline', site: 'Krakow' },
    { subject_id: 'KRK-001', timepoint: 'week8', site: 'Krakow' },
  ]);
});

// UT-STAGE-310
test('parseCsv reads an empty cell as the empty string (missing), never undefined', () => {
  const rows = parseCsv('subject_id,timepoint,olz_ng_ml\nKRK-001,baseline,\n');
  assert.equal(rows[0].olz_ng_ml, '');
});

// UT-STAGE-311
test('parseCsv on header-only input returns no rows', () => {
  assert.deepEqual(parseCsv('subject_id,timepoint\n'), []);
});

// UT-STAGE-312
test('parseCsv on empty input returns no rows', () => {
  assert.deepEqual(parseCsv(''), []);
});
