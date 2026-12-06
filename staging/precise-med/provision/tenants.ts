import { ensureOrganization, organizationTypeMatches } from './organizations';
import { ensureWorkspace, ensureWorkspaceMember } from './workspaces';
import { ensureSite } from './sites';
import { ensureAcceptedCollaboration } from './collaborations';
import { ensureIdentity, findRoleIdByName, ensureOrgMembership } from './identities';
import { requireSuccess, type ActingClient } from './httpActor';
import { ORG_NAMES, SITE_NAMES, WORKSPACE_NAMES } from './naming';
import { ExitCode, ProvisionError, type Credential } from './types';

const PROVISIONER = 'provisioner';

/** FR11 — the three organisations + workspaces + rung-1 sites + collaborations. */
export interface TenantSetup {
  orgIds: { krakow: string; malaga: string; consortium: string };
  workspaceIds: { krakow: string; malaga: string; consortium: string };
  siteIds: { krakow: { centreOrgSiteId: string; consortiumSiteId: string }; malaga: { centreOrgSiteId: string; consortiumSiteId: string } };
  collaborations: { id: string; from: string; to: string; status: string }[];
  consortiumOrgTypeMatched: boolean;
}

export async function ensureTenants(client: ActingClient): Promise<TenantSetup> {
  const krakowOrg = await ensureOrganization(client, PROVISIONER, ORG_NAMES.krakow, 'krakow');
  const malagaOrg = await ensureOrganization(client, PROVISIONER, ORG_NAMES.malaga, 'malaga');
  const consortiumOrg = await ensureOrganization(client, PROVISIONER, ORG_NAMES.consortium, 'consortium');
  const workspaces = await ensureAllWorkspaces(client, krakowOrg.id, malagaOrg.id, consortiumOrg.id);
  const sites = await ensureAllSites(client, krakowOrg.id, malagaOrg.id, consortiumOrg.id);
  const collaborations = await ensureCollaborations(client, krakowOrg.id, malagaOrg.id, consortiumOrg.id, workspaces.consortium);
  return {
    orgIds: { krakow: krakowOrg.id, malaga: malagaOrg.id, consortium: consortiumOrg.id },
    workspaceIds: workspaces,
    siteIds: sites,
    collaborations,
    consortiumOrgTypeMatched: await consortiumTypeHolds(client, consortiumOrg.id),
  };
}

/** FR11 — `type: 'consortium'` "where the API accepts it" names the
 *  consortium workspace only; Kraków/Málaga are each their own centre
 *  org's ordinary workspace, so `internal` (`WorkspaceType`,
 *  `workspace.patterns.ts:35-39`). */
async function ensureAllWorkspaces(client: ActingClient, krakowOrgId: string, malagaOrgId: string, consortiumOrgId: string) {
  const krakow = await ensureWorkspace(client, PROVISIONER, WORKSPACE_NAMES.krakow, krakowOrgId, 'internal');
  const malaga = await ensureWorkspace(client, PROVISIONER, WORKSPACE_NAMES.malaga, malagaOrgId, 'internal');
  const consortium = await ensureWorkspace(client, PROVISIONER, WORKSPACE_NAMES.consortium, consortiumOrgId, 'consortium');
  return { krakow: krakow.id, malaga: malaga.id, consortium: consortium.id };
}

async function ensureAllSites(client: ActingClient, krakowOrgId: string, malagaOrgId: string, consortiumOrgId: string) {
  const krakowCentreSite = await ensureSite(client, PROVISIONER, krakowOrgId, SITE_NAMES.krakow);
  const malagaCentreSite = await ensureSite(client, PROVISIONER, malagaOrgId, SITE_NAMES.malaga);
  const krakowConsortiumSite = await ensureSite(client, PROVISIONER, consortiumOrgId, SITE_NAMES.krakow);
  const malagaConsortiumSite = await ensureSite(client, PROVISIONER, consortiumOrgId, SITE_NAMES.malaga);
  return {
    krakow: { centreOrgSiteId: krakowCentreSite.id, consortiumSiteId: krakowConsortiumSite.id },
    malaga: { centreOrgSiteId: malagaCentreSite.id, consortiumSiteId: malagaConsortiumSite.id },
  };
}

async function ensureCollaborations(client: ActingClient, krakowOrgId: string, malagaOrgId: string, consortiumOrgId: string, consortiumWorkspaceId: string) {
  const krakowCollab = await ensureAcceptedCollaboration(client, PROVISIONER, krakowOrgId, consortiumOrgId);
  const malagaCollab = await ensureAcceptedCollaboration(client, PROVISIONER, malagaOrgId, consortiumOrgId);
  await ensurePartnerOrganization(client, consortiumWorkspaceId, krakowOrgId);
  await ensurePartnerOrganization(client, consortiumWorkspaceId, malagaOrgId);
  return [krakowCollab, malagaCollab];
}

/** Lets a Kraków/Málaga member's workspace scope extend into the consortium
 *  workspace (FR11's "where workspace membership across organisations
 *  requires it"). Route: `POST /api/v1/workspaces/:id/partner-organizations`
 *  (`workspaces.controller.ts:451-467`) — idempotent per its own doc. */
async function ensurePartnerOrganization(client: ActingClient, consortiumWorkspaceId: string, organizationId: string): Promise<void> {
  const res = await client.as(PROVISIONER, 'POST', `/api/v1/workspaces/${consortiumWorkspaceId}/partner-organizations`, { organizationId });
  if (!res.ok && res.status !== 409) requireSuccess(res, `adding partner organization ${organizationId} to consortium workspace`);
}

async function consortiumTypeHolds(client: ActingClient, consortiumOrgId: string): Promise<boolean> {
  const res = await client.as<{ type?: string }>(PROVISIONER, 'GET', `/api/v1/organizations/${consortiumOrgId}`);
  return organizationTypeMatches('consortium', res.body?.type);
}

/** FR12 — the three PRECISE-MED identities + their scoped memberships. */
export interface IdentitySetup {
  leadId: string;
  investigatorId: string;
  partnerModelId: string;
  /** Lead note (area D findings) — `approver`, not `editor`, holds `decision:review`. */
  partnerModelRole: 'approver';
  credentialsByHandle: Map<string, Credential>;
}

export async function ensureIdentitiesAndMemberships(
  client: ActingClient,
  tenants: TenantSetup,
  credentials: { lead: Credential; investigator: Credential; partnerModel: Credential },
): Promise<IdentitySetup> {
  const lead = await ensureIdentity(client, 'lead', 'PRECISE-MED Lead', credentials.lead);
  const investigator = await ensureIdentity(client, 'investigator', 'PRECISE-MED Investigator', credentials.investigator);
  const partnerModel = await ensureIdentity(client, 'partnerModel', 'PRECISE-MED Partner Model', credentials.partnerModel);
  // Live-run finding: `ensureWorkspaceMember` 400s unless the invitee
  // already belongs (via `DepartmentUser`) to the organization claimed in
  // the add-member body (`workspaces.service.ts:402-424`) — grant that
  // department membership first, for every org each identity is about to
  // be added into.
  await ensureOrgMembership(client, PROVISIONER, tenants.orgIds.krakow, lead.id);
  await ensureOrgMembership(client, PROVISIONER, tenants.orgIds.malaga, lead.id);
  await ensureOrgMembership(client, PROVISIONER, tenants.orgIds.consortium, lead.id);
  await ensureOrgMembership(client, PROVISIONER, tenants.orgIds.consortium, investigator.id);
  await ensureOrgMembership(client, PROVISIONER, tenants.orgIds.consortium, partnerModel.id);
  await addLeadToEveryWorkspace(client, tenants, lead.id);
  // Lead note (area D findings): the partner-model identity moves its OWN
  // decision draft -> reviewed, which needs `decision:review`
  // (`permissions.constants.ts:17,737,793`) — seeded only on the
  // `approver`/`admin` workspace roles, never on `editor`. `approver` is the
  // minimal one that grants it: it is a ROLE NAME, not the specific human
  // who approves this decision, and self-approval is refused independently
  // by `decision-draft-approval-policy.ts` regardless of role. D8/C3's
  // "Editor role" wording in the Feature doc is superseded by this finding;
  // reflected in `partnerModelRole` on the written seed-manifest.
  await ensureWorkspaceMember(client, 'provisioner', tenants.workspaceIds.consortium, partnerModel.id, tenants.orgIds.consortium, { role: 'approver' });
  // Live-run finding: "Investigator" is a WORKSPACE-scoped role, granted
  // through workspace membership's `roleId`, never `POST /users/:id/roles`
  // (which 400s for any WORKSPACE-scoped role) — see `workspaces.ts`'s
  // `ensureWorkspaceMember` doc comment.
  const investigatorRoleId = await findRoleIdByName(client, 'provisioner', 'Investigator');
  if (!investigatorRoleId) {
    throw new ProvisionError(ExitCode.StackRefused, 'no seeded role named "Investigator" exists — cannot assign it (EC-style stack refusal)');
  }
  await ensureWorkspaceMember(client, 'provisioner', tenants.workspaceIds.consortium, investigator.id, tenants.orgIds.consortium, { roleId: investigatorRoleId });
  return {
    leadId: lead.id,
    investigatorId: investigator.id,
    partnerModelId: partnerModel.id,
    partnerModelRole: 'approver',
    credentialsByHandle: new Map([
      ['lead', credentials.lead],
      ['investigator', credentials.investigator],
      ['partnerModel', credentials.partnerModel],
    ]),
  };
}

async function addLeadToEveryWorkspace(client: ActingClient, tenants: TenantSetup, leadUserId: string): Promise<void> {
  await ensureWorkspaceMember(client, 'provisioner', tenants.workspaceIds.krakow, leadUserId, tenants.orgIds.krakow, { role: 'admin' });
  await ensureWorkspaceMember(client, 'provisioner', tenants.workspaceIds.malaga, leadUserId, tenants.orgIds.malaga, { role: 'admin' });
  await ensureWorkspaceMember(client, 'provisioner', tenants.workspaceIds.consortium, leadUserId, tenants.orgIds.consortium, { role: 'admin' });
}
