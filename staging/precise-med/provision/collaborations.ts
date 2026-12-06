import { requireSuccess, type ActingClient } from './httpActor';

/**
 * FR11 — "an accepted organisation collaboration Kraków<->Consortium and
 * Málaga<->Consortium". Routes: `GET/POST /api/v1/organizations/:id/collaborations`,
 * `POST /api/v1/organizations/:id/collaborations/:collaborationId/respond`
 * (`organizations.controller.ts:718-791`).
 *
 * Review round 1 live-run finding — `GET .../collaborations` does NOT
 * return an array. `listCollaborations`
 * (`organization-collaborations.service.ts:103-115`,
 * `ListCollaborationsResponse` in `organization.patterns.ts:370-374`)
 * returns `{active, incomingPending, outgoingPending}`, each an array of
 * `OrganizationCollaborationResponse` (`requesterOrgId`/`addresseeOrgId`,
 * never `organizationId`/`targetOrganizationId`). Status is one of
 * `pending | active | rejected | revoked` (`organization.patterns.ts:295-299`)
 * — there is no `'accepted'` member; the pre-fix `|| status === 'accepted'`
 * check could never match.
 */
export interface CollaborationResult {
  id: string;
  from: string;
  to: string;
  status: string;
}

interface CollaborationSummary {
  id: string;
  requesterOrgId: string;
  addresseeOrgId: string;
  status: string;
}

interface ListCollaborationsResponse {
  active: CollaborationSummary[];
  incomingPending: CollaborationSummary[];
  outgoingPending: CollaborationSummary[];
}

export async function ensureAcceptedCollaboration(client: ActingClient, actor: string, fromOrgId: string, toOrgId: string): Promise<CollaborationResult> {
  const existing = await findCollaboration(client, actor, fromOrgId, toOrgId);
  if (existing?.status === 'active') {
    return { id: existing.id, from: fromOrgId, to: toOrgId, status: existing.status };
  }
  const collaborationId = existing?.id ?? (await requestCollaboration(client, actor, fromOrgId, toOrgId));
  await respondCollaboration(client, actor, toOrgId, collaborationId);
  return { id: collaborationId, from: fromOrgId, to: toOrgId, status: 'active' };
}

function involvesBothOrgs(c: CollaborationSummary, fromOrgId: string, toOrgId: string): boolean {
  return (c.requesterOrgId === fromOrgId && c.addresseeOrgId === toOrgId) || (c.requesterOrgId === toOrgId && c.addresseeOrgId === fromOrgId);
}

async function findCollaboration(client: ActingClient, actor: string, fromOrgId: string, toOrgId: string): Promise<CollaborationSummary | undefined> {
  const res = await client.as<ListCollaborationsResponse>(actor, 'GET', `/api/v1/organizations/${fromOrgId}/collaborations`);
  const body = res.body ?? { active: [], incomingPending: [], outgoingPending: [] };
  const all = [...body.active, ...body.incomingPending, ...body.outgoingPending];
  return all.find((c) => involvesBothOrgs(c, fromOrgId, toOrgId));
}

async function requestCollaboration(client: ActingClient, actor: string, fromOrgId: string, toOrgId: string): Promise<string> {
  const res = await client.as<{ id: string }>(actor, 'POST', `/api/v1/organizations/${fromOrgId}/collaborations`, { targetOrganizationId: toOrgId });
  if (!res.ok || !res.body) throw new Error(`requesting collaboration ${fromOrgId}->${toOrgId} failed (status ${res.status})`);
  return res.body.id;
}

/** The accepting side responds in ITS own organisation's collaboration list
 *  (the respond route is scoped by `:id` = the responding org). */
async function respondCollaboration(client: ActingClient, actor: string, respondingOrgId: string, collaborationId: string): Promise<void> {
  const res = await client.as(actor, 'POST', `/api/v1/organizations/${respondingOrgId}/collaborations/${collaborationId}/respond`, { accept: true });
  requireSuccess(res, `accepting collaboration ${collaborationId}`);
}
