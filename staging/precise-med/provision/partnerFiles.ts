import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { uploadDataset } from './datasetUpload';
import type { ActingClient, IdentityKey } from './httpActor';
import type { PartnerKey } from './types';

/**
 * FR17 — upload the three partner files (§10.1) into the consortium
 * workspace, `sourceSystem` naming the partner layer, and "SHALL NOT create
 * any project or link any dataset to a project" — this module calls only
 * `uploadDataset` (initiate/PUT/finalize), never a project-link route.
 */
const PARTNER_FILES: Record<PartnerKey, { filename: string; label: string }> = {
  metabolomics: { filename: 'metabolomics.csv', label: 'PRECISE-MED metabolomics partner layer' },
  mrs: { filename: 'mrs.csv', label: 'PRECISE-MED MRS partner layer' },
  pgx: { filename: 'pgx.csv', label: 'PRECISE-MED PGx partner layer' },
};

export interface PartnerUploadResult {
  datasetId: string;
  fileHash: string;
}

export async function uploadPartnerFile(client: ActingClient, actor: IdentityKey, consortiumWorkspaceId: string, dir: string, key: PartnerKey): Promise<PartnerUploadResult> {
  const { filename, label } = PARTNER_FILES[key];
  const bytes = readFileSync(join(dir, 'data', 'partners', filename));
  const uploaded = await uploadDataset(client, actor, consortiumWorkspaceId, bytes, {
    originalFilename: filename,
    contentType: 'text/csv',
    sourceSystem: label,
  });
  return { datasetId: uploaded.datasetId, fileHash: uploaded.fileHash };
}
