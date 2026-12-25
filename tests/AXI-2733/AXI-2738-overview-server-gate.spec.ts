import { test, expect, type APIResponse } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { Actor, PrivateProjectsWorld } from '../AXI-2265/private-projects-fixtures';

/**
 * AXI-2738 (epic AXI-2733, area S4; FR123, AC5, OQ65 (b); BUG-7, BUG-12, BUG-60; SI-018 overview,
 * SI-010 gateway) — SECURITY: the Overview APIs need `overview:view` (seeded on the workspace
 * Admin role), a platform admin passes, and a malformed events query is a 400.
 * Before the story any membership role read the workspace Overview (BUG-7: AXI-2738.1 answers 200
 * on `main` before the fix) and the events query was cast straight into the RPC payload (BUG-12).
 *
 * API level, throwaway fixture workspace: a fresh *viewer* and a fresh *workspace admin*; the
 * platform admin is the `admin` role of `config/roles`. The platform-admin-without-membership case
 * (BUG-60) needs a workspace the platform admin is not a member of, which the fixture cannot
 * build without touching a client tenant: it is covered by unit tests (UT-VIEW-2738-*).
 * Manual-E2E: axiome-docs/manual-e2e/AXI-2733-Investigator-SAP-Follow-Ups.md § AXI-2738.
 */

test.use({ storageState: { cookies: [], origins: [] } });

const TAGS = { tag: ['@SI-018', '@SI-010'] };
const SETUP_TIMEOUT_MS = 2 * 60_000;

let world: PrivateProjectsWorld;
let viewer: Actor;
let wsAdmin: Actor;

const overview = (path: string) => apiUrl(`/api/v1/overview${path}`);
const events = (query: Record<string, string>) => overview(`/events?${new URLSearchParams(query).toString()}`);

async function expectOverviewRefused(res: APIResponse): Promise<void> {
  const text = await res.text();
  expect(res.status(), text).toBe(403);
  expect(text).toContain('overview:view');
}

test.describe('AXI-2738 — the Overview needs overview:view; its query is validated', () => {
  test.beforeAll(async () => {
    test.setTimeout(SETUP_TIMEOUT_MS);
    world = await PrivateProjectsWorld.create();
    viewer = await world.actor('overview-viewer');
    await world.addMember(viewer, 'viewer');
    wsAdmin = await world.actor('overview-admin');
    await world.addMember(wsAdmin, 'admin');
  });

  test.afterAll(async () => {
    await world?.dispose();
  });

  test('AC5 BUG-7 (AXI-2738.1): a viewer is refused the workspace Overview and its events feed (403)', TAGS, async () => {
    // Act
    const page = await viewer.api.get(overview(`/workspaces/${world.workspaceId}?range=7d`));
    const feed = await viewer.api.get(events({ scopeType: 'workspace', scopeId: world.workspaceId }));

    // Assert
    await expectOverviewRefused(page);
    await expectOverviewRefused(feed);
  });

  test('AC5 (AXI-2738.2): a viewer is refused the organization Overview (403)', TAGS, async () => {
    // Act
    const res = await viewer.api.get(overview(`/org?organizationId=${world.orgId}&range=7d`));

    // Assert
    await expectOverviewRefused(res);
  });

  test('FR123 (AXI-2738.3): a workspace Admin reads the workspace Overview and its events feed', TAGS, async () => {
    // Act
    const page = await wsAdmin.api.get(overview(`/workspaces/${world.workspaceId}?range=7d`));
    const feed = await wsAdmin.api.get(events({ scopeType: 'workspace', scopeId: world.workspaceId }));

    // Assert
    expect(page.status(), await page.text()).toBe(200);
    expect((await page.json()).scope).toEqual({ type: 'workspace', id: world.workspaceId });
    expect(feed.status(), await feed.text()).toBe(200);
  });

  test('FR123 BUG-60 (AXI-2738.4): the platform admin reads the workspace Overview (regression)', TAGS, async () => {
    // Act
    const res = await world.admin.get(overview(`/workspaces/${world.workspaceId}?range=7d`));

    // Assert
    expect(res.status(), await res.text()).toBe(200);
  });

  test('AC5 BUG-12 (AXI-2738.5): a malformed events query is refused 400 before any read', TAGS, async () => {
    // Arrange
    const ws = world.workspaceId;
    const malformed: Record<string, string>[] = [
      { scopeType: 'tenant', scopeId: ws },
      { scopeType: 'workspace', scopeId: 'not an id!' },
      { scopeType: 'workspace', scopeId: ws, limit: '0' },
      { scopeType: 'workspace', scopeId: ws, limit: 'abc' },
      { scopeType: 'workspace', scopeId: ws, severity: 'fatal' },
      { scopeType: 'workspace', scopeId: ws, cursor: 'yesterday' },
    ];

    // Act + Assert
    for (const query of malformed) {
      const res = await wsAdmin.api.get(events(query));
      expect(res.status(), `${JSON.stringify(query)} → ${await res.text()}`).toBe(400);
    }
  });
});
