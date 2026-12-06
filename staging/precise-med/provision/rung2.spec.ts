import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRung2UploadMeta, copyHashMatchesOrigin, originNotes } from './rung2';
import type { OriginPointer } from './rung2';

const ORIGIN: OriginPointer = {
  organizationId: 'org-krk',
  workspaceId: 'ws-krk',
  datasetId: 'ds-krk',
  version: 3,
  fileHash: 'abc123',
  sharedBy: 'user-lead',
  sharedAt: '2026-12-06T10:00:00.000Z',
};

// UT-STAGE-331
test('originNotes renders every FR16 field in the declared order', () => {
  assert.equal(
    originNotes(ORIGIN),
    'origin org=org-krk workspace=ws-krk dataset=ds-krk version=3 fileHash=abc123 sharedBy=user-lead sharedAt=2026-12-06T10:00:00.000Z',
  );
});

// UT-STAGE-332
test('buildRung2UploadMeta names the centre in sourceSystem and fixes the pipeline name', () => {
  const meta = buildRung2UploadMeta('krakow', 'krakow-promoted-v3.csv', ORIGIN, 'site-consortium-krk');
  assert.equal(meta.sourceSystem, 'PRECISE-MED Krakow centre workspace');
  assert.equal(meta.pipelineName, 'precise-med-rung2-copy');
  assert.equal(meta.pipelineVersion, '3');
  assert.match(meta.notes, /^origin /);
});

// UT-STAGE-333
test('buildRung2UploadMeta uses the Malaga label for the malaga centre', () => {
  const meta = buildRung2UploadMeta('malaga', 'malaga-promoted-v1.csv', { ...ORIGIN, version: 1 }, 'site-consortium-mal');
  assert.equal(meta.sourceSystem, 'PRECISE-MED Malaga centre workspace');
});

// UT-STAGE-438 (review round 1, finding 6) — the consortium site travels on
// the upload meta so `datasetUpload.ts` tags it in the initiate call, never
// a dead second `PATCH .../site`.
test('buildRung2UploadMeta carries the consortium siteId onto the upload meta (FR16)', () => {
  const meta = buildRung2UploadMeta('krakow', 'krakow-promoted-v3.csv', ORIGIN, 'site-consortium-krk');
  assert.equal(meta.siteId, 'site-consortium-krk');
});

// UT-STAGE-334
test('copyHashMatchesOrigin is true only for an exact hash match', () => {
  assert.equal(copyHashMatchesOrigin('abc123', ORIGIN), true);
  assert.equal(copyHashMatchesOrigin('different', ORIGIN), false);
});
