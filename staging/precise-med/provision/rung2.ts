import type { CentreKey } from './types';

/**
 * FR16 (D7 option B, rung 2) — pure construction of the upload metadata and
 * the origin pointer string for a centre's promoted-dataset copy into the
 * consortium workspace. The actual download/upload/tag calls live in
 * `copyPromotedDatasetToConsortium.ts`.
 */
export interface OriginPointer {
  organizationId: string;
  workspaceId: string;
  datasetId: string;
  version: number;
  fileHash: string;
  sharedBy: string;
  sharedAt: string;
}

const CENTRE_LABEL: Record<CentreKey, string> = { krakow: 'Krakow', malaga: 'Malaga' };

export function originNotes(origin: OriginPointer): string {
  return `origin org=${origin.organizationId} workspace=${origin.workspaceId} dataset=${origin.datasetId} version=${origin.version} fileHash=${origin.fileHash} sharedBy=${origin.sharedBy} sharedAt=${origin.sharedAt}`;
}

export interface Rung2UploadMeta {
  originalFilename: string;
  contentType: string;
  sourceSystem: string;
  pipelineName: string;
  pipelineVersion: string;
  notes: string;
  siteId: string;
}

/** FR16 — `sourceSystem`/`pipelineName`/`pipelineVersion`/`notes` for the
 *  rung-2 upload, byte-identical content, re-tagged metadata only.
 *  `siteId` (consortium site, never the centre-org site) tags the copy on
 *  the SAME initiate call — review round 1 (finding 6): the dedicated
 *  `tagDatasetSite`/`PATCH .../site` round-trip was dead code, never called. */
export function buildRung2UploadMeta(centre: CentreKey, originalFilename: string, origin: OriginPointer, consortiumSiteId: string): Rung2UploadMeta {
  return {
    originalFilename,
    contentType: 'text/csv',
    sourceSystem: `PRECISE-MED ${CENTRE_LABEL[centre]} centre workspace`,
    pipelineName: 'precise-med-rung2-copy',
    pipelineVersion: String(origin.version),
    notes: originNotes(origin),
    siteId: consortiumSiteId,
  };
}

/** FR16 — "verify the copy's `fileHash` equals the origin's". Pure check. */
export function copyHashMatchesOrigin(copyHash: string, origin: OriginPointer): boolean {
  return copyHash === origin.fileHash;
}
