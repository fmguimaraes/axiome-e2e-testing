import { expect, test, type Page } from '@playwright/test';
import { apiUrl, BASE_URL } from '../../config/env';
import {
  createE3World,
  disposeE3World,
  launchAndFinish,
  provisionPlan,
  setPlanSuggestionsSwitch,
  signInBrowser,
  suggestionsPath,
  uploadAndResolve,
  WS,
  type E3Plan,
  type E3World,
  type Session,
} from './e3/e3-world';

/**
 * AXI-2609 (epic AXI-2600 — FR50–FR53, FR58, AC28, AC29, EC17, EC19; owner ruling OQ-5 / D11) —
 * "What else can your data answer?" on the Study page, once the plan has results.
 *
 * Scenarios: `axiome-docs/manual-e2e/AXI-2598-Investigator-Handover.md` § AXI-2609 (SC-2609-01..05).
 * API + one real browser page per visual check; self-provisioned (`e3/e3-world.ts`), new project
 * per run inside `HANDOVER_WORKSPACE_ID`. The right is granted by the spec to a throwaway role
 * (D40: never by migration). The workspace switch is restored after its scenario.
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 300_000 });

const TITLE = 'What else can your data answer?';
let world: E3World;
let plan: E3Plan;

test.beforeAll(async () => {
  test.skip(!WS, 'HANDOVER_WORKSPACE_ID not configured');
  world = await createE3World();
});

test.afterAll(async () => {
  await disposeE3World(world);
});

interface StudyTraffic {
  /** Every candidates request the page sent. */
  candidates: string[];
  /** Every workspace-switch answer the page read (`true`/`false`). */
  switchReads: string[];
}

/**
 * Open the Study page as `who` and wait until it shows the expected state (`data-study-state`) —
 * an absence asserted before the page reached its state would pass for the wrong reason.
 */
async function openStudy(page: Page, who: Session, state: string | RegExp): Promise<StudyTraffic> {
  const traffic: StudyTraffic = { candidates: [], switchReads: [] };
  page.on('request', (r) => {
    if (/\/saps\/[^/]+\/versions\/[^/]+\/suggestions/.test(r.url())) traffic.candidates.push(r.url());
  });
  page.on('response', async (r) => {
    if (r.url().includes('/opening-templates/plan-suggestions-enabled'))
      traffic.switchReads.push(await r.text().catch(() => '?'));
  });
  await signInBrowser(page, who, world.orgId, plan.projectId);
  await page.goto(`${BASE_URL}/projects/${plan.projectId}/study`);
  await expect(page.getByTestId('study-status-block')).toHaveAttribute('data-study-state', state, {
    timeout: 60_000,
  });
  return traffic;
}

test.describe('AXI-2609 post-run candidates @SI-065 @SI-045 @SI-010', () => {
  test('AXI-2609.0 provision a declared plan, upload and resolve its data @SI-065', async () => {
    const provisioned = await provisionPlan(world, '2609');
    const datasetId = await uploadAndResolve(world, provisioned);
    plan = { ...provisioned, datasetId };
  });

  test('AXI-2609.1 SC-2609-01 AC29/OQ-5 — before results: the read says no_results and the page shows no section, sends no request @SI-065', async ({ page }) => {
    const res = await world.explorer.api.get(apiUrl(suggestionsPath(plan)));
    expect(res.status(), await res.text()).toBe(200);
    expect(await res.json()).toEqual({ status: 'no_results' });

    const traffic = await openStudy(page, world.explorer, /^[3-6]$/);
    await page.waitForLoadState('networkidle');
    await expect(page.getByText(TITLE)).toHaveCount(0);
    expect(traffic.candidates).toEqual([]);
  });

  test('AXI-2609.2 SC-2609-02 AC28 FR50–FR52 — after results: at most five deterministic candidates, none the plan already answers @SI-065 @SI-045', async ({ page }) => {
    await launchAndFinish(world, plan);

    const first = await (await world.explorer.api.get(apiUrl(suggestionsPath(plan)))).json();
    const again = await (await world.explorer.api.get(apiUrl(suggestionsPath(plan)))).json();
    expect(first.status).toBe('ok');
    expect(again, 'deterministic: the same read twice is the same answer').toEqual(first);
    expect(first.suggestions.length).toBeGreaterThan(0);
    expect(first.suggestions.length).toBeLessThanOrEqual(5);
    expect(first.suggestions.map((s: any) => s.rank)).toEqual(first.suggestions.map((_: unknown, i: number) => i + 1));
    for (const s of first.suggestions) {
      expect(s.parameters.datasetId, 'FR51: computed on the dataset the run used').toBe(plan.datasetId);
      expect(s.question).toBeTruthy();
      expect(s.methodSubtitle).toBeTruthy();
      const isPlanQuestion = s.templateId === 'T2' && s.parameters.groupingColumn === 'group' && s.parameters.outcome === 'pct';
      expect(isPlanQuestion, `FR52: the plan's own question is never offered (${JSON.stringify(s)})`).toBe(false);
    }
    expect(first.datasets.map((d: any) => d.datasetId)).toEqual([plan.datasetId]);

    const traffic = await openStudy(page, world.explorer, '7');
    const section = page.getByTestId('study-post-run-candidates');
    await expect(section).toBeVisible({ timeout: 30_000 });
    await expect(section.getByText(TITLE)).toBeVisible();
    await expect(section.getByTestId('study-post-run-candidate')).toHaveCount(first.suggestions.length);
    await expect(section.getByTestId('study-post-run-candidate-question').first()).toHaveText(first.suggestions[0].question);
    await expect(section.getByTestId('study-post-run-candidate-method').first()).toHaveText(first.suggestions[0].methodSubtitle);
    expect(traffic.switchReads).toContain('true');
    expect(traffic.candidates.length).toBeGreaterThan(0);
  });

  test('AXI-2609.3 SC-2609-03 AC29/EC19 FR58 — without the right: the route refuses and the page shows no section, sends no request @SI-010', async ({ page }) => {
    const res = await world.plain.api.get(apiUrl(suggestionsPath(plan)));
    expect(res.status()).toBe(403);

    const traffic = await openStudy(page, world.plain, '7');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('study-post-run-candidates')).toHaveCount(0);
    expect(traffic.candidates).toEqual([]);
    expect(traffic.switchReads, 'no right: not even the switch is read').toEqual([]);
  });

  test('AXI-2609.4 SC-2609-04 EC19 FR58 — workspace switch off: the read says disabled and the page sends no request @SI-010', async ({ page }) => {
    const restore = await setPlanSuggestionsSwitch(world.admin, false);
    try {
      const res = await world.explorer.api.get(apiUrl(suggestionsPath(plan)));
      expect(await res.json()).toEqual({ status: 'disabled' });

      const traffic = await openStudy(page, world.explorer, '7');
      await expect.poll(() => traffic.switchReads, { timeout: 30_000 }).toContain('false');
      await page.waitForLoadState('networkidle');
      await expect(page.getByTestId('study-post-run-candidates')).toHaveCount(0);
      expect(traffic.candidates).toEqual([]);
    } finally {
      await restore();
    }
  });

  test('AXI-2609.5 SC-2609-05 confinement — a version id from another project reads as not found @SI-010', async () => {
    const other = { ...plan, projectId: plan.projectId, sapVersionId: '00000000-0000-4000-8000-000000000000' };
    const res = await world.explorer.api.get(apiUrl(suggestionsPath(other)));
    expect(res.status()).toBe(404);
  });
});
