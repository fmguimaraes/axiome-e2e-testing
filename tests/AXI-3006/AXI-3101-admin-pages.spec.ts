import { expect, test, type Page } from '@playwright/test';
import { randomInt } from 'node:crypto';
import { NO_STACK, newWord, openAs, PASSWORD, signIn } from '../AXI-3009/harness/agents-local';
import { startOn, whoIs } from '../AXI-3008/harness/proposals';
import { makeWorld, type World } from '../AXI-3010/harness/world';
import { NO_EVENTS, serveWithEvents, trackedOn, WITH_EVENTS } from '../AXI-3019/harness/drawer';
import { auditOf, audited } from './harness/evidence';
import { adminAt, administrator, API, ask, endOpenRuns, eventsOf, keepingSettings, member, ofType, QUESTION, reach, read, settingsOf } from './harness/runs';

/** AXI-3101 (epic AXI-3006): the pages of the administration. Scenarios and how to run them: `tests/AXI-3006/SCENARIOS.md`. */
test.describe('Agents: administration pages', { tag: ['@SI-031', '@SI-030'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  const waiting = async () => {
    const { id } = await startOn(world.person, world.project.id, 'update-this-project', 'Change the description to "Never applied"');
    expect((await reach(world.person, id, ['awaiting_approval'])).state).toBe('awaiting_approval');
    return id;
  };
  const status = (page: Page) => page.getByTestId('agent-status');
  const turnOff = async (page: Page) => {
    await status(page).getByRole('button', { name: 'Turn agents off' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Turn agents off' }).click();
  };

  test('FR13 (AXI-3101) — the administrator turns agents off and on again on the page: saved, kept and audited', async ({ page }) => {
    await keepingSettings(async (admin) => {
      const { id: userId } = await whoIs(admin);
      const { organizationId } = admin.place;
      await adminAt(page, '/agents/settings');
      await expect(status(page)).toContainText('On');
      const began = Date.now() - 1_000;
      const turned = (now: boolean) => audited(() => auditOf('agent_settings', organizationId), ({ changes }) => {
        const { enabled } = changes.changes as { enabled?: { old: boolean; new: boolean } };
        return Date.parse(String(changes.occurredAt)) >= began && enabled?.old === !now && enabled.new === now;
      });
      await turnOff(page);
      await expect(status(page).getByRole('button', { name: 'Turn agents on' })).toBeVisible();
      expect((await settingsOf(admin)).enabled).toBe(false);
      await page.reload();
      await expect(status(page)).toContainText('Off');
      await expect(status(page)).toContainText('Nobody can start a run');
      await expect(status(page)).toContainText('Last changed by');
      expect((await turned(false)).userId).toBe(userId);
      await status(page).getByRole('button', { name: 'Turn agents on' }).click();
      await expect(status(page).getByRole('button', { name: 'Turn agents off' })).toBeVisible();
      expect((await settingsOf(admin)).enabled).toBe(true);
      expect((await turned(true)).userId).toBe(userId);
    });
  });

  test('FR13 (AXI-3101) — the administrator saves a budget on the page: kept, in force and audited with the old and the new value', async ({ page }) => {
    await keepingSettings(async (admin) => {
      const { id: userId } = await whoIs(admin);
      const before = await settingsOf(admin);
      const wanted = randomInt(10_000, 99_999);
      await adminAt(page, '/agents/settings');
      const budget = page.getByTestId('agent-budget');
      await expect(budget.getByRole('button', { name: 'Save budget' }), 'nothing is changed yet').toBeDisabled();
      await budget.getByLabel('Tokens per run').fill('12.5');
      await expect(budget.getByRole('button', { name: 'Save budget' }), 'half a token is no limit').toBeDisabled();
      await budget.getByLabel('Tokens per run').fill(String(wanted));
      await budget.getByLabel('Cost per month').fill('4321.50');
      await budget.getByRole('button', { name: 'Save budget' }).click();
      await expect(page.getByText('The budget is saved')).toBeVisible();
      const saved = await settingsOf(admin);
      expect(saved).toMatchObject({ runTokenCap: wanted, enabled: before.enabled, monthlyTokenCap: before.monthlyTokenCap, retentionMonths: before.retentionMonths });
      expect(Number(saved.monthlyCostCapUsd)).toBe(4321.5);
      await page.reload();
      await expect(page.getByTestId('agent-budget').getByLabel('Tokens per run')).toHaveValue(String(wanted));
      const entry = await audited(() => auditOf('agent_settings', admin.place.organizationId), ({ changes }) =>
        (changes.changes as { run_token_cap?: { new: unknown } }).run_token_cap?.new === wanted);
      expect(entry).toMatchObject({ action: 'agent_settings.updated', userId });
      expect(entry.changes.changes).toMatchObject({ run_token_cap: { old: before.runTokenCap, new: wanted } });
    });
  });

  test('FR10 FR13 (AXI-3101) — the platform administrator stops all agents on the page with a reason, and releases them; another one has no such button', async ({ page, browser }) => {
    const platform = await signIn('platform');
    const why = `Test ${newWord()}`;
    const { organizationId } = world.person.place;
    const theirs = await browser.newPage();
    try {
      await openAs(theirs, 'admin', '/agents/settings');
      await expect(theirs.getByTestId('agent-status')).toBeVisible();
      await expect(theirs.getByTestId('agent-platform-switch')).toHaveCount(0);
      // The platform administrator belongs to no organisation: this one is chosen, as in the menu.
      await page.addInitScript((id) => localStorage.setItem('axiome-top-org', id), organizationId);
      await openAs(page, 'platform', '/agents/settings');
      const panel = page.getByTestId('agent-platform-switch');
      await expect(panel.getByRole('button', { name: 'Stop all agents' }), 'a reason is needed').toBeDisabled();
      await panel.getByLabel('Reason').fill(why);
      await panel.getByRole('button', { name: 'Stop all agents' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Stop all agents' }).click();
      await expect(panel).toContainText('Stopped');
      await expect(panel).toContainText(why);
      expect(await read(platform.get(`${API}/agent-platform/switch`))).toMatchObject({ stopped: true, reason: why });
      await theirs.reload();
      await expect(theirs.getByTestId('agents-platform-stopped')).toBeVisible();
      await panel.getByLabel('Reason').fill(`${why} is over`);
      await panel.getByRole('button', { name: 'Release the stop' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Release the stop' }).click();
      await expect(panel).toContainText('Allowed');
      expect(await read(platform.get(`${API}/agent-platform/switch`))).toMatchObject({ stopped: false });
    } finally {
      await platform.put(`${API}/agent-platform/switch`, { data: { stopped: false, reason: 'End of the test' } });
      await platform.dispose();
      await theirs.close();
    }
  });

  test('FR13 (AXI-3101) — agents are off in a new organisation until its administrator turns them on', async () => {
    const platform = await signIn('platform');
    const { id } = await read<{ id: string }>(platform.post(`${API}/organizations`, { data: { name: `E2E ${newWord()}`, type: 'biotech' } }));
    try {
      const settings = await read(platform.get(`${API}/agent-admin/settings`, { headers: { 'X-Organization-Id': id } }));
      expect(settings).toMatchObject({ enabled: false, monthlyTokenCap: null, monthlyCostCapUsd: null, retentionMonths: 12, updatedBy: null });
      const home = await read(platform.get(`${API}/agent-admin/settings`, { headers: { 'X-Organization-Id': world.person.place.organizationId } }));
      expect(home, 'control: in the other one they were turned on').toMatchObject({ enabled: true });
    } finally {
      await platform.delete(`${API}/organizations/${id}`);
      await platform.dispose();
    }
  });

  test('FR13 (AXI-3101) — without the right to administer agents the pages show nothing and the server answers nothing', async ({ page }) => {
    const run = await waiting();
    await openAs(page, 'member', '/agents/runs');
    for (const path of ['/agents/runs', '/agents/settings', `/agents/runs/${run}`]) {
      await page.goto(path);
      await expect(page.getByTestId('agent-admin-refused'), path).toBeVisible();
      for (const id of ['agent-run-row', 'agent-status', 'agent-run-facts']) await expect(page.getByTestId(id), path).toHaveCount(0);
    }
    const person = await member();
    const admin = await administrator();
    for (const path of ['settings', 'usage', 'runs', `runs/${run}`, `runs/${run}/events`]) {
      expect((await person.api.get(`${API}/agent-admin/${path}`)).status(), path).toBe(403);
      expect((await world.person.api.get(`${API}/agent-admin/${path}`)).status(), `${path}, with the right to use agents alone`).toBe(403);
      expect((await admin.api.get(`${API}/agent-admin/${path}`)).status(), `control: ${path}`).toBe(200);
    }
    expect((await person.api.patch(`${API}/agent-admin/settings`, { data: { enabled: true } })).status()).toBe(403);
    await Promise.all([person.api.dispose(), admin.api.dispose()]);
  });

  test('FR14 (AXI-3101) — a server that does not answer signs nobody out, and trying again opens the page', async ({ page }) => {
    await openAs(page, 'admin', '/agents/runs');
    await expect(page.getByRole('heading', { name: 'Agents', exact: true })).toBeVisible();
    const asked = '**/auth/me';
    await page.route(asked, (route) => route.abort());
    await page.reload();
    const notice = page.getByRole('alert').filter({ hasText: 'Axiome cannot be reached' });
    await expect(notice).toBeVisible();
    await page.unroute(asked);
    await notice.getByRole('button', { name: 'Try again' }).click();
    await expect(notice).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Agents', exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/agents\/runs$/);
    await page.route(asked, (route) => route.abort());
    await page.reload();
    await notice.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await page.unroute(asked);
    await page.goto('/agents/runs');
    await expect(page.locator('input[type="password"]'), 'the session is gone from the browser').toBeVisible();
  });

  test('FR14 (AXI-3101) — the list finds runs by state, person and project, and opens one with its log, calls, cost and state', async ({ page }) => {
    const { person, project } = world;
    const { id: done } = await ask(person, project.id, QUESTION);
    await reach(person, done);
    const stopped = await waiting();
    await read(person.api.post(`${API}/agent-runs/${stopped}/cancel`));
    const { id: me } = await whoIs(person);
    await adminAt(page, `/agents/runs?person=${me}`);
    const listed = page.getByTestId('agent-run-row');
    const rowOf = (id: string) => listed.filter({ has: page.locator(`a[href$="/agents/runs/${id}"]`) });
    await expect(rowOf(done)).toContainText('Finished');
    await expect(rowOf(stopped)).toContainText('Cancelled');
    await page.getByLabel('State').selectOption({ label: 'Cancelled' });
    await expect(rowOf(done)).toHaveCount(0);
    await expect(rowOf(stopped)).toBeVisible();
    await page.getByLabel('Project').selectOption({ label: project.name });
    await expect(rowOf(stopped)).toContainText(project.name);
    await page.getByLabel('State').selectOption({ label: 'Failed' });
    await expect(page.getByText('No run matches these filters')).toBeVisible();
    await page.getByLabel('State').selectOption({ label: 'All states' });
    await rowOf(done).getByRole('link').click();
    const events = await eventsOf(person, done);
    await expect(page.getByTestId('agent-run-state')).toContainText('Finished');
    await expect(page.getByTestId('agent-run-facts')).toContainText(project.name);
    await expect(page.getByTestId('agent-run-facts')).toContainText('$');
    await expect(page.getByTestId('agent-run-model-calls').locator('tbody tr')).toHaveCount(ofType(events, 'model_call').length);
    await expect(page.getByTestId('agent-run-log')).toContainText('The run was requested');
    await expect(page.getByTestId('agent-run-log')).toContainText('Used the tool');
    await expect(page.getByText(QUESTION), 'what was asked is not for administrators').toHaveCount(0);
  });

  test('FR16 (AXI-3101) — a run that is over offers no pause, resume or cancel, and an open one those that fit its state', async ({ page }) => {
    const run = await waiting();
    await adminAt(page, `/agents/runs/${run}`);
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await expect(button('Pause')).toBeVisible();
    await expect(button('Cancel run')).toBeVisible();
    await expect(button('Resume')).toHaveCount(0);
    await button('Pause').click();
    await expect(button('Resume')).toBeVisible();
    await expect(button('Pause')).toHaveCount(0);
    await button('Cancel run').click();
    await page.getByRole('button', { name: 'Keep the run' }).click();
    await expect(page.getByTestId('agent-run-state'), 'asked first').toContainText('Paused');
    await button('Cancel run').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel run' }).click();
    await expect(page.getByTestId('agent-run-state')).toContainText('Cancelled');
    for (const name of ['Pause', 'Resume', 'Cancel run']) await expect(button(name)).toHaveCount(0);
  });

  test('FR18 (AXI-3101) — the rights about agents have a category of their own in the editor of a role, and no other choice brings one of them', async ({ page }) => {
    await openAs(page, 'platform', '/system/roles/new');
    const names = ['Use agents', 'Administer agents', 'Publish skills', 'Run assessments'];
    const all = page.getByRole('checkbox');
    const operating = page.getByRole('checkbox', { name: 'Operating services' });
    const right = (name: string) => page.getByRole('checkbox', { name: new RegExp(`^${name}`) });
    await expect(operating).toBeVisible();
    for (const name of names) await expect(right(name)).not.toBeChecked();
    // Every other category at once: none of the four comes with it.
    const count = await all.count();
    for (let index = 0; index < count; index += 1) {
      const box = all.nth(index);
      const label = await box.evaluate((input) => input.closest('label')?.textContent ?? '');
      if (![...names, 'Operating services'].some((name) => label.trim().startsWith(name))) await box.check();
    }
    for (const name of names) await expect(right(name), name).not.toBeChecked();
    await operating.check();
    for (const name of names) await expect(right(name), name).toBeChecked();
  });

  test('FR17 (AXI-3101) — settings and run control are counted once each, by an administrator, with ids and nothing else', async ({ page }) => {
    test.skip(!WITH_EVENTS, NO_EVENTS);
    const run = await waiting();
    const org_id = world.person.place.organizationId;
    await serveWithEvents(page);
    const sent = trackedOn(page, '');
    const ours = () => sent.filter(({ event }) => /^(org_agent|agent_run_)/.test(event));
    await keepingSettings(async () => {
      await adminAt(page, `/agents/runs/${run}`);
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      await button('Pause').click();
      await button('Resume').click();
      await button('Cancel run').click();
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel run' }).click();
      await expect(page.getByTestId('agent-run-state')).toContainText('Cancelled');
      const onRun = { org_id, run_id: run, surface: 'admin_run_detail' };
      const ofRun = ['agent_run_opened', 'agent_run_paused', 'agent_run_resumed', 'agent_run_canceled'].map((event) => [event, 'admin', onRun]);
      const counted = () => ours().map(({ event, actor_role: role, props }) => [event, role, props]);
      // They are sent every five seconds, and leaving the page before that would not show here.
      await expect.poll(counted, { timeout: 30_000 }).toEqual(ofRun);
      await page.goto('/agents/settings');
      await page.getByTestId('agent-budget').getByLabel('Tokens per run').fill(String(randomInt(10_000, 99_999)));
      await page.getByRole('button', { name: 'Save budget' }).click();
      await expect(page.getByText('The budget is saved')).toBeVisible();
      await turnOff(page);
      await status(page).getByRole('button', { name: 'Turn agents on' }).click();
      await expect(status(page).getByRole('button', { name: 'Turn agents off' })).toBeVisible();
      const expected = [
        ...ofRun,
        ...['org_agent_budget_changed', 'org_agents_disabled', 'org_agents_enabled'].map((event) => [event, 'admin', { org_id }]),
      ];
      await expect.poll(counted, { timeout: 30_000 }).toEqual(expected);
    });
  });
});
