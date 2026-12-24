import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import { NO_RECORDS, rows, sql } from '../AXI-3008/harness/records';
import { refused, startOn } from '../AXI-3008/harness/proposals';
import { makeWorld, type World } from '../AXI-3010/harness/world';
import {
  adminAt, API, ask, container, endOpenRuns, eventsOf, MAY_STOP, ofType, QUESTION, reach, read, runOf, startAgents, withSettings, type Run,
} from './harness/runs';

interface Kept extends Run { userMessage: string; contentRemovedAt: string | null }

/** AXI-3096 (epic AXI-3006): how long the words of a run are kept. Scenarios and how to run them: `tests/AXI-3006/SCENARIOS.md`. */
test.describe('Agent runs: how long their words are kept', { tag: ['@SI-081'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!MAY_STOP, NO_RECORDS);
  test.describe.configure({ timeout: 300_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD && MAY_STOP) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  /** Nobody waits for a year: the run was asked for that many months ago. */
  const age = (id: string, months: number) => sql(`UPDATE agent_run SET created_at = clock_timestamp() - interval '${months} months' WHERE id = '${id}'`, 'agents-db');
  const wordsOf = (id: string) => rows(`SELECT kind FROM agent_run_content WHERE run_id = '${id}'`, 'agents-db').length;
  const kept = async (person: Person, id: string) => (await runOf(person, id)) as Kept;

  /** The service looks when it starts, and then every hour. */
  async function lookAgain(person: Person): Promise<void> {
    container('stop', 'agents');
    await startAgents(person);
  }
  const erased = (person: Person, id: string) =>
    expect.poll(async () => (await kept(person, id)).contentRemovedAt, { timeout: 60_000, message: 'the words are removed' }).not.toBeNull();

  test('FR15 (AXI-3096) — after the period of the organisation the words of a run are gone, and its log with its hashes stays', async ({ page }) => {
    const { person, project } = world;
    const finished = async () => {
      const { id } = await ask(person, project.id, QUESTION);
      expect((await reach(person, id)).state).toBe('completed');
      return id;
    };
    const [old, younger] = [await finished(), await finished()];
    const { id: unfinished } = await startOn(person, project.id, 'update-this-project', 'Change the description to "Never applied"');
    await reach(person, unfinished, ['awaiting_approval']);
    const events = await eventsOf(person, old);
    expect(wordsOf(old)).toBeGreaterThan(0);

    await withSettings({ retentionMonths: 12 }, async () => {
      age(old, 13);
      age(unfinished, 13);
      age(younger, 11);
      await lookAgain(person);
      await erased(person, old);
      await erased(person, unfinished);
      expect(await kept(person, old)).toMatchObject({ state: 'completed', userMessage: '' });
      expect(await kept(person, unfinished)).toMatchObject({ state: 'cancelled', stateReason: 'content_expired' });
      expect([wordsOf(old), wordsOf(unfinished)]).toEqual([0, 0]);
      for (const output of ['plan', 'answer']) await refused(await person.api.get(`${API}/agent-runs/${old}/${output}`), 410, 'content_removed');
      expect(await kept(person, younger), 'control: within the period').toMatchObject({ userMessage: QUESTION, contentRemovedAt: null });
      await read(person.api.get(`${API}/agent-runs/${younger}/answer`));
    });
    const after = await eventsOf(person, old);
    expect(after.slice(0, events.length), 'the log is as it was').toEqual(events);
    expect(after.slice(events.length).map(({ type }) => type)).toEqual(['content_removed']);
    await adminAt(page, `/agents/runs/${old}`);
    await expect(page.getByTestId('agent-run-facts')).toContainText('Content removed');
    await expect(page.getByTestId('agent-run-log')).toContainText('the storage period is over');
    await expect(page.getByTestId('agent-run-model-calls').locator('tbody tr')).toHaveCount(ofType(events, 'model_call').length);

    // The organisation chooses a shorter period: the younger run is now past it.
    await withSettings({ retentionMonths: 6 }, async () => {
      await lookAgain(person);
      await erased(person, younger);
      expect(wordsOf(younger)).toBe(0);
    });
  });
});
