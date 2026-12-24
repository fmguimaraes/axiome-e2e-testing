import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { HOME, NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { administrator, API, eventsOf, proposalsOf, reach, read, start } from '../AXI-3006/harness/runs';
import { callsOf, namesOf, refusalsOf, reject, RENAME, seen, servedTools, takingAway } from './harness/tools';

/** AXI-3040 (epic AXI-3007). Scenarios and how to run them: `tests/AXI-3007/SCENARIOS.md`. */
test.describe('Checking and recording tool calls', { tag: ['@SI-083'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 120_000 });
  let scientist: Person;

  test.beforeAll(async () => {
    if (PASSWORD) scientist = await Person.scientist();
  });
  test.afterAll(() => scientist?.api.dispose());

  test('AXI-3040: each call leaves one record with its tool, version, input digest, result and duration, and no content', async ({ page }) => {
    const admin = await administrator();
    const versions = new Map((await servedTools(admin)).tools.map(({ id, version }) => [id, version]));
    await admin.api.dispose();
    const { id } = await start(scientist);
    expect((await reach(scientist, id)).state).toBe('completed');
    const events = await eventsOf(scientist, id);
    const calls = callsOf(events);
    const steps = events.filter(({ type, detail }) => type === 'step_started' && detail.kind === 'tool').map(({ detail }) => detail.step_id);
    expect(steps.length).toBeGreaterThan(3);
    expect(calls.map(({ step_id }) => step_id), 'one record for each call').toEqual(steps);
    for (const call of calls) {
      expect(call).toMatchObject({ tool_version: versions.get(String(call.tool)), status: 'ok', reason_code: null });
      expect(call.input_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(call.duration_ms).toEqual(expect.any(Number));
    }
    // The digest is the one of what was asked, so an auditor can check it.
    const asked = JSON.stringify({ id: scientist.place.projectId });
    expect(calls.find(({ tool }) => tool === 'projects.get')?.input_hash).toBe(createHash('sha256').update(asked).digest('hex'));
    expect(JSON.stringify(events), 'names stay out of the log').not.toContain(HOME.project);
    await openAs(page, 'admin', `/agents/runs/${id}`);
    for (const tool of new Set(calls.map((call) => String(call.tool)))) await expect(page.getByText(tool).first()).toBeVisible();
  });

  test('AXI-3040 AXI-3044: a tool taken away while a run works is refused before anything is sent to the platform', async () => {
    const control = await start(scientist);
    await reach(scientist, control.id);
    expect(namesOf(await eventsOf(scientist, control.id)), 'control: allowed, it is called').toContain('datasets.get');
    await takingAway('datasets.get', async (take) => {
      const { id } = await start(scientist);
      // The model is about to ask for the datasets that the first half of its reads listed.
      await seen(scientist, id, (events) => namesOf(events).includes('analyses.list'));
      await take();
      const run = await reach(scientist, id);
      expect([run.state, run.stateReason]).toEqual(['completed', 'answered']);
      const events = await eventsOf(scientist, id);
      expect(namesOf(events), 'the tools that stayed').toContain('reports.list_published');
      expect(namesOf(events), 'no call reached the platform').not.toContain('datasets.get');
      const refusals = refusalsOf(events);
      expect(refusals.length).toBeGreaterThan(0);
      for (const refusal of refusals) expect(refusal.code).toBe('tool_not_offered');
    });
  });

  test('AXI-3040: inputs that do not fit the schema of the tool are refused with their reason, and nothing is proposed', async () => {
    const wrong = await start(scientist, 'do_it', RENAME, 'Rename the project to "  "');
    expect((await reach(scientist, wrong.id, ['awaiting_approval'])).state, 'no plan is shown').toBe('completed');
    const events = await eventsOf(scientist, wrong.id);
    expect(refusalsOf(events)).toEqual([expect.objectContaining({ tool: 'submit_plan', code: 'plan_refused' })]);
    expect(namesOf(events)).not.toContain('projects.update');
    expect(await proposalsOf(scientist, wrong.id)).toEqual([]);
    const right = await start(scientist, 'do_it', RENAME, 'Rename the project to "A name that fits"');
    expect((await reach(scientist, right.id, ['awaiting_approval'])).state, 'control: a name that fits').toBe('awaiting_approval');
    await read(scientist.api.post(`${API}/agent-runs/${right.id}/cancel`));
  });

  for (const mode of ['ask', 'show_me']) {
    test(`AXI-3040: in the mode “${mode}” no tool that changes something is called, whatever is allowed`, async () => {
      const { id } = await start(scientist, mode, RENAME, 'Rename the project to "Never applied"');
      expect((await reach(scientist, id, ['awaiting_approval'])).state).toBe('completed');
      expect(namesOf(await eventsOf(scientist, id))).not.toContain('projects.update');
      expect(await proposalsOf(scientist, id)).toEqual([]);
    });
  }

  test('AXI-3040: control for the modes: in “do it” the same request calls the tool, once', async () => {
    const { id } = await start(scientist, 'do_it', RENAME, 'Rename the project to "Never applied"');
    await reach(scientist, id, ['awaiting_approval']);
    await read(scientist.api.post(`${API}/agent-runs/${id}/accept-plan`));
    await reach(scientist, id);
    expect(callsOf(await eventsOf(scientist, id)).filter(({ tool }) => tool === 'projects.update')).toEqual([expect.objectContaining({ status: 'proposed' })]);
    const [proposal] = await proposalsOf(scientist, id);
    await reject(scientist, proposal.id);
  });
});
