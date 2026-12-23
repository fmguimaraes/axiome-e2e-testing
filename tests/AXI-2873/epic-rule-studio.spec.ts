import { test, expect, type Page } from '@playwright/test';
import { RuleStudioWorld, RUN, SIGNAL, bareActor, canvasNode, reviewableDefinition, seedSession, twoConditionDefinition } from './harness/world';

/**
 * Epic AXI-2873 Rule Studio — epic-level E2E (W5 cross-story flows).
 * Scenarios: `axiome-docs/manual-e2e/AXI-2873-Rule-Studio.md` (§2.x ids in each describe).
 *
 * E2E CONTRACT: `/rules/:id` = Studio (view; Edit enters edit mode on the same page, `data-mode`
 * on `rule-studio-page`), `/rules/:id/classic` = classic detail, `/rules/new` = Studio in create
 * mode (story AXI-2883, `create-rule-setup`), `/rules/new/classic` = classic create.
 *
 * Selectors re-read off axiome-front main on 2026-12-12 (after the VR-gap fixes AXI-2886..2898,
 * 2890, 2909 and the server-allocated code, AXI-2982). Remaining guesses are tagged `GUESS:`; EC18 (browser Back / reload leave-guard) is
 * covered by `AXI-3186-leave-guard-back.spec.ts`.
 */

let world: RuleStudioWorld;

test.beforeAll(async () => {
  world = await RuleStudioWorld.create();
});
test.afterAll(async () => {
  await world.dispose();
});

/**
 * The demo front is the unbundled Vite dev server: one load is ~3600 requests and took 14-32 s on a
 * busy host (2026-12-12). Only the FIRST paint gets this allowance; every other assertion keeps 5 s.
 */
const FIRST_PAINT = { timeout: 60_000 };
test.describe.configure({ timeout: 240_000 });

async function openStudio(page: Page, id: string): Promise<void> {
  await page.goto(`/rules/${id}`);
  await expect(page.getByTestId('rule-studio-page')).toBeVisible(FIRST_PAINT);
}

async function startEdit(page: Page): Promise<void> {
  await page.getByTestId('rule-studio-primary-action').click();
  await expect(page.getByTestId('rule-studio-page')).toHaveAttribute('data-mode', 'edit');
  await expect(page.getByTestId('rule-studio-edit-toolbar')).toBeVisible();
}

async function seededOrSkip(code: string) {
  const row = await world.findSeeded(code);
  test.skip(!row, `seeded rule ${code} not present on this stack`);
  return row!;
}

test.describe('AXI-2873 §2.1 view state', { tag: ['@SI-035', '@SI-030'] }, () => {
  test('AC1 AC2 — one page: header, lifecycle strip, canvas, drawer; breadcrumb shows the code, not the UUID', async ({ page }) => {
    const rule = await seededOrSkip('IMM-ACT-01');
    await openStudio(page, rule.id);
    await expect(page.getByTestId('rule-studio-page')).toHaveAttribute('data-mode', 'view');
    await expect(page.getByTestId('rule-studio-header')).toContainText('IMM-ACT-01');
    await expect(page.getByTestId('rule-studio-lifecycle-strip')).toBeVisible();
    await expect(page.getByTestId('rule-canvas')).toBeVisible();
    await expect(page.getByTestId('rule-studio-drawer')).toBeVisible();
    // GUESS: breadcrumb is the first <nav> that is not the tab strip; it must carry the code, never the id.
    const crumb = page.getByRole('navigation').filter({ hasText: 'Rules' }).first();
    await expect(crumb).toContainText('IMM-ACT-01');
    await expect(crumb).not.toContainText(rule.id);
  });

  test('AC2 — view state renders no input form (FR5)', async ({ page }) => {
    const rule = await seededOrSkip('IMM-ACT-01');
    await openStudio(page, rule.id);
    await expect(page.getByTestId('rule-canvas')).toBeVisible();
    await expect(page.getByTestId('rule-studio-add-source-open').or(page.getByTestId('rule-studio-sources-empty'))).toBeVisible();
    // The onboarding tour's "Resume …" prompt is also a dialog and is not part of this page.
    await expect(page.getByRole('dialog').filter({ hasNotText: 'where you left off' })).toHaveCount(0);
    // No input/textarea in the definition column: canvas, sources rail (the add-source form lives in a dialog).
    await expect(page.getByTestId('rule-canvas').locator('input, textarea')).toHaveCount(0);
    await expect(page.getByTestId('rule-studio-sources-rail').locator('input, textarea')).toHaveCount(0);
  });

  test('AC3 — exactly three tabs; Binding is absent for an Interpretation rule and present for a QC rule', async ({ page }) => {
    const interp = await seededOrSkip('IMM-ACT-01');
    await openStudio(page, interp.id);
    const tabs = page.locator('[data-testid^="rule-studio-tab-"]');
    await expect(tabs).toHaveText([/^Definition$/, /^Lineage · uses \d+ rules?$/, /^History · versions, approvals, audit$/]);
    await expect(page.getByRole('button', { name: /^(Overview|Logic|Binding|Versions|Audit Log)$/ })).toHaveCount(0);
    await page.getByTestId('rule-studio-tab-lineage').click();
    await expect(page.getByTestId('rule-studio-lineage-tab')).toBeVisible();
    await expect(page.getByTestId('rule-studio-lineage-tab').getByText(/binding/i)).toHaveCount(0);

    const qc = await seededOrSkip('IMM-QC-01');
    await openStudio(page, qc.id);
    await page.getByTestId('rule-studio-tab-lineage').click();
    // GUESS: the embedded RuleBindingEditor carries the word "Binding" in a heading.
    await expect(page.getByTestId('rule-studio-lineage-tab').getByText(/binding/i).first()).toBeVisible();
  });

  test('AC3 — History merges versions, approvals and audit events in time order', async ({ page }) => {
    const rule = await seededOrSkip('IMM-ACT-01');
    await openStudio(page, rule.id);
    await page.getByTestId('rule-studio-tab-history').click();
    const rows = page.getByTestId('rule-history-entry');
    await expect(rows.first()).toBeVisible();
    // Newest-first or oldest-first, but monotone: the rendered timestamps never zig-zag.
    const times = await rows.evaluateAll((els) =>
      els.map((el) => Date.parse((el.textContent ?? '').match(/\d{1,2}\/\d{1,2}\/\d{2,4}.*?(AM|PM|\d{2}:\d{2}(:\d{2})?)/)?.[0] ?? '')),
    ); // GUESS: locale string shape from toLocaleString(); NaN entries are dropped below.
    const valid = times.filter((t) => !Number.isNaN(t));
    const asc = [...valid].sort((a, b) => a - b);
    const desc = [...asc].reverse();
    expect([JSON.stringify(asc), JSON.stringify(desc)]).toContain(JSON.stringify(valid));
  });

  test('AC6 — a published system rule keeps its unread-input warning, in the quiet form (AXI-2890)', async ({ page }) => {
    const rule = await seededOrSkip('IMM-ACT-01');
    await openStudio(page, rule.id);
    const soft = page.getByTestId('canvas-soft-warning-tag');
    await expect(soft.first()).toBeVisible();
    await expect(soft.first()).toHaveText('Not read by any condition');
  });

  test('AC17 — a QC rule opens its Definition in the classic form inside the new shell; classic page stays reachable', async ({ page }) => {
    const qc = await seededOrSkip('IMM-QC-01');
    await openStudio(page, qc.id);
    await expect(page.getByTestId('rule-studio-classic-fallback')).toBeVisible();
    await page.goto(`/rules/${qc.id}/classic`);
    await expect(page).toHaveURL(new RegExp(`/rules/${qc.id}/classic$`));
    await expect(page.getByTestId('rule-studio-page')).toHaveCount(0);
  });

  test('AC22 — interpretation branches, when stored, are listed read-only', async ({ page }) => {
    let seen = false;
    for (const code of ['IMM-COMP-01', 'IMM-ACT-01']) {
      const row = await world.findSeeded(code);
      if (!row) continue;
      await openStudio(page, row.id);
      if (await page.getByTestId('interpretation-branches-card').count()) {
        seen = true;
        await expect(page.getByTestId('interpretation-branches-card').locator('input, textarea, select')).toHaveCount(0);
      }
    }
    test.skip(!seen, 'no seeded rule on this stack carries interpretationBranches');
  });
});

test.describe('AXI-2873 §2.2 canvas from the stored rule', { tag: ['@SI-035'] }, () => {
  test('AC5 AC6 — typed upstream output framed under its rule, standalone input, root shown, unlinked nodes warned', async ({ page }) => {
    const key = SIGNAL.upstream;
    const upstream = await world.draftRule('up', { outputFields: [{ key, type: 'number', description: 'upstream' }] });
    const def = {
      signals: [`summary_metric:${key}`, `feature:e2e_plain_${RUN}`, `feature:e2e_unused_${RUN}`],
      attributeEvaluations: [
        { id: 'c1', attributeKey: key, operator: '>=', value: 1, valueType: 'number', label: 'Up high' },
        { id: 'orphan', attributeKey: SIGNAL.orphan, operator: '>=', value: 1, valueType: 'number', label: 'Orphan eval' },
      ],
      expression: { type: 'AND', children: [{ type: 'LEAF', evaluationId: 'c1' }] },
    };
    const consumer = await world.draftRule('consumer', def);
    await openStudio(page, consumer.id);
    await expect(canvasNode(page, 'frame').filter({ hasText: upstream.code })).toBeVisible();
    await expect(canvasNode(page, 'input').filter({ hasText: key })).toBeVisible();
    await expect(canvasNode(page, 'input').filter({ hasText: `e2e_plain_${RUN}` })).toBeVisible();
    await expect(canvasNode(page, 'logic')).not.toHaveCount(0); // root shown even with ONE condition (EC4, FR18)
    await expect(canvasNode(page, 'outputs')).toBeVisible();
    await expect(canvasNode(page, 'condition').filter({ hasText: 'Orphan eval' })).toContainText('Not referenced by the expression');
    const unused = canvasNode(page, 'input').filter({ hasText: `e2e_unused_${RUN}` });
    await expect(unused).toContainText(/Not read by any condition|Source rule not recorded/);
    await expect(unused.getByTestId('canvas-soft-warning-tag')).toHaveCount(0); // a draft keeps the loud warning (AXI-2890)
  });

  test('AC4 — the "reads as" sentence on the Definition tab is identical across loads, present in edit state, and never stored', async ({ page }) => {
    const rule = await world.draftRule('reads', twoConditionDefinition());
    const before = (await world.rule(rule.id)).logicSummary ?? null;
    await openStudio(page, rule.id);
    const sentence = page.getByTestId('rule-studio-reads-as');
    await expect(sentence).toBeVisible();
    const first = await sentence.innerText();
    await page.reload();
    await expect(sentence).toBeVisible(FIRST_PAINT);
    expect(await sentence.innerText()).toBe(first);
    await startEdit(page);
    await expect(sentence).toBeVisible(); // edit state keeps it (hidden only while the review screen shows)
    expect((await world.rule(rule.id)).logicSummary ?? null).toBe(before);
  });
});

test.describe('AXI-2873 §2.3 review screen', { tag: ['@SI-035'] }, () => {
  test('AC13 AC14 — in-review rule shows the change list, checks and not-tested; actions follow the review capability the server returns', async ({ page }) => {
    const rule = await world.draftRule('review', reviewableDefinition());
    expect((await world.rule(rule.id)).status, 'fixture must pass the checked gate').toBe('checked');
    const submitted = await world.api.post(`/api/v1/rules/${rule.id}/submit-for-review`, {});
    expect(submitted.status, JSON.stringify(submitted.body)).toBeLessThan(300);
    await openStudio(page, rule.id);
    await expect(page.getByTestId('rule-review-screen')).toBeVisible();
    await expect(page.getByTestId('rule-review-check-summary')).toBeVisible();
    await expect(page.getByTestId('rule-review-not-tested')).toBeVisible();
    await expect(page.getByTestId('rule-change-list').or(page.getByTestId('rule-change-list-empty'))).toBeVisible();
    // The server's `review` block decides who may act; the page only follows it (AC14, NFR5).
    const review = (await world.rule(rule.id)).review;
    await expect(page.getByTestId('rule-review-approve')).toHaveCount(review.canApprove ? 1 : 0);
    await expect(page.getByTestId('rule-review-request-changes')).toHaveCount(review.canRequestChanges ? 1 : 0);

    // Approver's view. The e2e identity does not hold `rule:publish` on the demo stack, so the capability
    // is set on the RESPONSE: this proves the page renders the actions, not that the server grants them.
    await page.route(`**/api/v1/rules/${rule.id}`, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const target = body.data ?? body;
      target.review = { ...target.review, canApprove: true, canRequestChanges: true };
      await route.fulfill({ response, json: body });
    });
    await openStudio(page, rule.id);
    await expect(page.getByTestId('rule-review-approve')).toBeVisible();
    await expect(page.getByTestId('rule-review-request-changes')).toBeVisible();
    await page.unroute(`**/api/v1/rules/${rule.id}`);

  });

  test('AC14 — a caller with no rule rights sees no review action', async ({ page }) => {
    const rule = await world.draftRule('review-bare', reviewableDefinition());
    const submitted = await world.api.post(`/api/v1/rules/${rule.id}/submit-for-review`, {});
    expect(submitted.status, JSON.stringify(submitted.body)).toBeLessThan(300);
    const bare = await bareActor('reviewer');
    await seedSession(page, bare);
    const read = page.waitForResponse((r) => r.url().endsWith(`/api/v1/rules/${rule.id}`), FIRST_PAINT);
    await page.goto(`/rules/${rule.id}`);
    // On the demo stack the server refuses the read itself; either way no review action may show.
    const readable = (await read).ok();
    if (readable) await expect(page.getByTestId('rule-review-screen')).toBeVisible();
    else await expect(page.getByTestId('rule-review-screen')).toHaveCount(0);
    await expect(page.getByTestId('rule-review-approve')).toHaveCount(0);
    await expect(page.getByTestId('rule-review-request-changes')).toHaveCount(0);
  });
});

test.describe('AXI-2873 §2.4 edit state', { tag: ['@SI-035', '@SI-030'] }, () => {
  test('AC1 AC9 AC16 — Edit enters edit mode on the same page, code stays read-only, an untouched save sends no request and keeps the version', async ({ page }) => {
    const rule = await world.draftRule('roundtrip', twoConditionDefinition());
    const v0 = (await world.rule(rule.id)).version;
    await openStudio(page, rule.id);
    await startEdit(page);
    await expect(page.getByTestId('rule-studio-header')).toContainText(rule.code);
    // Title and question are the only header fields; the code is text, not a field.
    await expect(page.getByTestId('rule-studio-header').locator('input')).toHaveCount(2);
    for (const id of ['rule-studio-title-input', 'rule-studio-question-input']) {
      await expect(page.getByTestId(id)).not.toHaveValue(rule.code);
    }
    const writes: string[] = [];
    page.on('request', (r) => {
      if (['PATCH', 'PUT', 'POST'].includes(r.method()) && r.url().includes(`/rules/${rule.id}`)) writes.push(r.method());
    });
    await page.getByTestId('rule-studio-save-draft').click();
    await expect(page.getByTestId('rule-studio-save-error')).toHaveCount(0);
    expect(writes).toEqual([]);
    expect((await world.rule(rule.id)).version).toBe(v0);
  });

  test('AC7 AC11 — add a standalone input, add a condition on it, group two conditions as ANY, undo; save writes only existing fields', async ({ page }) => {
    const rule = await world.draftRule('author', twoConditionDefinition());
    await openStudio(page, rule.id);
    await startEdit(page);
    await page.getByTestId('rule-studio-add-standalone').click();
    const dialog = page.getByRole('dialog', { name: 'Add a standalone input' });
    await dialog.getByRole('combobox').selectOption('feature:');
    await dialog.getByPlaceholder('e.g. cd4_count').fill(SIGNAL.added);
    await dialog.getByRole('button', { name: 'Add input' }).click();
    const newInput = canvasNode(page, 'input').filter({ hasText: SIGNAL.added });
    await expect(newInput).toBeVisible();
    await expect(newInput).toContainText(/changed|proposed/i); // NFR10: change carried by text, not only colour
    await expect(page.getByTestId('rule-studio-base-version')).toContainText(/Draft based on version v\d+/);
    await expect(page.getByTestId('rule-studio-base-version')).toContainText('1 change'); // FR48/FR49

    await newInput.getByTestId('canvas-add-condition-trigger').click();
    // The node's trigger opens the input's inspector; the form is one click further.
    await page.getByTestId('input-inspector').getByRole('button', { name: 'Condition on this input' }).click();
    const form = page.getByTestId('add-condition-form');
    await form.getByRole('combobox').first().selectOption('number'); // a standalone input has no inferred type
    await form.getByPlaceholder('Label (optional)').fill('New cond');
    await form.getByRole('button', { name: 'Add condition' }).click();
    await expect(canvasNode(page, 'condition').filter({ hasText: 'New cond' })).toBeVisible();

    await canvasNode(page, 'condition').filter({ hasText: 'A high' }).click();
    await canvasNode(page, 'condition').filter({ hasText: 'B high' }).click({ modifiers: ['Shift'] });
    await expect(page.getByTestId('logic-toolbar-group')).toBeVisible();
    await page.getByTestId('logic-toolbar-group').getByRole('button', { name: /any/i }).click();
    await expect(canvasNode(page, 'logic').filter({ hasText: /any/i })).toBeVisible();

    await page.getByTestId('rule-studio-edit-toolbar').getByRole('button', { name: 'Undo' }).click();
    await expect(canvasNode(page, 'logic').filter({ hasText: /any/i })).toHaveCount(0);

    await page.getByTestId('rule-studio-save-draft').click();
    await expect(page.getByTestId('rule-studio-save-error')).toHaveCount(0);
    const saved = await world.rule(rule.id);
    expect(saved.signals).toContain(`feature:${SIGNAL.added}`);
    expect(saved.attributeEvaluations.some((e: any) => e.label === 'New cond')).toBe(true);
  });

  test('AC7 — add an input from a rule (picker excludes the rule itself)', async ({ page }) => {
    const key = `e2e_pick_${RUN}`;
    const upstream = await world.draftRule('pickup', { outputFields: [{ key, type: 'number', description: 'x' }] });
    const rule = await world.draftRule('picker', twoConditionDefinition());
    await openStudio(page, rule.id);
    await startEdit(page);
    await page.getByTestId('rule-studio-add-from-rule').click();
    const dialog = page.getByRole('dialog', { name: 'Add inputs from a rule' });
    await dialog.getByRole('textbox').fill(upstream.code); // GUESS: first textbox is the rule search
    await expect(dialog.getByTestId(`picker-rule-${upstream.id}`)).toBeVisible();
    await expect(dialog.getByTestId(`picker-rule-${rule.id}`)).toHaveCount(0);
    await dialog.getByTestId(`picker-rule-${upstream.id}`).click();
    await dialog.getByRole('checkbox').first().check(); // GUESS: one checkbox per output field
    await dialog.getByRole('button', { name: /^add/i }).click();
    await expect(canvasNode(page, 'input').filter({ hasText: key })).toBeVisible();
  });

  test('AC8 AC10 — outputs inspector editable in edit and read-only in view; checklist shows server result with no error on untouched fields', async ({ page }) => {
    const rule = await world.draftRule('outputs', twoConditionDefinition());
    await openStudio(page, rule.id);
    await canvasNode(page, 'outputs').click();
    const selected = page.getByTestId('definition-rail-selected-node');
    await expect(selected).toContainText('e2e_verdict');
    await expect(selected.locator('input, textarea, select')).toHaveCount(0);
    await page.getByTestId('rule-studio-drawer-tab-checklist').click();
    await expect(page.getByTestId('rule-studio-drawer-tab-checklist')).toBeVisible();
    await expect(page.getByTestId('checklist-progress')).toBeVisible();
    await expect(page.getByTestId('rule-studio-page').locator('[aria-invalid="true"]')).toHaveCount(0);
    await startEdit(page);
    await canvasNode(page, 'outputs').click();
    const inspector = page.getByTestId('rule-studio-outputs-inspector');
    await expect(inspector).toBeVisible();
    await inspector.getByRole('button', { name: 'Add', exact: true }).first().click();
    await expect(page.getByTestId('outputs-inspector-pending')).toBeVisible(); // a blank row is kept, not yet in the draft
    await inspector.getByPlaceholder('key (e.g., immune_activation)').last().fill('e2e_added');
    await inspector.getByPlaceholder('description').last().fill('Added in the Studio');
    await expect(page.getByTestId('outputs-inspector-pending')).toHaveCount(0);
    await expect(canvasNode(page, 'outputs')).toContainText('e2e_added');
    await page.getByTestId('rule-studio-save-draft').click();
    await expect
      .poll(async () => (await world.rule(rule.id)).outputFields)
      .toEqual([
        { key: 'e2e_verdict', type: 'boolean', description: 'E2E verdict' },
        { key: 'e2e_added', type: 'boolean', description: 'Added in the Studio' },
      ]);
    await expect(page.getByTestId('rule-studio-save-error')).toHaveCount(0);
    await page.getByTestId('rule-studio-drawer-tab-settings').click();
    await expect(page.getByTestId('rule-studio-drawer-tab-settings')).toBeVisible();
  });

  test('AC18 — canvas actions are keyboard reachable; selection is carried by a text tag', async ({ page }) => {
    const rule = await world.draftRule('kbd', twoConditionDefinition());
    await openStudio(page, rule.id);
    await startEdit(page);
    const trigger = canvasNode(page, 'input').first().getByTestId('canvas-add-condition-trigger');
    await trigger.focus();
    await expect(trigger).toBeFocused();
    await page.keyboard.press('Enter');
    const addCondition = page.getByTestId('input-inspector').getByRole('button', { name: 'Condition on this input' });
    await addCondition.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('add-condition-form')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await canvasNode(page, 'condition').first().click({ modifiers: ['Shift'] });
    await expect(page.getByTestId('canvas-node-selected-tag')).toContainText(/selected/i);
  });

  test('AC1 — leaving edit mode with unsaved actions asks for confirmation (NFR11); dismissing keeps the draft', async ({ page }) => {
    const rule = await world.draftRule('leave', twoConditionDefinition());
    await openStudio(page, rule.id);
    await startEdit(page);
    await page.getByTestId('rule-studio-add-standalone').click();
    await page.getByRole('dialog', { name: 'Add a standalone input' }).getByPlaceholder('e.g. cd4_count').fill(`e2e_dirty_${RUN}`);
    await page.getByRole('dialog', { name: 'Add a standalone input' }).getByRole('button', { name: 'Add input' }).click();
    let message = '';
    page.once('dialog', async (d) => {
      message = d.message();
      await d.dismiss();
    });
    await page.getByRole('link', { name: /rules/i }).first().click(); // GUESS: any in-app link; side nav "Rules"
    await expect.poll(() => message).toMatch(/unsaved changes/i);
    await expect(page).toHaveURL(new RegExp(`/rules/${rule.id}$`));
    await expect(canvasNode(page, 'input').filter({ hasText: `e2e_dirty_${RUN}` })).toBeVisible();
  });
});

test.describe('AXI-2873 §2.5 assistant shell', { tag: ['@SI-035', '@SI-030'] }, () => {
  test('AC12 — the Assistant tab does not exist in view state or without debug mode', async ({ page }) => {
    const rule = await world.draftRule('assist-off', twoConditionDefinition());
    await openStudio(page, rule.id);
    await expect(page.getByRole('button', { name: 'Assistant', exact: true })).toHaveCount(0);
    await startEdit(page);
    const me = await world.api.get('/api/v1/auth/me');
    test.skip(me.body?.debugMode === true, 'admin holds a debug-mode role on this stack; flag-off needs a non-debug caller');
    await expect(page.getByTestId('rule-studio-assistant-tab')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Assistant', exact: true })).toHaveCount(0);
  });

  test('AC11 AC12 — with debug mode on, a fixture change set previews as dashed nodes, applies as a whole, makes no model call', async ({ page }) => {
    // The e2e identity holds no debug-mode role on the demo stack: set the flag on its own profile response.
    await page.route('**/api/v1/auth/me', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      (body.data ?? body).debugMode = true;
      await route.fulfill({ response, json: body });
    });
    const rule = await world.draftRule('assist-on', twoConditionDefinition());
    await openStudio(page, rule.id);
    await startEdit(page);
    await page.getByRole('button', { name: 'Assistant', exact: true }).click();
    await expect(page.getByTestId('rule-studio-assistant-tab')).toBeVisible();
    // Data requests only: the dev server also serves the tab's own source files from an `assistant/` path.
    const calls: string[] = [];
    page.on('request', (r) => {
      const isData = ['fetch', 'xhr'].includes(r.resourceType());
      if (isData && (r.method() !== 'GET' || /anthropic|openai|llm|assistant|chat/i.test(r.url()))) calls.push(`${r.method()} ${r.url()}`);
    });
    await page.getByTestId('assistant-load-example').click();
    await expect(page.getByTestId('assistant-change-set-preview')).toBeVisible();
    await expect(canvasNode(page, 'input').or(canvasNode(page, 'condition')).filter({ hasText: /proposed/i }).first()).toBeVisible();
    await page.getByTestId('assistant-review-and-apply').click();
    await expect(page.getByTestId('assistant-change-set-preview')).toHaveCount(0);
    await expect(page.getByTestId('rule-studio-save-error')).toHaveCount(0);
    expect(calls).toEqual([]);

    await page.getByTestId('assistant-load-example').click();
    await page.getByTestId('assistant-discard').click();
    await expect(page.getByTestId('assistant-change-set-preview')).toHaveCount(0);
  });
});

test.describe('AXI-2873 §2.6 tracking funnel', { tag: ['@SI-030'] }, () => {
  test('AC21 — opened, edit_started and classic_form_opened each emit once with the rule id and type, and no rule text', async ({ page }) => {
    const rule = await world.draftRule('track', twoConditionDefinition());
    // The demo front runs with tracking off. Turn the real switch on for this page only, and catch
    // the batches at the network edge so no test event reaches the store.
    await page.route('**/src/lib/analytics.ts*', async (route) => {
      const response = await route.fetch();
      const source = await response.text();
      expect(source, 'Vite env preamble').toContain('import.meta.env = {');
      const body = source.replace('import.meta.env = {', 'import.meta.env = {"VITE_ANALYTICS_ENABLED": "true", ');
      await route.fulfill({ response, body });
    });
    const seen: string[] = [];
    await page.route('**/api/v1/events', async (route) => {
      seen.push(route.request().postData() ?? '');
      await route.fulfill({ status: 202, json: {} });
    });
    await openStudio(page, rule.id);
    await startEdit(page);
    await page.getByRole('link', { name: /classic view/i }).click(); // GUESS: ClassicFormLink renders an anchor
    // The sink batches over a 5 s window.
    await expect.poll(() => seen.join('\n'), { timeout: 30_000 }).toContain('rule_classic_form_opened');
    const all = seen.join('\n');
    for (const name of ['rule_studio_opened', 'rule_studio_edit_started', 'rule_classic_form_opened']) {
      expect(all.split(`"${name}"`).length - 1, name).toBe(1);
    }
    expect(all).toContain(rule.id);
    expect(all).not.toContain(SIGNAL.a); // no signal name / rule text in events
    expect(all).not.toContain('A high');
  });
});

test.describe('AXI-2873 §2.7 create state (story AXI-2883)', { tag: ['@SI-035', '@SI-030'] }, () => {
  async function pickInterpretationWithPrefix(page: Page): Promise<void> {
    await page.goto('/rules/new');
    await expect(page.getByTestId('rule-studio-page')).toHaveAttribute('data-mode', 'create', FIRST_PAINT);
    await page.getByTestId('create-rule-type-INTERPRET_RULE').click();
    await expect(page.getByTestId('create-rule-type-INTERPRET_RULE')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('create-rule-new-prefix').fill('ETW');
    await page.getByTestId('create-rule-new-prefix').blur();
    // Chips exist only for prefixes already in use; a new one shows in the derived code.
    await expect(page.getByTestId('rule-code-badge')).toHaveText(/^ETW-INT-\d{2}$/);
  }

  test('AC1 AC9 — /rules/new opens the Studio in create mode; code is derived and read-only; submit is blocked until title', async ({ page }) => {
    await pickInterpretationWithPrefix(page);
    const badge = page.getByTestId('rule-code-badge');
    await expect(badge).toHaveText(/^ETW-INT-\d{2}$/);
    await expect(badge.locator('input')).toHaveCount(0); // read-only: not a field
    await expect(page.getByTestId('rule-studio-create-submit')).toBeDisabled();
    await expect(page.getByTestId('rule-studio-create-blocker')).toBeVisible();
  });

  test('AC7 AC10 — create state: add a standalone input, no error before a field is touched; Create rule is saved and opens the Studio', async ({ page }) => {
    await pickInterpretationWithPrefix(page);
    await expect(page.getByTestId('rule-studio-page').locator('[aria-invalid="true"]')).toHaveCount(0);
    await expect(page.getByTestId('rule-studio-create-error')).toHaveCount(0);
    await page.getByTestId('rule-studio-add-standalone').click();
    const dialog = page.getByRole('dialog', { name: 'Add a standalone input' });
    await dialog.getByPlaceholder('e.g. cd4_count').fill(`e2e_c_${RUN}`);
    await dialog.getByRole('button', { name: 'Add input' }).click();
    await expect(canvasNode(page, 'input').filter({ hasText: `e2e_c_${RUN}` })).toBeVisible();
    await expect(page.getByTestId('rule-studio-drawer-tab-checklist')).toBeVisible();
    await page.getByTestId('rule-studio-create-title').fill(`E2E created ${RUN}`);
    await page.getByTestId('rule-studio-create-question').fill('E2E question?');
    await expect(page.getByTestId('rule-studio-create-submit')).toBeEnabled();
    await page.getByTestId('rule-studio-create-submit').click();
    await expect(page).toHaveURL(/\/rules\/(?!new)[^/]+$/);
    const id = page.url().split('/').pop()!;
    world.created.push(id); // cleaned up in afterAll
    await expect(page.getByTestId('rule-studio-page')).toHaveAttribute('data-mode', 'view');
    await expect(page.getByTestId('rule-studio-header')).toContainText(/ETW-INT-\d{2}/);
    expect((await world.rule(id)).signals).toContain(`summary_metric:e2e_c_${RUN}`);
  });

  test('AC17 — classic create stays reachable from the create page and at /rules/new/classic', async ({ page }) => {
    await page.goto('/rules/new');
    await page.getByRole('link', { name: 'Classic create' }).click();
    await expect(page).toHaveURL(/\/rules\/new\/classic$/);
    await expect(page.getByTestId('create-rule-setup')).toHaveCount(0);
    await expect(page.getByTestId('rule-studio-page')).toHaveCount(0);
  });
});
