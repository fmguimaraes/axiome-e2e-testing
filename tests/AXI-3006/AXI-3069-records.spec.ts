import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { NO_RECORDS, rows } from '../AXI-3008/harness/records';
import { refused } from '../AXI-3008/harness/proposals';
import { makeWorld, type World } from '../AXI-3010/harness/world';
import { agentsRefusalOf } from './harness/evidence';
import { adminAt, ask, changesOf, endOpenRuns, eventsOf, MAY_STOP, ofType, propose, QUESTION, reach, runOf, steer } from './harness/runs';

/** AXI-3069 (epic AXI-3006): what a run may become, and what is written down of it. Scenarios and how to run them: `tests/AXI-3006/SCENARIOS.md`. */
test.describe('Agent runs: states and log', { tag: ['@SI-081'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  test('FR5 (AXI-3069) — a question goes from planning to its end, and a change waits for its plan first', async () => {
    const { id } = await ask(world.person, world.project.id, QUESTION);
    expect((await reach(world.person, id)).state).toBe('completed');
    expect((await changesOf(world.person, id)).map(({ to }) => to)).toEqual(['planning', 'completed']);
    const run = await propose(world.person, 'Change the description to "States of a run"');
    expect((await changesOf(world.person, run.id)).map(({ to }) => to)).toEqual(['planning', 'awaiting_approval', 'acting', 'completed']);
  });

  test('FR5 (AXI-3069) — a run that is over goes nowhere: each try is refused, and the refusal is in its log on the page', async ({ page }) => {
    const { person, project } = world;
    const { id } = await ask(person, project.id, QUESTION);
    await reach(person, id);
    for (const act of ['resume', 'pause', 'cancel'] as const) await refused(await steer(person, id, act), 409, 'transition_not_allowed');
    expect((await runOf(person, id)).state).toBe('completed');
    const tried = ofType(await eventsOf(person, id), 'transition_refused').map(({ detail }) => [detail.from, detail.to]);
    expect(tried).toContainEqual(['completed', 'paused']);
    expect(tried).toContainEqual(['completed', 'cancelled']);
    await adminAt(page, `/agents/runs/${id}`);
    await expect(page.getByTestId('agent-run-log')).toContainText('Could not change to “Cancelled”');
    await expect(page.getByTestId('agent-run-state')).toContainText('Finished');
  });

  test('FR6 (AXI-3069) — each change, tool call and model call has its number, hash, actor and time', async () => {
    const { person, project } = world;
    const { id } = await ask(person, project.id, QUESTION);
    const { lastSeq } = await reach(person, id);
    const events = await eventsOf(person, id);
    expect(events.map(({ seq }) => seq)).toEqual(Array.from({ length: lastSeq }, (_, index) => index + 1));
    for (const type of ['run_created', 'state_changed', 'tool_call', 'model_call']) expect(ofType(events, type).length, type).toBeGreaterThan(0);
    for (const { type, payloadHash, actor } of events) {
      expect(payloadHash, type).toMatch(/[0-9a-f]{64}$/);
      expect(['user', 'agent', 'system'], type).toContain(actor.kind);
      expect(actor.id, type).not.toBe('');
    }
    const times = events.map(({ createdAt }) => Date.parse(createdAt));
    expect(times).toEqual([...times].sort((one, two) => one - two));
  });

  test('FR6 (AXI-3069) — the database itself refuses to change or delete an event, also for its owner', async () => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const { person, project } = world;
    const { id } = await ask(person, project.id, QUESTION);
    await reach(person, id);
    const stored = () => rows(`SELECT seq, type, payload_hash, detail FROM agent_run_event WHERE run_id = '${id}' ORDER BY seq`, 'agents-db');
    const before = stored();
    expect(before.length).toBeGreaterThan(0);
    expect(agentsRefusalOf(`UPDATE agent_run SET updated_at = updated_at WHERE id = '${id}'`), 'control: the run itself may change').toBe('not refused');
    const statements = [`UPDATE agent_run_event SET type = 'other' WHERE run_id = '${id}'`, `DELETE FROM agent_run_event WHERE run_id = '${id}'`, 'TRUNCATE agent_run_event'];
    for (const statement of statements) expect(agentsRefusalOf(statement), statement).toContain('agent_run_event is append-only');
    expect(stored()).toEqual(before);
  });
});
