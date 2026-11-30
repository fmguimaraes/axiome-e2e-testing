import { test, expect, type Page } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { roleContext, send, createOrganization, createWorkspace, whoAmI } from '../AXI-1425/collaboration-fixtures';

/**
 * AXI-2726 (epic AXI-2716 — FR34, FR35, AC13; SI-030). Scenario doc:
 * `axiome-docs/manual-e2e/AXI-2716-Tenant-Segregation-Phase-1b.md` § AXI-2726
 * (AXI-2726-S1/S2/S3). Tag: @SI-030.
 *
 * `WorkspaceContext.tsx` (consumed only by `WorkspaceSelector.tsx`, mounted
 * inside the mobile nav drawer, `<1024px` viewport) previously updated only
 * its own React state + localStorage on a switch, never `topMenuStore` — the
 * store `Projects.tsx` (and every other data-fetching page) actually reads.
 * A switch made through that control therefore left an already-mounted page
 * showing the PREVIOUS workspace's projects indefinitely. This spec drives
 * exactly that control (desktop's `TopMenu` switcher already works, since it
 * writes `topMenuStore` directly and navigates) and asserts the already-open
 * Projects page drops workspace A's project and shows workspace B's, with no
 * navigation in between.
 *
 * Self-contained: a fresh organization, user and two workspaces (each with
 * one distinctly-named project) are provisioned through the public API; no
 * seeded data is read or mutated. The user's onboarding tours are silenced
 * first (`reference_onboarding_tour_hijacks_navigation`).
 *
 * AUTHORED, NOT YET RUN against a live stack (W5 deferred per workflow-4
 * step g, token-saving mode — no live E2E against the shared demo stack
 * without a stood-up worktree stack for this story). Do not report
 * `e2e-pass` for this spec until it has actually been executed headless.
 */

const PASSWORD = 'E2eUser!23';
const TOUR_IDS = [
  'orientation', 'workspace-data', 'comparability-gate', 'subjects-datasets',
  'evidence-decisions', 'graph-rules', 'charts-views', 'help', 'admin', 'collaboration',
];

async function silenceTours(accessToken: string): Promise<void> {
  for (const tourId of TOUR_IDS) {
    const api = await (await import('@playwright/test')).request.newContext({
      extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` },
    });
    await api.put(apiUrl('/api/v1/onboarding-state'), {
      data: { tourId, tourVersion: 1, status: 'skipped', stepIndex: 0 },
    });
    await api.dispose();
  }
}

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button', { name: /sign in|log in|login/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Opens the mobile nav drawer (hamburger) and returns the WorkspaceSelector trigger inside it. */
async function openMobileWorkspaceSwitcher(page: Page) {
  await page.getByRole('button', { name: /open menu|menu/i }).first().click();
  return page.locator('aside').getByText(/select workspace/i).or(page.locator('aside button').first());
}

test.describe('AXI-2726 - drop cached server state on workspace switch', { tag: ['@SI-030'] }, () => {
  test('AC13/FR34: switching via the mobile WorkspaceSelector drops A\'s project from an already-open Projects page and shows B\'s', async ({ page }) => {
    const admin = await roleContext('admin');
    const adminId = await whoAmI(admin);
    const orgId = await createOrganization(admin, adminId);
    const wsA = await createWorkspace(admin, orgId, adminId);
    const wsB = await createWorkspace(admin, orgId, adminId);

    const email = `e2e-2726-${Date.now()}-${Math.floor(Math.random() * 1e6)}@axiome.local`;
    const user = await send(admin, 'post', '/api/v1/users', {
      email, password: PASSWORD, firstName: 'AXI2726', lastName: 'Switch', organizationId: orgId,
    });
    await send(admin, 'post', `/api/v1/workspaces/${wsA}/members`, { userId: user.id, role: 'viewer' });
    await send(admin, 'post', `/api/v1/workspaces/${wsB}/members`, { userId: user.id, role: 'viewer' });

    const projectA = `AXI-2726-Alpha-${Date.now()}`;
    const projectB = `AXI-2726-Beta-${Date.now()}`;
    await send(admin, 'post', '/api/v1/projects', { name: projectA, workspaceId: wsA }, { headers: { 'X-Workspace-Id': wsA } });
    await send(admin, 'post', '/api/v1/projects', { name: projectB, workspaceId: wsB }, { headers: { 'X-Workspace-Id': wsB } });

    const loginRes = await send(admin, 'post', '/api/v1/auth/login', { email, password: PASSWORD });
    await silenceTours(loginRes.accessToken);
    await admin.dispose();

    await page.setViewportSize({ width: 414, height: 896 });
    await signIn(page, email, PASSWORD);

    // Land on workspace A via the mobile switcher, then open Projects and confirm A's project.
    await (await openMobileWorkspaceSwitcher(page)).click();
    await page.getByRole('button', { name: new RegExp(wsA) }).click().catch(async () => {
      // Fallback: the dropdown lists workspace NAMES, not ids — select by visible row order.
      await page.locator('aside button', { hasText: /./ }).nth(1).click();
    });
    await page.goto('/projects');
    await expect(page.getByText(projectA)).toBeVisible();
    await expect(page.getByText(projectB)).not.toBeVisible();

    // Act — switch to workspace B through the SAME control, WITHOUT navigating away.
    await (await openMobileWorkspaceSwitcher(page)).click();
    await page.locator('aside button', { hasText: /./ }).nth(2).click();

    // Assert — the still-mounted Projects page must drop A and show B.
    await expect(page.getByText(projectA)).not.toBeVisible();
    await expect(page.getByText(projectB)).toBeVisible();
  });
});
