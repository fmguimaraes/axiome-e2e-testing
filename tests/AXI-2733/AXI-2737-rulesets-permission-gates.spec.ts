import { test, expect, request as apiRequest, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { apiUrl } from '../../config/env';
import { roleContext, attempt, whoAmI, send } from '../AXI-1425/collaboration-fixtures';

/**
 * AXI-2737 (epic AXI-2733, area S6; FR58, AC21, BUG-44; SI-010 gateway, SI-001 auth) — SECURITY:
 * ruleset import needs `ruleset:import`, activate / reactivate / deprecate need
 * `ruleset:activate`, both read from the caller's ASSIGNED roles by `RulesetPermissionGuard`
 * (the JWT role-name check is gone). Platform admins receive both through the bootstrap SYSTEM
 * role "Ruleset administrator" (user-service migration
 * `20261225120000_grant_ruleset_permissions_to_platform_admins`).
 *
 * API level. The *outsider* is a freshly self-registered account holding no role. Every refused
 * call names a random ruleset id, so nothing can be written even if a gate were missing; the
 * platform-admin calls also name a random id, so passing the gate shows as 404 (not 403) with
 * no ruleset touched.
 * Manual-E2E: axiome-docs/manual-e2e/AXI-2733-Investigator-SAP-Follow-Ups.md § AXI-2737.
 */

test.use({ storageState: { cookies: [], origins: [] } });

const TAGS = { tag: ['@SI-010', '@SI-001'] };
const PASSWORD = 'E2eUser!23';

let admin: APIRequestContext;
let outsider: APIRequestContext;

async function registerOutsider(): Promise<APIRequestContext> {
  const email = `e2e-2737-${Date.now()}-${Math.floor(Math.random() * 1e6)}@axiome.local`;
  const bootstrap = await apiRequest.newContext();
  const reg = await bootstrap.post(apiUrl('/api/v1/auth/register'), {
    data: { email, password: PASSWORD, firstName: 'E2E', lastName: 'Outsider' },
  });
  expect(reg.ok(), `register ${email} → ${reg.status()}`).toBeTruthy();
  const login = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password: PASSWORD } });
  expect(login.ok(), `login ${email} → ${login.status()}`).toBeTruthy();
  const { accessToken } = await login.json();
  await bootstrap.dispose();
  return apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
}

test.describe('AXI-2737 — ruleset writes are gated on assigned-role permissions', () => {
  test.beforeAll(async () => {
    admin = await roleContext('admin');
    outsider = await registerOutsider();
  });

  test.afterAll(async () => {
    await Promise.all([admin?.dispose(), outsider?.dispose()]);
  });

  test('AC21 BUG-44 (AXI-2737.1): an account without ruleset:import is refused 403 naming the permission', TAGS, async () => {
    // Act
    const res = await outsider.post(apiUrl('/api/v1/admin/rulesets/import'), {
      multipart: { file: { name: 'r.json', mimeType: 'application/json', buffer: Buffer.from('{}') } },
    });

    // Assert
    const text = await res.text();
    expect(res.status(), text).toBe(403);
    expect(text).toContain('ruleset:import');
  });

  for (const action of ['activate', 'reactivate', 'deprecate'] as const) {
    test(`AC21 BUG-44 (AXI-2737.2): an account without ruleset:activate is refused 403 on ${action}`, TAGS, async () => {
      // Act
      const res = await attempt(outsider, 'post', `/api/v1/admin/rulesets/${randomUUID()}/${action}`, {
        reason: 'AXI-2737 e2e — must be refused',
      });

      // Assert
      expect(res.status, JSON.stringify(res.body)).toBe(403);
      expect(JSON.stringify(res.body)).toContain('ruleset:activate');
    });
  }

  test('FR58 (AXI-2737.3): the platform admin holds both through an assigned role and passes the gate', TAGS, async () => {
    // Arrange
    const adminId = await whoAmI(admin);
    const roles: any[] = await send(admin, 'get', `/api/v1/users/${adminId}/roles`);
    const held = new Set(roles.flatMap((r) => (Array.isArray(r.permissions) ? r.permissions : [])));

    // Act
    const res = await attempt(admin, 'post', `/api/v1/admin/rulesets/${randomUUID()}/activate`, {});

    // Assert — the gate admits (the unknown ruleset is a 404, never a 403)
    expect(held.has('ruleset:import') && held.has('ruleset:activate'), JSON.stringify(roles)).toBe(true);
    expect(res.status, JSON.stringify(res.body)).not.toBe(403);
    expect([400, 404]).toContain(res.status);
  });
});
