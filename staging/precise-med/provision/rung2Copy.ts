import { requireOk, workspaceHeaders, type ActingClient, type IdentityKey } from './httpActor';
import { uploadDataset } from './datasetUpload';
import { buildRung2UploadMeta, copyHashMatchesOrigin, type OriginPointer } from './rung2';
import { ExitCode, ProvisionError, type CentreKey } from './types';

/**
 * FR16 (D7 option B, rung 2) — download each centre's promoted dataset and
 * re-upload the unchanged bytes into the consortium workspace with the
 * origin pointer in `notes`, tagged with its consortium site (finding 6).
 * Download route: `GET /api/v1/workspaces/:id/datasets/:id/download`
 * (`datasets.controller.ts:302-318`, needs `X-Workspace-Id` — class-guarded
 * `WorkspaceGuard`, review round 1). Response shape per
 * `generateDownloadUrl` (`datasets.service.ts:624-648`): `{url, expiresIn}`
 * — there is no `downloadUrl` field.
 */
export interface Rung2CopyResult {
  datasetId: string;
  fileHash: string;
  action: 'created' | 'reused';
}

export async function copyPromotedDatasetToConsortium(
  client: ActingClient,
  actor: IdentityKey,
  centre: CentreKey,
  consortiumWorkspaceId: string,
  origin: OriginPointer,
  originalFilename: string,
  consortiumSiteId: string,
): Promise<Rung2CopyResult> {
  const bytes = await downloadDataset(client, actor, origin.workspaceId, origin.datasetId);
  const meta = buildRung2UploadMeta(centre, originalFilename, origin, consortiumSiteId);
  const uploaded = await uploadDataset(client, actor, consortiumWorkspaceId, bytes, meta);
  if (!copyHashMatchesOrigin(uploaded.fileHash, origin)) {
    throw new ProvisionError(ExitCode.ContractMismatch, `rung-2 copy hash ${uploaded.fileHash} does not equal origin hash ${origin.fileHash} for centre ${centre}`);
  }
  return { datasetId: uploaded.datasetId, fileHash: uploaded.fileHash, action: uploaded.reused ? 'reused' : 'created' };
}

async function downloadDataset(client: ActingClient, actor: IdentityKey, workspaceId: string, datasetId: string): Promise<Buffer> {
  const res = await client.as<{ url: string; expiresIn: number }>(
    actor,
    'GET',
    `/api/v1/workspaces/${workspaceId}/datasets/${datasetId}/download`,
    undefined,
    workspaceHeaders(workspaceId),
  );
  const { url } = requireOk(res, `generating a download URL for dataset ${datasetId}`);
  const file = await fetch(url);
  if (!file.ok) throw new Error(`downloading dataset ${datasetId} bytes failed (status ${file.status})`);
  return Buffer.from(await file.arrayBuffer());
}
