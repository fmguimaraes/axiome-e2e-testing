import { ensurePublishedSchema } from './schema';
import { ensureTimepoints, type TimepointIds } from './timepoints';
import { ensureSubjectsAndRows } from './subjectsAndRows';
import { ensurePromotion, verifyPromotedFileShape } from './promotion';
import { requireOk, workspaceHeaders, type ActingClient, type IdentityKey } from './httpActor';
import type { CentreKey, ParticipantRecordRow, SubjectSchemaColumn } from './types';

/** FR13/FR14 — the per-centre schema/timepoints/subjects/rows/promotion
 *  sequence, run once for Kraków and once for Málaga with the same actor
 *  and the same schema content. */
export interface CentreProvisionResult {
  centre: CentreKey;
  schema: { id: string; version: number };
  timepoints: TimepointIds;
  subjectCount: number;
  recordCount: number;
  promotion: { promotionId: string; datasetId: string; version: number; fileHash: string };
}

export async function provisionCentre(
  client: ActingClient,
  actor: IdentityKey,
  centre: CentreKey,
  workspaceId: string,
  schemaColumns: SubjectSchemaColumn[],
  rows: ParticipantRecordRow[],
): Promise<CentreProvisionResult> {
  const schema = await ensurePublishedSchema(client, actor, workspaceId, schemaColumns);
  const timepoints = await ensureTimepoints(client, actor, workspaceId);
  const { subjectCount, recordCount, subjectIds, anyRecordChanged } = await ensureSubjectsAndRows(client, actor, workspaceId, timepoints, rows, schemaColumns);
  // FR14 — "reuse the latest promotion when no record changed since it":
  // pass a change timestamp only when THIS run actually wrote something;
  // `undefined` lets `shouldReusePromotion` (decisions.ts) take the reuse
  // branch. Passing "now" unconditionally (the pre-fix behaviour) would
  // defeat reuse on every re-run and violate NFR6.
  const promotion = await ensurePromotion(client, actor, workspaceId, subjectIds, anyRecordChanged ? new Date().toISOString() : undefined);
  await verifyPromotedDataset(client, actor, workspaceId, promotion.datasetId, subjectCount * Object.keys(timepoints).length);
  return { centre, schema: { id: schema.id, version: schema.version }, timepoints, subjectCount, recordCount, promotion };
}

/** Download response per `generateDownloadUrl` (`datasets.service.ts:624-648`):
 *  `{url, expiresIn}`, not `downloadUrl`. Needs `X-Workspace-Id` (review round 1). */
async function verifyPromotedDataset(client: ActingClient, actor: IdentityKey, workspaceId: string, datasetId: string, expectedRowCount: number): Promise<void> {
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
  verifyPromotedFileShape(await file.text(), expectedRowCount);
}
