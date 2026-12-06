import { requireSuccess, type ActingClient, type IdentityKey } from './httpActor';
import { ExitCode, ProvisionError, type Credential } from './types';

/**
 * FR12 — create-or-login the three identities (lead/investigator/partnerModel)
 * as the `PM_PROVISIONER_*` admin. "It SHALL NOT reset an existing user's
 * password": a pre-existing identity that fails to log in with the
 * configured password stops the run (EC14), it is never reset.
 * Routes: `POST /api/v1/users` (create), `POST /api/v1/auth/login`.
 */
export interface IdentityResult {
  id: string;
  action: 'created' | 'reused';
}

const PROVISIONER: IdentityKey = 'provisioner';

export async function ensureIdentity(client: ActingClient, handle: IdentityKey, name: string, credential: Credential): Promise<IdentityResult> {
  const created = await tryCreateUser(client, name, credential);
  if (created) {
    await client.login(handle, credential.email, credential.password);
    return { id: created.id, action: 'created' };
  }
  await loginExistingOrRefuse(client, handle, credential);
  return { id: await selfId(client, handle), action: 'reused' };
}

async function tryCreateUser(client: ActingClient, name: string, credential: Credential): Promise<{ id: string } | undefined> {
  const [firstName, ...rest] = name.split(' ');
  const res = await client.as<{ id: string }>(PROVISIONER, 'POST', '/api/v1/users', {
    email: credential.email,
    password: credential.password,
    firstName,
    lastName: rest.join(' ') || 'PRECISE-MED',
  });
  return res.ok && res.body ? { id: res.body.id } : undefined;
}

/** EC14 — "Existing identity with another password. Login fails -> stop
 *  (exit 2); never reset a password." */
async function loginExistingOrRefuse(client: ActingClient, handle: IdentityKey, credential: Credential): Promise<void> {
  try {
    await client.login(handle, credential.email, credential.password);
  } catch (err) {
    throw new ProvisionError(
      ExitCode.ConfigRefused,
      `identity "${handle}" (${credential.email}) already exists but did not authenticate with the configured password (EC14). ` +
        `Refusing to reset it. Underlying error: ${(err as Error).message}`,
    );
  }
}

async function selfId(client: ActingClient, handle: IdentityKey): Promise<string> {
  const res = await client.as<{ id: string }>(handle, 'GET', '/api/v1/auth/me');
  if (!res.ok || !res.body) throw new Error(`identity "${handle}" exists but "GET /api/v1/auth/me" failed (status ${res.status})`);
  return res.body.id;
}

/**
 * Review round 1 live-run finding (FR11/FR12 prerequisite, not in the
 * original 7 findings) — `POST /workspaces/:id/members`'s
 * `resolveInviteeOrganization` (`workspaces.service.ts:402-435`) requires
 * the invitee to already belong to the claimed organization via
 * `DepartmentUser`; a user created with no `organizationId` belongs to
 * NONE and every `ensureWorkspaceMember` call 400s
 * ("The user does not belong to any organization"). `POST /api/v1/
 * organizations/:id/department-users` (`organizations.controller.ts:645-676`,
 * idempotent — `organizations.service.ts:335-357` returns the existing row
 * rather than erroring) is the real route that grants it.
 */
export async function ensureOrgMembership(client: ActingClient, actor: IdentityKey, organizationId: string, userId: string): Promise<void> {
  const res = await client.as(actor, 'POST', `/api/v1/organizations/${organizationId}/department-users`, { userId });
  requireSuccess(res, `adding user ${userId} to organization ${organizationId}`);
}

/**
 * FR12 — the Investigator role is a seeded system `Role`, assigned
 * organisation-scoped to the consortium org (its only workspace is the
 * consortium workspace, so that scoping is equivalent to "Investigator in
 * the consortium workspace only"). Never created by this script — a missing
 * seeded role is a stack refusal (EC-style exit 3), not something B invents.
 * Route: `GET /api/v1/roles`, `POST /api/v1/users/:id/roles`
 * (`assign-role.dto.ts`, `roles.controller.ts`).
 */
export async function assignRoleByName(client: ActingClient, actor: IdentityKey, userId: string, roleName: string, organizationId?: string): Promise<void> {
  const roleId = await findRoleIdByName(client, actor, roleName);
  if (!roleId) {
    throw new ProvisionError(ExitCode.StackRefused, `no seeded role named "${roleName}" exists — cannot assign it to user ${userId}`);
  }
  if (await userHasRole(client, actor, userId, roleId)) return;
  const res = await client.as(actor, 'POST', `/api/v1/users/${userId}/roles`, { roleId, organizationId });
  requireSuccess(res, `assigning role "${roleName}" to user ${userId}`);
}

/**
 * Live-run finding — "Investigator" is a WORKSPACE-scoped role
 * (`users.service.ts:255-259` refuses assigning any WORKSPACE-scoped role
 * through `POST /users/:id/roles`): callers that need its `roleId` to add
 * a workspace member directly (`workspaces.ts:ensureWorkspaceMember`) read
 * it through this, the same lookup `assignRoleByName` uses for an
 * ORGANIZATION/SYSTEM-scoped role.
 */
export async function findRoleIdByName(client: ActingClient, actor: IdentityKey, roleName: string): Promise<string | undefined> {
  const res = await client.as<{ id: string; name: string }[]>(actor, 'GET', '/api/v1/roles');
  return (res.body ?? []).find((r) => r.name === roleName)?.id;
}

async function userHasRole(client: ActingClient, actor: IdentityKey, userId: string, roleId: string): Promise<boolean> {
  const res = await client.as<{ id: string }[]>(actor, 'GET', `/api/v1/users/${userId}/roles`);
  return (res.body ?? []).some((r) => r.id === roleId);
}
