import { shouldReusePromotion } from './decisions';
import { requireOk, workspaceHeaders, type ActingClient, type IdentityKey } from './httpActor';
import { sha256Hex } from './manifestVerify';
import { ExitCode, ProvisionError } from './types';

/**
 * FR14 — promote the 80 records into one participant x visit dataset per
 * centre; "verify the promoted file has 80 rows and a header starting
 * `subject_id,timepoint,timestamp`".
 *
 * Route: `POST /api/v1/workspaces/:id/subjects/promotions`
 * (`subject-promotions.controller.ts:82-105`, class-guarded `WorkspaceGuard`
 * + `@RequireWorkspace()` — needs `X-Workspace-Id`, review round 1). Its
 * response (`SubjectPromotionResponse` via `toResponse`,
 * `subject-promotion.service.ts:547-567`) is `{id, workspaceId, datasetId,
 * schemaId, schemaVersion, subjectIds, filter, columnKeys, rowCount,
 * createdBy, createdAt, dataset: {id, originalFilename, availability,
 * sourceSystem}}` — there is NO `datasetVersion`/`fileHash` on it (finding
 * 4). Both are read off the promoted dataset itself,
 * `GET /api/v1/workspaces/:id/datasets/:id` (`datasets.controller.ts:287`,
 * response shape `mapToResponseWithIngestion`/`mapToResponse`,
 * `datasets.service.ts:1268-1308` — `version`, `fileHash`).
 *
 * Finding 7 — `GET /api/v1/workspaces/:id/subjects/promotions?limit=1` is
 * not a route (`subject-promotions.controller.ts` declares only `POST`,
 * `GET :promotionId/lineage` and `GET by-dataset/:datasetId/deleted-
 * subjects`; none lists promotions). The chosen reuse-detection mechanism
 * (recorded here and in the dev epic context): every promoted dataset's
 * `originalFilename` is the constant `PROMOTION_FILENAME =
 * 'subjects_promotion.csv'` (`subject-promotion.service.ts:35`) and it is
 * NOT tagged `sourceSystem='synthetic'`, so it stays in the DEFAULT
 * (`origin=uploaded`) listing. `GET /api/v1/workspaces/:id/datasets
 * ?search=subjects_promotion.csv&limit=1`, ordered `createdAt desc` by the
 * service's own default (`datasets.service.ts:538-543`), finds the latest
 * promoted dataset directly — no promotion-id lookup needed. On reuse the
 * manifest's `promotion.id` is populated with that DATASET's id (there is
 * no promotion-id-bearing list/lookup route) — a deliberate, named
 * deviation from a literal promotion-record id, not a silent invention.
 */
export interface PromotionResult {
  promotionId: string;
  datasetId: string;
  version: number;
  fileHash: string;
  action: 'created' | 'reused';
}

const PROMOTION_FILENAME_SEARCH = 'subjects_promotion.csv';

interface LatestPromotionDataset {
  id: string;
  createdAt: string;
  version: number;
  fileHash: string | null;
}

export async function ensurePromotion(
  client: ActingClient,
  actor: IdentityKey,
  workspaceId: string,
  subjectIds: string[],
  lastRecordChangeAt: string | undefined,
): Promise<PromotionResult> {
  const latest = await findLatestPromotedDataset(client, actor, workspaceId);
  if (shouldReusePromotion(latest?.createdAt, lastRecordChangeAt)) {
    return reuseResult(client, actor, workspaceId, latest!);
  }
  const created = await createPromotion(client, actor, workspaceId, subjectIds);
  return { ...created, action: 'created' };
}

// Same G23 gap as `readPromotedDataset` — the LIST envelope's `fileHash` is
// also always null for a promotion-created dataset, so reuse falls back to
// the same client-side download-and-hash.
async function reuseResult(client: ActingClient, actor: IdentityKey, workspaceId: string, latest: LatestPromotionDataset): Promise<PromotionResult> {
  const fileHash = latest.fileHash ?? (await downloadAndHash(client, actor, workspaceId, latest.id));
  return { promotionId: latest.id, datasetId: latest.id, version: latest.version, fileHash, action: 'reused' };
}

async function findLatestPromotedDataset(client: ActingClient, actor: IdentityKey, workspaceId: string): Promise<LatestPromotionDataset | undefined> {
  const res = await client.as<{ data: LatestPromotionDataset[] }>(
    actor,
    'GET',
    `/api/v1/workspaces/${workspaceId}/datasets?search=${encodeURIComponent(PROMOTION_FILENAME_SEARCH)}&limit=1`,
    undefined,
    workspaceHeaders(workspaceId),
  );
  return (res.body?.data ?? [])[0];
}

async function createPromotion(
  client: ActingClient,
  actor: IdentityKey,
  workspaceId: string,
  subjectIds: string[],
): Promise<Omit<PromotionResult, 'action'>> {
  const res = await client.as<{ id: string; datasetId: string }>(
    actor,
    'POST',
    `/api/v1/workspaces/${workspaceId}/subjects/promotions`,
    { subjectIds, reason: 'PRECISE-MED demo provisioning (AXI-2903)' },
    workspaceHeaders(workspaceId),
  );
  const body = requireOk(res, `promoting subjects in workspace ${workspaceId}`);
  const dataset = await readPromotedDataset(client, actor, workspaceId, body.datasetId);
  return { promotionId: body.id, datasetId: body.datasetId, version: dataset.version, fileHash: dataset.fileHash };
}

/**
 * NEW live-run finding (gap, not a script bug — proposed as G23) —
 * `Dataset.fileHash` is computed ONLY on the upload/finalize path
 * (`datasets.service.ts:261-297`'s `computeNormalizedFileHash`); the
 * promotion write path (`subject-promotion.service.ts`'s `datasetData`,
 * ~line 432-452) never sets it, so `GET .../datasets/:id` on a
 * promotion-created dataset always reports `fileHash: null`. There is no
 * client-visible route that backfills it. Worked around here exactly the
 * way `datasetUpload.ts`'s `uploadDataset` already reports a client-computed
 * `sha256Hex(bytes)` for its own upload — download the promoted dataset's
 * bytes and hash them locally, rather than trust the always-null field.
 */
async function readPromotedDataset(client: ActingClient, actor: IdentityKey, workspaceId: string, datasetId: string): Promise<{ version: number; fileHash: string }> {
  const res = await client.as<{ version: number; fileHash: string | null }>(
    actor,
    'GET',
    `/api/v1/workspaces/${workspaceId}/datasets/${datasetId}`,
    undefined,
    workspaceHeaders(workspaceId),
  );
  const dataset = requireOk(res, `reading promoted dataset ${datasetId}`);
  const fileHash = dataset.fileHash ?? (await downloadAndHash(client, actor, workspaceId, datasetId));
  return { version: dataset.version, fileHash };
}

async function downloadAndHash(client: ActingClient, actor: IdentityKey, workspaceId: string, datasetId: string): Promise<string> {
  const res = await client.as<{ url: string; expiresIn: number }>(
    actor,
    'GET',
    `/api/v1/workspaces/${workspaceId}/datasets/${datasetId}/download`,
    undefined,
    workspaceHeaders(workspaceId),
  );
  const { url } = requireOk(res, `generating a download URL for promoted dataset ${datasetId}`);
  const file = await fetch(url);
  if (!file.ok) throw new Error(`downloading promoted dataset ${datasetId} bytes failed (status ${file.status})`);
  return sha256Hex(Buffer.from(await file.arrayBuffer()));
}

/** FR14 — "verify the promoted file has 80 rows and a header starting
 *  `subject_id,timepoint,timestamp`". Pure check over the downloaded text. */
export function verifyPromotedFileShape(csvText: string, expectedRowCount: number): true {
  const lines = csvText.split('\n').filter((l) => l.length > 0);
  const header = lines[0] ?? '';
  if (!header.startsWith('subject_id,timepoint,timestamp')) {
    throw new ProvisionError(ExitCode.ContractMismatch, `promoted file header does not start "subject_id,timepoint,timestamp": "${header}"`);
  }
  const rowCount = lines.length - 1;
  if (rowCount !== expectedRowCount) {
    throw new ProvisionError(ExitCode.ContractMismatch, `promoted file has ${rowCount} rows, expected ${expectedRowCount}`);
  }
  return true;
}
