import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideNameCollision, resolveDuplicateDatasetId, rowUnchanged, shouldReusePromotion } from './decisions';
import type { SubjectSchemaColumn } from './types';

const AGE_COLUMN: SubjectSchemaColumn = { key: 'age', label: 'Age', type: 'number', required: true };
const SITE_COLUMN: SubjectSchemaColumn = { key: 'site', label: 'Site', type: 'enum', required: true, enumValues: ['Krakow', 'Malaga'] };
const columnsByKey = new Map<string, SubjectSchemaColumn>([
  ['age', AGE_COLUMN],
  ['site', SITE_COLUMN],
]);

// UT-STAGE-313
test('decideNameCollision creates when nothing is found', () => {
  assert.equal(decideNameCollision(undefined), 'create');
});

// UT-STAGE-314
test('decideNameCollision reuses an accessible match', () => {
  assert.equal(decideNameCollision({ id: '1', accessible: true }), 'reuse');
});

// UT-STAGE-315
test('decideNameCollision refuses an inaccessible match rather than suffixing a new name (EC15)', () => {
  assert.equal(decideNameCollision({ id: '1', accessible: false }), 'refuse_inaccessible');
});

// UT-STAGE-316 (review round 1 live-run finding) — stored cells are
// `{state, value}` (`SubjectDataRowResponse.cells`,
// `subject-row.patterns.ts:30-44`), never flat strings; a `number` column's
// CSV string must coerce before comparison (`subject-row.validator.ts:124-125`).
test('rowUnchanged is true when every file column matches the stored cell', () => {
  const unchanged = rowUnchanged(
    { subject_id: 'KRK-001', timepoint: 'baseline', site: 'Krakow', age: '40' },
    { site: { state: 'present', value: 'Krakow' }, age: { state: 'present', value: 40 } },
    columnsByKey,
  );
  assert.equal(unchanged, true);
});

// UT-STAGE-317
test('rowUnchanged is false when one column differs', () => {
  const unchanged = rowUnchanged(
    { subject_id: 'KRK-001', timepoint: 'baseline', site: 'Krakow', age: '40' },
    { site: { state: 'present', value: 'Krakow' }, age: { state: 'present', value: 41 } },
    columnsByKey,
  );
  assert.equal(unchanged, false);
});

// UT-STAGE-318 — an empty file cell maps to `missing_unknown`; a stored row
// with no entry for that key is treated as the same missing state.
test('rowUnchanged treats an empty file cell and a missing stored cell as equal', () => {
  const unchanged = rowUnchanged({ subject_id: 'KRK-001', timepoint: 'baseline', age: '' }, {}, columnsByKey);
  assert.equal(unchanged, true);
});

// UT-STAGE-319
test('rowUnchanged never compares subject_id or timepoint as data columns', () => {
  const unchanged = rowUnchanged(
    { subject_id: 'KRK-001', timepoint: 'baseline' },
    { subject_id: { state: 'present', value: 'DIFFERENT' } as never, timepoint: { state: 'present', value: 'week8' } as never },
    columnsByKey,
  );
  assert.equal(unchanged, true);
});

// UT-STAGE-320
test('shouldReusePromotion is false with no prior promotion', () => {
  assert.equal(shouldReusePromotion(undefined, '2026-12-01T00:00:00Z'), false);
});

// UT-STAGE-321
test('shouldReusePromotion is true when no record changed after the promotion', () => {
  assert.equal(shouldReusePromotion('2026-12-02T00:00:00Z', '2026-12-01T00:00:00Z'), true);
});

// UT-STAGE-322
test('shouldReusePromotion is false when a record changed after the promotion', () => {
  assert.equal(shouldReusePromotion('2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z'), false);
});

// UT-STAGE-323
test('shouldReusePromotion is true with a promotion and no records at all', () => {
  assert.equal(shouldReusePromotion('2026-12-01T00:00:00Z', undefined), true);
});

// UT-STAGE-324 (live-run finding: the gateway's `AllExceptionsFilter`
// surfaces the service `code` under the body's `errorCode`, never `code`
// itself — `libs/common/src/filters/http-exception.filter.ts:35-140`).
test('resolveDuplicateDatasetId extracts the existing id on a 409 DUPLICATE_DATASET_CONTENT', () => {
  const id = resolveDuplicateDatasetId(409, { errorCode: 'DUPLICATE_DATASET_CONTENT', details: { existingDatasetId: 'ds-1' } });
  assert.equal(id, 'ds-1');
});

// UT-STAGE-325
test('resolveDuplicateDatasetId returns undefined for an unrelated 409', () => {
  assert.equal(resolveDuplicateDatasetId(409, { errorCode: 'SOMETHING_ELSE' }), undefined);
});

// UT-STAGE-326
test('resolveDuplicateDatasetId returns undefined for a non-409 status', () => {
  assert.equal(resolveDuplicateDatasetId(403, { errorCode: 'DUPLICATE_DATASET_CONTENT', details: { existingDatasetId: 'ds-1' } }), undefined);
});
