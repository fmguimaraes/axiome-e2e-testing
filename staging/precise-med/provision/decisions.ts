import type { ParticipantRecordRow, SubjectSchemaColumn } from './types';

/**
 * Live-run finding (beyond the original 7) — `SubjectRowCells`
 * (`libs/contracts/src/subject/subject-row-validation.patterns.ts:46-57`) is
 * `Record<string, {state: string; value?: unknown}>`, never a flat
 * `Record<string, string>`; `number`-typed columns require a real
 * `typeof value === 'number'` (`subject-row.validator.ts:124-125`), a plain
 * CSV string 400s. An empty CSV cell has no distinguishing reason in the
 * §10.1 fixture, so it maps to the generic `missing_unknown` state (never
 * `present` with an empty string — `validateTextValue`/`validateEnumValue`
 * both reject that as "value missing", `subject-row.validator.ts:140-152`).
 */
export function cellPayloadForColumn(column: SubjectSchemaColumn | undefined, raw: string): { state: string; value?: unknown } {
  if (raw === '' || raw === undefined) return { state: 'missing_unknown' };
  if (column?.type === 'number') {
    const n = Number(raw);
    if (Number.isFinite(n)) return { state: 'present', value: n };
  }
  return { state: 'present', value: raw };
}

export function rowToCellsPayload(fileRow: ParticipantRecordRow, columnsByKey: Map<string, SubjectSchemaColumn>): Record<string, { state: string; value?: unknown }> {
  const cells: Record<string, { state: string; value?: unknown }> = {};
  for (const [key, value] of Object.entries(fileRow)) {
    if (key === 'subject_id' || key === 'timepoint') continue;
    cells[key] = cellPayloadForColumn(columnsByKey.get(key), value);
  }
  return cells;
}

/** Idempotency and refusal decisions (NFR6/NFR8), all pure — the REST calls
 *  that gather their inputs live in the sibling `ensure*.ts` orchestrators. */

export type NameLookupOutcome = 'create' | 'reuse' | 'refuse_inaccessible';

/**
 * EC15 — "Name collision. An organisation or workspace with the expected
 * name that the provisioner cannot access -> stop; never create a second one
 * with a suffixed name." `found` is `undefined` only when the lookup
 * genuinely found nothing; `accessible === false` means the name exists but
 * the caller's scoped lookup could not see/open it (e.g. a 403/404 on a
 * by-id follow-up read).
 */
export function decideNameCollision(found: { id: string; accessible: boolean } | undefined): NameLookupOutcome {
  if (!found) return 'create';
  return found.accessible ? 'reuse' : 'refuse_inaccessible';
}

/**
 * FR13 — "skipping a record whose stored values already equal the file (no
 * new row version on re-run)". Compares only the columns the file declares;
 * a server-added/derived field the file never carries can never force a
 * spurious re-write. Order-independent, missing-cell = empty string.
 */
export function rowUnchanged(
  fileRow: ParticipantRecordRow,
  storedCells: Record<string, { state: string; value?: unknown } | undefined>,
  columnsByKey: Map<string, SubjectSchemaColumn>,
): boolean {
  const wanted = rowToCellsPayload(fileRow, columnsByKey);
  return Object.entries(wanted).every(([key, cell]) => {
    const stored = storedCells[key];
    return (stored?.state ?? 'missing_unknown') === cell.state && (stored?.value ?? undefined) === (cell.value ?? undefined);
  });
}

/**
 * FR14 — "reuse the latest promotion when no record changed since it".
 * `latestPromotionAt` is the promotion's own timestamp; `lastRecordChangeAt`
 * is the max of every record's updatedAt in the centre workspace. `undefined`
 * for either means "no promotion yet" / "no records yet" respectively.
 */
export function shouldReusePromotion(latestPromotionAt: string | undefined, lastRecordChangeAt: string | undefined): boolean {
  if (!latestPromotionAt) return false;
  if (!lastRecordChangeAt) return true;
  return new Date(lastRecordChangeAt).getTime() <= new Date(latestPromotionAt).getTime();
}

/** EC3 — `DUPLICATE_DATASET_CONTENT` (409) reuses `details.existingDatasetId`;
 *  any other non-2xx is a genuine failure the caller must raise, never swallow. */
/**
 * Live-run finding (beyond the original 7) — the gateway's global
 * `AllExceptionsFilter` (`libs/common/src/filters/http-exception.filter.ts:
 * 35-140`) surfaces a service-thrown `{code}` (here `ConflictException`'s
 * `code: 'DUPLICATE_DATASET_CONTENT'`, `datasets.service.ts:412`) under the
 * HTTP body's `errorCode` field, never a bare `code` — a real 409 body is
 * `{..., errorCode: 'DUPLICATE_DATASET_CONTENT', details: {...}}`.
 */
export function resolveDuplicateDatasetId(status: number, body: { errorCode?: string; details?: { existingDatasetId?: string } } | undefined): string | undefined {
  if (status !== 409) return undefined;
  if (body?.errorCode !== 'DUPLICATE_DATASET_CONTENT') return undefined;
  return body.details?.existingDatasetId;
}
