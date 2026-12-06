import { requireOk, requireSuccess, workspaceHeaders, type ActingClient, type IdentityKey } from './httpActor';
import type { SubjectSchemaColumn } from './types';

/**
 * FR13 — publish `subject-schema.json` (same content in both centres).
 * Routes (`subject-schemas.controller.ts:69,90-152`), every one needing
 * `X-Workspace-Id` (`WorkspaceGuard`, review round 1):
 * `GET /api/v1/workspaces/:id/subject-schema`, `PUT .../draft`,
 * `POST .../publish`. Idempotent: a second run whose active version already
 * carries the same columns publishes nothing new.
 *
 * Response shape per `SubjectSchemaCurrentResponse`
 * (`libs/contracts/src/subject/subject-schema.patterns.ts:82-87`):
 * `{workspaceId, schemaId: string|null, activeVersion: {version, columns,
 * ...}|null, draft: {columns, version, ...}|null}` — there is no `id` on
 * `activeVersion`; the schema's own id is the response's top-level
 * `schemaId`. `draft.version` (not `expectedDraftVersion`) is EC3's
 * optimistic-concurrency token ("0 = no draft existed" per
 * `SaveSubjectSchemaDraftRequest`'s own doc comment, line 95-97); publish
 * (line 121-124) requires that SAME field, one higher after the save it
 * follows, because a save mints version N+1 from the token it was handed.
 */
export interface SchemaResult {
  id: string;
  version: number;
  action: 'published' | 'reused';
}

interface CurrentSchema {
  schemaId: string | null;
  activeVersion: { version: number; columns: SubjectSchemaColumn[] } | null;
  draft: { version: number } | null;
}

/**
 * Live-run finding (beyond the original 7) — the server echoes each
 * column's fields back in ITS OWN insertion order (`key, type, min/max,
 * label, category, required, enumValues`, verified against the real
 * `GET .../subject-schema` response), never the local
 * `data/subject-schema.json` file's own key order; a raw `JSON.stringify`
 * comparison (the pre-fix check) never matched even on byte-identical
 * content, so `ensurePublishedSchema` republished a new version on every
 * single run — the one idempotency gap the live run's second pass caught
 * (every OTHER entity's id/version stayed stable across two runs).
 * Canonicalized (recursively key-sorted) JSON is order-independent.
 */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function schemaMatches(active: { columns: SubjectSchemaColumn[] } | null | undefined, desired: SubjectSchemaColumn[]): boolean {
  if (!active) return false;
  return canonicalJson(active.columns) === canonicalJson(desired);
}

export async function ensurePublishedSchema(client: ActingClient, actor: IdentityKey, workspaceId: string, columns: SubjectSchemaColumn[]): Promise<SchemaResult> {
  const current = await getCurrentSchema(client, actor, workspaceId);
  if (schemaMatches(current.activeVersion, columns)) {
    return { id: current.schemaId!, version: current.activeVersion!.version, action: 'reused' };
  }
  const draftVersionBeforeSave = current.draft?.version ?? 0;
  await saveDraft(client, actor, workspaceId, columns, draftVersionBeforeSave);
  const published = await publishDraft(client, actor, workspaceId, draftVersionBeforeSave + 1);
  return { ...published, action: 'published' };
}

async function getCurrentSchema(client: ActingClient, actor: IdentityKey, workspaceId: string): Promise<CurrentSchema> {
  const res = await client.as<CurrentSchema>(actor, 'GET', `/api/v1/workspaces/${workspaceId}/subject-schema`, undefined, workspaceHeaders(workspaceId));
  return res.body ?? { schemaId: null, activeVersion: null, draft: null };
}

async function saveDraft(client: ActingClient, actor: IdentityKey, workspaceId: string, columns: SubjectSchemaColumn[], expectedDraftVersion: number): Promise<void> {
  const res = await client.as(
    actor,
    'PUT',
    `/api/v1/workspaces/${workspaceId}/subject-schema/draft`,
    {
      columns,
      expectedDraftVersion,
      reason: 'PRECISE-MED demo provisioning (AXI-2903)',
    },
    workspaceHeaders(workspaceId),
  );
  requireSuccess(res, `saving subject-schema draft for workspace ${workspaceId}`);
}

async function publishDraft(client: ActingClient, actor: IdentityKey, workspaceId: string, expectedDraftVersion: number): Promise<{ id: string; version: number }> {
  const res = await client.as<{ schemaId: string; activeVersion: { version: number } }>(
    actor,
    'POST',
    `/api/v1/workspaces/${workspaceId}/subject-schema/publish`,
    {
      expectedDraftVersion,
      reason: 'PRECISE-MED demo provisioning (AXI-2903)',
    },
    workspaceHeaders(workspaceId),
  );
  const body = requireOk(res, `publishing subject-schema for workspace ${workspaceId}`);
  return { id: body.schemaId, version: body.activeVersion.version };
}
