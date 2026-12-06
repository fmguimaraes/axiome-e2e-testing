import { decideNameCollision } from './decisions';
import { requireOk, type ActingClient } from './httpActor';
import { ExitCode, ProvisionError, type TenantKey } from './types';

/**
 * FR11/EC15 — find-or-create one organisation by exact name. Routes:
 * `GET /api/v1/organizations?search=` and `POST /api/v1/organizations`
 * (`organizations.controller.ts:131-152,153+`).
 */
export interface OrgResult {
  id: string;
  action: 'created' | 'reused';
}

interface OrgSummary {
  id: string;
  name: string;
}

export async function ensureOrganization(client: ActingClient, actor: string, name: string, tenant: TenantKey): Promise<OrgResult> {
  const found = await findOrganizationByName(client, actor, name);
  const accessible = found ? await organizationIsAccessible(client, actor, found.id) : false;
  const outcome = decideNameCollision(found ? { id: found.id, accessible } : undefined);
  if (outcome === 'refuse_inaccessible') {
    throw new ProvisionError(ExitCode.StackRefused, `organization "${name}" exists but is not accessible to the provisioner (EC15)`);
  }
  if (outcome === 'reuse' && found) return { id: found.id, action: 'reused' };
  return { id: await createOrganization(client, actor, name, tenant), action: 'created' };
}

async function findOrganizationByName(client: ActingClient, actor: string, name: string): Promise<OrgSummary | undefined> {
  const res = await client.as<{ data: OrgSummary[] }>(actor, 'GET', `/api/v1/organizations?search=${encodeURIComponent(name)}`);
  return (res.body?.data ?? []).find((o) => o.name === name);
}

async function organizationIsAccessible(client: ActingClient, actor: string, id: string): Promise<boolean> {
  const res = await client.as(actor, 'GET', `/api/v1/organizations/${id}`);
  return res.ok;
}

/**
 * EC18/live-run finding (review round 1) — `OrganizationType`
 * (`libs/contracts/src/organization/organization.patterns.ts:55-62`) is
 * `biocluster | cro | biotech | laboratory | department | business_unit`:
 * there is no `consortium` member, AND `type` is a REQUIRED field
 * (`CreateOrganizationBodyDto.type!`, `organization-write.dto.ts:20`) — the
 * pre-fix code sent `type: undefined` for Kraków/Málaga (400, missing
 * required field) and `type: 'consortium'` for the consortium org (400,
 * not a member of the enum); EITHER branch blocked the whole run, it never
 * "silently dropped" the value. `laboratory` is sent for every tenant — the
 * closest real member to a clinical-research centre or coordinating body —
 * and `organizationTypeMatches` (below) still reports the EC18 gap (the
 * served type is never `'consortium'`) into the manifest rather than
 * failing the run. */
/** Local mirror of `OrganizationType` (`organization.patterns.ts:55-62`) —
 *  this package has no dependency on `@libs/contracts`, same convention as
 *  `workspaces.ts`'s `WorkspaceType`. */
type OrganizationType = 'biocluster' | 'cro' | 'biotech' | 'laboratory' | 'department' | 'business_unit';

async function createOrganization(client: ActingClient, actor: string, name: string, tenant: TenantKey): Promise<string> {
  const type: OrganizationType = 'laboratory';
  const res = await client.as<{ id: string }>(actor, 'POST', '/api/v1/organizations', { name, type });
  return requireOk(res, `creating organization "${name}" (tenant ${tenant})`).id;
}

/** EC18 — reports whether the consortium org actually came back typed
 *  `consortium`; B records the gap and continues (never blocks on it). */
export function organizationTypeMatches(tenant: TenantKey, servedType: string | undefined): boolean {
  if (tenant !== 'consortium') return true;
  return servedType === 'consortium';
}
