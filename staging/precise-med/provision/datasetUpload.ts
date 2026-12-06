import { resolveDuplicateDatasetId } from './decisions';
import { sha256Hex } from './manifestVerify';
import { requireOk, requireSuccess, workspaceHeaders, type ActingClient, type IdentityKey } from './httpActor';
import { ExitCode, ProvisionError } from './types';

/**
 * Shared dataset-upload flow for `rung2Copy.ts` and `partnerFiles.ts`:
 * initiate (presigned PUT) -> PUT bytes -> finalize. Traced the same as
 * `staging/steps/datasetIngestion.ts`: initiate/finalize are gateway calls
 * on `DatasetsProxyController` (`datasets.controller.ts:116,125-126`,
 * class-guarded `WorkspaceGuard` + `@RequireWorkspace()` — needs
 * `X-Workspace-Id`, review round 1), the PUT is the one direct-to-S3 call
 * outside `RestClient` on purpose (NFR3 governs the gateway surface, not a
 * self-authenticating presigned URL).
 *
 * Live-run finding (beyond the original 7) — EC3's 409
 * `DUPLICATE_DATASET_CONTENT` is thrown by `finalizeUpload`
 * (`datasets.service.ts:270-279` `findDuplicateByContentHash`, called from
 * inside `finalizeUpload`, ~line 262), never by `initiate`: the content hash
 * is only known once the bytes are HEAD/GET-read back from S3, which never
 * happens before finalize. The pre-fix code checked for the 409 on
 * `initiate`'s response — a call that can 201 on every retry (a NEW pending
 * dataset row + S3 object each time) and only fails at `finalize`, which was
 * sending `requireSuccess` unconditionally and crashing on a legitimate
 * dedup hit. `siteId` (FR16) travels on the SAME initiate body —
 * `InitiateUploadBodyDto` (`dataset-write.dto.ts:31`) whitelists it — so a
 * rung-2 copy is tagged in the one call that creates it, never a second
 * `PATCH .../site` round-trip.
 */
export interface UploadMeta {
  originalFilename: string;
  contentType: string;
  sourceSystem: string;
  pipelineName?: string;
  pipelineVersion?: string;
  notes?: string;
  siteId?: string;
}

export interface UploadedDataset {
  datasetId: string;
  fileHash: string;
  reused: boolean;
}

export async function uploadDataset(client: ActingClient, actor: IdentityKey, workspaceId: string, bytes: Buffer, meta: UploadMeta): Promise<UploadedDataset> {
  const existingId = await findExistingUpload(client, actor, workspaceId, meta.originalFilename, sha256Hex(bytes));
  if (existingId) return { datasetId: existingId, fileHash: sha256Hex(bytes), reused: true };
  const initiated = await initiateUpload(client, actor, workspaceId, meta);
  await putBytes(initiated.presignedUrl, bytes, meta.contentType);
  const finalized = await finalizeUpload(client, actor, workspaceId, initiated.id);
  if ('existingDatasetId' in finalized) {
    return { datasetId: finalized.existingDatasetId, fileHash: sha256Hex(bytes), reused: true };
  }
  return { datasetId: initiated.id, fileHash: sha256Hex(bytes), reused: false };
}

interface ListedDataset {
  id: string;
  originalFilename?: string;
  rawFileHash?: string | null;
  availability?: string;
}

/**
 * AXI-2908 (NFR6, live-run finding). The finalize-time dedup (EC3) still
 * leaves one soft-deleted, `failed` placeholder row per re-upload: `initiate`
 * creates it and `refuseDuplicateUpload` (`datasets.service.ts:~370-412`)
 * only tombstones it. On the demo stack every provisioning re-run added five
 * such rows (2 copies + 3 partner files). So, before initiating, look the
 * dataset up by name and reuse an available one whose server-computed raw
 * hash (`datasets.service.ts:261`, `sha256:<hex>` of the stored bytes,
 * served by `mapToResponse` as `rawFileHash`) equals the local bytes' hash.
 * Route: `GET /workspaces/:ws/datasets?search=` (`datasets.controller.ts:116,
 * 213-261`, `search` = `originalFilename contains`, `datasets.service.ts:493`),
 * a `{data, meta}` envelope (`createPaginatedResult`). No match → the
 * initiate/PUT/finalize path runs unchanged, so the finalize 409 stays the
 * backstop.
 */
export function pickExistingUpload(rows: readonly ListedDataset[], originalFilename: string, sha256: string): string | undefined {
  const wanted = `sha256:${sha256}`;
  return rows.find((r) => r.originalFilename === originalFilename && r.rawFileHash === wanted && r.availability === 'available')?.id;
}

async function findExistingUpload(client: ActingClient, actor: IdentityKey, workspaceId: string, originalFilename: string, sha256: string): Promise<string | undefined> {
  const res = await client.as<{ data?: ListedDataset[] }>(
    actor,
    'GET',
    `/api/v1/workspaces/${workspaceId}/datasets?search=${encodeURIComponent(originalFilename)}&page=1&limit=100`,
    undefined,
    workspaceHeaders(workspaceId),
  );
  const body = requireOk(res, `listing datasets named "${originalFilename}"`);
  return pickExistingUpload(body.data ?? [], originalFilename, sha256);
}

async function initiateUpload(
  client: ActingClient,
  actor: IdentityKey,
  workspaceId: string,
  meta: UploadMeta,
): Promise<{ id: string; presignedUrl: string }> {
  const res = await client.as<{ dataset: { id: string }; presignedUrl: string }>(
    actor,
    'POST',
    `/api/v1/workspaces/${workspaceId}/datasets`,
    meta,
    workspaceHeaders(workspaceId),
  );
  const body = requireOk(res, `initiating upload of "${meta.originalFilename}"`);
  return { id: body.dataset.id, presignedUrl: body.presignedUrl };
}

async function putBytes(presignedUrl: string, bytes: Buffer, contentType: string): Promise<void> {
  const res = await fetch(presignedUrl, { method: 'PUT', headers: { 'content-type': contentType }, body: new Uint8Array(bytes) });
  if (!res.ok) throw new Error(`S3 upload of dataset bytes failed (status ${res.status})`);
}

/**
 * EC3 — `finalizeUpload` (`datasets.service.ts:246-300`) is where the
 * content hash is actually computed and compared; a 409
 * `DUPLICATE_DATASET_CONTENT` here (never on `initiate`) names the pre-
 * existing dataset to reuse instead (the just-created placeholder row is
 * soft-deleted server-side, `refuseDuplicateUpload`, `datasets.service.ts:
 * ~370-412`).
 */
async function finalizeUpload(
  client: ActingClient,
  actor: IdentityKey,
  workspaceId: string,
  datasetId: string,
): Promise<{ existingDatasetId: string } | { ok: true }> {
  const res = await client.as(actor, 'PATCH', `/api/v1/workspaces/${workspaceId}/datasets/${datasetId}/finalize`, undefined, workspaceHeaders(workspaceId));
  if (res.status === 409) {
    const existingDatasetId = resolveDuplicateDatasetId(res.status, res.body as { errorCode?: string; details?: { existingDatasetId?: string } });
    if (existingDatasetId) return { existingDatasetId };
    throw new ProvisionError(ExitCode.ContractMismatch, `dataset finalize 409 with no reusable existingDatasetId: ${res.raw}`);
  }
  requireSuccess(res, `finalizing dataset ${datasetId}`);
  return { ok: true };
}
