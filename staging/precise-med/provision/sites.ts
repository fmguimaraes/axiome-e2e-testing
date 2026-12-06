import { requireOk, type ActingClient } from './httpActor';

/**
 * FR11 — "a site per centre in the centre's organisation and both sites in
 * the consortium organisation (rung 1)". Routes: `GET /api/v1/sites`,
 * `POST /api/v1/sites` (`sites.controller.ts:100,133`), scoped by the
 * `X-Organization-Id` header, never a body/query field.
 *
 * Review round 1 live-run finding — `GET /sites` forwards
 * `SitesService.findAll`'s response AS-IS (`sites.controller.ts:155`, no
 * `createPaginatedResult` wrap unlike `datasets.controller.ts`): the body
 * is `{sites: SiteResponse[], total: number}` (`sites.service.ts:127-163`),
 * never `{data: [...]}`. The pre-fix code read `.data`, always got
 * `undefined` -> `[]`, so every run (including a reused org/workspace run)
 * tried to re-create the site and 409'd.
 */
export interface SiteResult {
  id: string;
  action: 'created' | 'reused';
}

interface SiteSummary {
  id: string;
  name: string;
}

export async function ensureSite(client: ActingClient, actor: string, organizationId: string, name: string): Promise<SiteResult> {
  const headers = { 'x-organization-id': organizationId };
  const found = await findSiteByName(client, actor, headers, name);
  if (found) return { id: found.id, action: 'reused' };
  const res = await client.as<{ id: string }>(actor, 'POST', '/api/v1/sites', { name }, headers);
  return { id: requireOk(res, `creating site "${name}"`).id, action: 'created' };
}

async function findSiteByName(client: ActingClient, actor: string, headers: Record<string, string>, name: string): Promise<SiteSummary | undefined> {
  const res = await client.as<{ sites: SiteSummary[] }>(actor, 'GET', `/api/v1/sites?search=${encodeURIComponent(name)}`, undefined, headers);
  return (res.body?.sites ?? []).find((s) => s.name === name);
}

/** FR16's site tag now travels on `datasetUpload.ts`'s own initiate call
 *  (`UploadMeta.siteId` -> `InitiateUploadBodyDto.siteId`), not a second
 *  `PATCH .../site` round-trip — review round 1 (finding 6): that route
 *  was never dead per se, it was simply never called; the one-call path is
 *  preferred over reinstating a second call this story does not need. */
