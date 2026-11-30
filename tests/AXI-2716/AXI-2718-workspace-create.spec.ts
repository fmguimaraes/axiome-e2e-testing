import { test, expect, type APIRequestContext } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { adminApiContext } from '../AXI-1236/rules-fixtures';

/**
 * AXI-2718 (epic AXI-2716 — FR25, FR26, FR35; SI-013, SI-010, SI-011, SI-002).
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2716-Tenant-Segregation-Phase-1b.md`
 * § AXI-2718 (AXI-2718-S1/S2/S4/S5/S6 — S3, the `enforce`-mode half of the
 * dry-run pair, is manual per that section: no live surface to flip the env
 * var, proven instead by `UT-ORG-271806` against a real `TenancyDryRunGate`).
 * Tags: @SI-013 @SI-010 @SI-011 @SI-002.
 *
 * `POST /workspaces` used to spread the client body straight into the
 * create request (gateway) and org-service trusted the client-supplied
 * `ownerOrganizationId`/`memberOrganizationIds` outright. The gateway now
 * resolves which organizations the caller holds `workspace:create` for from
 * their ASSIGNED roles (never from workspace membership, never from the
 * body); org-service's `authorizeCreate` wraps the owner-org check in the
 * shared `TenancyDryRunGate` (`checkId: workspace_create_owner_org`), which
 * defaults to `dry_run` — a would-be-refused request still SUCCEEDS today
 * (NFR6/AC15).
 *
 * AUTHORED, NOT YET RUN against a live stack (W5 deferred per workflow-4
 * step g, token-saving mode — no stood-up worktree stack for this story in
 * this session). Do not report `e2e-pass` for this spec until it has
 * actually been executed headless.
 */

async function json(res: { ok(): boolean; status(): number; text(): Promise<string> }, what: string) {
  if (!res.ok()) throw new Error(`${what} failed: ${res.status()} ${(await res.text()).slice(0, 300)}`);
  const text = await res.text();
  return text ? JSON.parse(text) : undefined;
}

/** Creates a fresh organization through the public API. */
async function createOrganization(admin: APIRequestContext, name: string): Promise<string> {
  const org = await json(
    await admin.post(apiUrl('/api/v1/organizations'), { data: { name, type: 'biotech' } }),
    `create org ${name}`,
  );
  return org.id as string;
}

/** Mints a fresh non-admin user holding `workspace:create` scoped to
 *  exactly `scopedOrgIds` (empty = the no-grant-at-all case). Cleans up its
 *  custom role at the end of the owning test — the AXI-2487 precedent. */
async function provisionCreatorUser(
  admin: APIRequestContext,
  tag: string,
  scopedOrgIds: string[],
): Promise<{ email: string; password: string; userId: string; roleId: string | null }> {
  const email = `axi2718-${tag}@axiome.local`;
  const password = `Axi2718!${tag}Zz`;
  const user = await json(
    await admin.post(apiUrl('/api/v1/users'), { data: { email, password, firstName: 'AXI2718', lastName: 'Creator' } }),
    'create user',
  );
  if (scopedOrgIds.length === 0) {
    return { email, password, userId: user.id as string, roleId: null };
  }
  const role = await json(
    await admin.post(apiUrl('/api/v1/roles'), {
      data: { name: `E2E AXI-2718 workspace-create ${tag}`, scope: 'ORGANIZATION', permissions: ['workspace:create'] },
    }),
    'create role',
  );
  for (const organizationId of scopedOrgIds) {
    await json(
      await admin.post(apiUrl(`/api/v1/users/${user.id}/roles`), { data: { roleId: role.id, organizationId } }),
      `assign role for org ${organizationId}`,
    );
  }
  return { email, password, userId: user.id as string, roleId: role.id as string };
}

async function disposeRole(admin: APIRequestContext, userId: string, roleId: string | null): Promise<void> {
  if (!roleId) return;
  const unassign = await admin.delete(apiUrl(`/api/v1/users/${userId}/roles/${roleId}`));
  if (!unassign.ok() && unassign.status() !== 404) {
    throw new Error(`unassign role failed: ${unassign.status()} ${(await unassign.text()).slice(0, 300)}`);
  }
  const remove = await admin.delete(apiUrl(`/api/v1/roles/${roleId}`));
  if (!remove.ok() && remove.status() !== 404) {
    throw new Error(`delete role failed: ${remove.status()} ${(await remove.text()).slice(0, 300)}`);
  }
}

async function userApiContext(admin: APIRequestContext, email: string, password: string): Promise<APIRequestContext> {
  const login = await json(
    await admin.post(apiUrl('/api/v1/auth/login'), { data: { email, password } }),
    'login as creator',
  );
  return (await import('@playwright/test')).request.newContext({
    extraHTTPHeaders: { Authorization: `Bearer ${login.accessToken}` },
  });
}

test.describe('AXI-2718 - backend-enforced workspace creation', { tag: ['@SI-013', '@SI-010', '@SI-011', '@SI-002'] }, () => {
  test('AXI-2718-S1 (FR25, AC13): a caller holding workspace:create for the owner org creates it normally', async () => {
    const admin = await adminApiContext();
    const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    try {
      const orgId = await createOrganization(admin, `AXI2718 Org S1 ${tag}`);
      const creator = await provisionCreatorUser(admin, `s1-${tag}`, [orgId]);
      const creatorApi = await userApiContext(admin, creator.email, creator.password);
      try {
        const res = await creatorApi.post(apiUrl('/api/v1/workspaces'), {
          data: { name: `AXI2718 WS S1 ${tag}`, type: 'internal', ownerOrganizationId: orgId },
        });
        expect(res.status(), await res.text()).toBe(201);
        const ws = await json(res, 'create workspace');
        expect(ws.ownerOrganizationId).toBe(orgId);
      } finally {
        await creatorApi.dispose();
        await disposeRole(admin, creator.userId, creator.roleId);
      }
    } finally {
      await admin.dispose();
    }
  });

  test('AXI-2718-S2 (FR25/FR35, AC15, NFR6): a caller with no grant for the named owner org still succeeds under dry_run', async () => {
    const admin = await adminApiContext();
    const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    try {
      const otherOrgId = await createOrganization(admin, `AXI2718 Org S2-granted ${tag}`);
      const foreignOrgId = await createOrganization(admin, `AXI2718 Org S2-foreign ${tag}`);
      // Scoped to otherOrgId only — names foreignOrgId instead, the violating case.
      const creator = await provisionCreatorUser(admin, `s2-${tag}`, [otherOrgId]);
      const creatorApi = await userApiContext(admin, creator.email, creator.password);
      try {
        const res = await creatorApi.post(apiUrl('/api/v1/workspaces'), {
          data: { name: `AXI2718 WS S2 ${tag}`, type: 'internal', ownerOrganizationId: foreignOrgId },
        });
        // dry_run is the deployed default: the would-be-refused request still succeeds.
        expect(res.status(), await res.text()).toBe(201);
      } finally {
        await creatorApi.dispose();
        await disposeRole(admin, creator.userId, creator.roleId);
      }
    } finally {
      await admin.dispose();
    }
  });

  test('AXI-2718-S4 (FR35, AC13): the cross-tenant case — a caller with NO grant at all still succeeds under dry_run', async () => {
    const admin = await adminApiContext();
    const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    try {
      const tenantBOrgId = await createOrganization(admin, `AXI2718 Org S4-tenant-b ${tag}`);
      // No workspace:create grant anywhere — tenant A's user, naming tenant B's org.
      const creator = await provisionCreatorUser(admin, `s4-${tag}`, []);
      const creatorApi = await userApiContext(admin, creator.email, creator.password);
      try {
        const res = await creatorApi.post(apiUrl('/api/v1/workspaces'), {
          data: { name: `AXI2718 WS S4 ${tag}`, type: 'internal', ownerOrganizationId: tenantBOrgId },
        });
        expect(res.status(), await res.text()).toBe(201);
        const ws = await json(res, 'create workspace');
        expect(ws.ownerOrganizationId).toBe(tenantBOrgId);
      } finally {
        await creatorApi.dispose();
      }
    } finally {
      await admin.dispose();
    }
  });

  test('AXI-2718-S5 (FR26, AC13): a platform admin creating outside their own assigned scope is audited with ownerOrganizationOverride', async () => {
    const admin = await adminApiContext();
    const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    try {
      const orgId = await createOrganization(admin, `AXI2718 Org S5 ${tag}`);
      const res = await admin.post(apiUrl('/api/v1/workspaces'), {
        data: { name: `AXI2718 WS S5 ${tag}`, type: 'internal', ownerOrganizationId: orgId },
      });
      expect(res.status(), await res.text()).toBe(201);
      const ws = await json(res, 'create workspace');

      const auditRes = await admin.get(apiUrl(`/api/v1/workspaces/${ws.id}/audit-logs`));
      const audit = await json(auditRes, 'get audit logs');
      const createEntry = (Array.isArray(audit) ? audit : audit?.data ?? []).find(
        (a: { action: string }) => a.action === 'create',
      );
      expect(createEntry?.changes?.ownerOrganizationOverride?.new).toBe(orgId);
    } finally {
      await admin.dispose();
    }
  });

  test('AXI-2718-S6 (FR25): a member org with no active collaboration is refused regardless of the caller\'s grant', async () => {
    const admin = await adminApiContext();
    const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    try {
      const ownerOrgId = await createOrganization(admin, `AXI2718 Org S6-owner ${tag}`);
      const strangerOrgId = await createOrganization(admin, `AXI2718 Org S6-stranger ${tag}`);
      const creator = await provisionCreatorUser(admin, `s6-${tag}`, [ownerOrgId]);
      const creatorApi = await userApiContext(admin, creator.email, creator.password);
      try {
        const res = await creatorApi.post(apiUrl('/api/v1/workspaces'), {
          data: {
            name: `AXI2718 WS S6 ${tag}`,
            type: 'internal',
            ownerOrganizationId: ownerOrgId,
            memberOrganizationIds: [strangerOrgId],
          },
        });
        expect(res.status(), await res.text()).toBe(400);
      } finally {
        await creatorApi.dispose();
        await disposeRole(admin, creator.userId, creator.roleId);
      }
    } finally {
      await admin.dispose();
    }
  });
});
