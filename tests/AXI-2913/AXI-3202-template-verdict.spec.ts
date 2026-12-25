import { test, expect, type Page, type Request, type Route } from '@playwright/test';
import { adminApi, adminToken, type Api } from '../AXI-1400/harness/api';
import { ensureTenant, type Tenant } from '../AXI-1400/harness/seed';
import { anchorDataset, type AnchoredDataset } from '../AXI-1604/harness/anchor-dataset';
import { serveCarriers } from './harness/carriers';
import { silenceTours } from '../AXI-1904/harness/tours';
import { ingestCsvFixture, OPENING_TEMPLATES_PATH } from '../AXI-2308/harness/opening-templates';
import { gotoSettled, seedScope } from '../AXI-2308/harness/new-analysis';
import { launchAndDrain, wizardBody } from '../AXI-2308/harness/result-page';
import { requireThrowawayStack } from './harness/fixture-governance';

/**
 * AXI-3202 (epic AXI-2913 — A34, FR150-FR153, FR160, AC26, AC30, EC30, NFR16): a template binds
 * its interpretation rules per result operation (decision D20 PENDING — the lead recommendation is
 * built, one table in back `opening-template.interpretation-bindings.ts`), and the result page's
 * verdict panel shows the bound rule's stored reading, or a refusal that names the rule code and
 * why — never `unbound` for a bound operation, never a sentence.
 *
 * Scenario doc: `axiome-docs/manual-e2e/AXI-2913-Rule-Catalogue-Completion.md` §A34.
 *
 * Fixture: `tests/AXI-2308/fixtures/opening-templates-paul-header.csv` (AXI-2339; synthetic).
 * Preconditions: the stack's back carries AXI-3202 and its rule catalogue holds the A13 spec seeds
 * (seeded on boot of an empty catalogue, or by `POST /rules/seed-pack/deploy`). None of them is
 * published on a clean stack, so the run-and-read scenario (A34-4) stays `fixme` until the owner
 * publishes one (EC30, D15) — this suite never publishes a rule.
 * Run: `BASE_URL=<worktree Vite on this branch> API_BASE_URL=<its gateway>
 *   npx playwright test tests/AXI-2913/AXI-3202-* --project=chromium --no-deps`.
 * Never against the shared demo gateway (:3000): `beforeAll` approves seeded carriers (append-only).
 * A34-5 also needs the served front built with `VITE_ANALYTICS_ENABLED=true` (AXI3202_ANALYTICS=1).
 */

const FIXTURE = 'opening-templates-paul-header.csv';
const MAG4 = 'microbiote_igg4_mag4_27';
const ANALYTICS = process.env.AXI3202_ANALYTICS === '1';
const CODE = /^STAT-INT-\d+$/;

let api: Api;
let t: Tenant;
let dataset: AnchoredDataset;
let t1RunId: string;
let t3RunId: string;

const pagePath = (runId: string) => `/projects/${t.projectId}/runs/${runId}`;

async function resultPage(runId: string): Promise<any> {
  const res = await api.get(`/api/v1/projects/${t.projectId}/runs/${runId}/result-page`, t.headers);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

async function openPage(page: Page, runId: string): Promise<void> {
  await seedScope(page, t);
  await gotoSettled(page, pagePath(runId));
  await expect(page.getByTestId('rp-answer')).toBeVisible({ timeout: 120_000 });
}

test.describe.serial('AXI-3202 template interpretation bound per operation @SI-045 @SI-069 @SI-017 @SI-002 @SI-066 @SI-030', () => {
  test.beforeAll(async () => {
    test.setTimeout(600_000); // hooks are governed by setTimeout, never describe.configure
    await requireThrowawayStack('AXI-3202'); // FR130: never write to a shared stack
    api = await adminApi();
    t = await ensureTenant(api);
    const datasetId = await ingestCsvFixture(api, t, FIXTURE);
    const anchored = await anchorDataset(api, t.workspaceId, t.projectId, { datasetId });
    if (!anchored) throw new Error('fixture dataset could not be anchored');
    dataset = anchored;
    await serveCarriers(['stats.mann_whitney_u', 'stats.correlation_matrix']);
    await silenceTours(await adminToken());
    t1RunId = await launchAndDrain(api, t, wizardBody(t, dataset, 'T1', `Does ${MAG4} differ between F and M?`, 'compare_groups', [
      { slot: 'groupingColumn', value: 'sexe' }, { slot: 'groups', value: ['F', 'M'] }, { slot: 'outcome', value: MAG4 },
    ]));
    t3RunId = await launchAndDrain(api, t, wizardBody(t, dataset, 'T3', `Does igg4_g_l move with ${MAG4}?`, 'explore_dataset', [
      { slot: 'x', value: 'igg4_g_l' }, { slot: 'y', value: [MAG4] },
    ]));
  });

  test.afterAll(async () => {
    await api?.ctx.dispose();
  });

  test('A34-1 FR150 FR152 — the catalog carries one binding per bound operation, by library identity; T3 is unbound', async () => {
    // Act
    const res = await api.get(OPENING_TEMPLATES_PATH, t.headers);

    // Assert
    expect(res.status).toBe(200);
    const byId = Object.fromEntries((res.body as any[]).map((r) => [r.templateId, r]));
    expect(byId.T1.interpretationRules).toEqual([{ operationId: 'stats.mann_whitney_u', specKey: 'stat-int-mann-whitney-verdict' }]);
    expect(byId.B6.interpretationRules.map((b: any) => b.operationId)).toEqual(['stats.log_rank', 'stats.cox_proportional_hazards']);
    expect(byId.T3.interpretationRules).toBeUndefined();
  });

  test('A34-2 FR151 AC26 — a T1 run: the bound rule is unpublished, so the panel names its code and "unpublished"; never unbound, no sentence, no Run rule', async ({ page }) => {
    // Arrange
    const served = await resultPage(t1RunId);

    // Act
    await openPage(page, t1RunId);

    // Assert — the server's verdict
    expect(served.verdicts).toHaveLength(1);
    const [verdict] = served.verdicts;
    expect(verdict).toMatchObject({ state: 'refused', ruleState: 'unpublished' });
    expect(verdict.ruleCode).toMatch(CODE);
    expect(verdict.reason).toContain(`${verdict.ruleCode} is unpublished`);
    expect(verdict).not.toHaveProperty('sentence');
    expect(verdict).not.toHaveProperty('run');
    // Assert — the page
    const panel = page.getByTestId('rp-verdict');
    await expect(panel).toHaveAttribute('data-verdict-state', 'refused');
    await expect(page.getByTestId('rp-verdict-explanation')).toContainText(`${verdict.ruleCode} is unpublished`);
    await expect(page.getByTestId('rp-verdict-sentence')).toHaveCount(0);
    await expect(page.getByTestId('rp-verdict-run')).toHaveCount(0);
  });

  test('A34-3 FR152 — a T3 run (no rule bound): the panel says unbound, as before', async ({ page }) => {
    // Act
    await openPage(page, t3RunId);

    // Assert
    await expect(page.getByTestId('rp-verdict')).toHaveAttribute('data-verdict-state', 'unbound');
    await expect(page.getByTestId('rp-verdict-explanation')).toHaveText("This result's template declares no interpretation, so no reading is proposed.");
  });

  test.fixme('A34-4 FR153 AC26 — a published bound rule: Run rule goes through POST /rule-runs INTERPRET and the panel shows the stored reading', async ({ page }) => {
    // BLOCKED on the owner publishing the Mann-Whitney verdict spec rule (EC30, decision D15) and on a
    // project-default alpha and effectFloor. This suite never publishes a rule on a shared database.
    // Arrange
    const runs: string[] = [];
    page.on('request', (req: Request) => {
      if (req.method() === 'POST' && /\/rule-runs\b/.test(req.url())) runs.push(req.postData() ?? '');
    });
    await openPage(page, t1RunId);

    // Act
    await page.getByTestId('rp-verdict-run').click();

    // Assert
    await expect(page.getByTestId('rp-verdict')).toHaveAttribute('data-verdict-state', /proposed|accepted/, { timeout: 60_000 });
    await expect(page.getByTestId('rp-verdict-sentence')).toBeVisible();
    expect(runs.join('\n')).toContain('"runKind":"INTERPRET"');
  });

  test('A34-5 FR160 AC30 NFR16 — a shown reading emits template_verdict_viewed once, with template id, rule code and branch only', async ({ page }) => {
    test.skip(!ANALYTICS, 'AXI3202_ANALYTICS=1 is required: the served front must have VITE_ANALYTICS_ENABLED=true');
    // Arrange — the REAL page and response, only `verdicts` replaced by a stored reading (none can
    // exist live until a bound rule is published, EC30); the event path is what this pins.
    const events: unknown[] = [];
    page.on('request', (req: Request) => {
      if (req.method() === 'POST' && /\/events\b/.test(req.url())) {
        try { events.push(req.postDataJSON()); } catch { /* not JSON */ }
      }
    });
    await page.route('**/runs/*/result-page', async (route: Route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await route.fetch();
      const body = await response.json();
      const reading = {
        state: 'proposed', nodeId: body.results[0].nodeId, ruleCode: 'STAT-INT-31', ruleVersion: 1,
        sentence: `${MAG4} differs between the groups (p = 0.0010), and the effect size 0.612 reaches the declared effect floor.`,
        matchedBranchId: 'significant_and_large', decisionDraftId: 'dd-e2e',
      };
      await route.fulfill({ response, json: { ...body, verdicts: [reading] } });
    });

    // Act
    await openPage(page, t1RunId);

    // Assert
    await expect.poll(() => JSON.stringify(events).includes('template_verdict_viewed'), { timeout: 20_000 }).toBe(true);
    const wire = JSON.stringify(events);
    expect(wire.match(/template_verdict_viewed/g)).toHaveLength(1);
    expect(wire).toContain('"template_id":"T1"');
    expect(wire).toContain('"rule_code":"STAT-INT-31"');
    expect(wire).toContain('"branch":"significant_and_large"');
    expect(wire).toMatch(/"actor_role":"[^"]+"/);
  });
});
