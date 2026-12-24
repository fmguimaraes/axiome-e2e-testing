import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { API, eventsOf, MAY_STOP, reach, read, runBody, startAgents, type Run, type RunEvent } from '../AXI-3006/harness/runs';
import { withStandIn } from '../AXI-3006/harness/stand-in';
import { makeProject, makeWorld, removeProject, type World } from '../AXI-3010/harness/world';
import { SkillFolder } from '../AXI-3011/harness/own-service';
import { callsOf, namesOf } from './harness/tools';

/**
 * AXI-3040, AXI-3044 (epic AXI-3007): what a skill may reach that keeps to the page. Every skill in use declares a wider
 * set, so an agent service of our own, with one more skill, takes the place of that of the stack while the tests run.
 */
const NO_STAND_IN = 'puts its own agent service in the place of that of the stack: set AGENTS_LOCAL_DOCKER=1';
const WIDE = 'ask-about-this-project';
const CONFINED = 'e2e-keep-to-the-page';

test.describe('A skill that keeps to the page', { tag: ['@SI-083', '@SI-085'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!MAY_STOP, NO_STAND_IN);
  test.describe.configure({ timeout: 600_000 });
  let world: World;
  let files: SkillFolder;

  test.beforeAll(async () => {
    if (!PASSWORD || !MAY_STOP) return;
    files = new SkillFolder();
    // The same skill, but for the one field.
    const confined = { ...files.manifest(WIDE, '1.2.0'), id: CONFINED, version: '1.0.0', leaves_page: false, evaluation_set: `skill-${CONFINED}` };
    files.write(`system/${CONFINED}/1.0.0.json`, confined);
    expect(files.command('publish', CONFINED, '1.0.0', '--not-evaluated')).toMatchObject({ ok: true });
    world = await makeWorld();
  });
  test.afterAll(async () => {
    files?.remove();
    await world?.close();
  });

  const withTheSkill = (act: () => Promise<void>) => withStandIn('agents', { mounts: files.mounts }, async () => {
    await expect.poll(async () => (await world.person.api.get(`${API}/agent-runs?limit=1`)).status(), { timeout: 90_000 }).toBe(200);
    await act();
  }).finally(() => startAgents(world.person));

  /** What the run did, asked from the page of the study of the test. */
  async function did(skill: string, message?: string, tools: string[] = []): Promise<RunEvent[]> {
    const body = runBody(world.project.id, 'ask', skill, message);
    const data = { ...body, pageContext: { ...body.pageContext, tools } };
    const { id } = await read<Run>(world.person.api.post(`${API}/agent-runs`, { data }));
    expect((await reach(world.person, id)).state).toBe('completed');
    return eventsOf(world.person, id);
  }
  const asking = (...ids: string[]) => `Rehearse other studies: ${ids.map((id) => `"${id}"`).join(' ')}`;

  test('AXI-3040: a study the user may open but did not have on the page is refused, unless the skill may leave the page', async () => {
    const other = await makeProject(world.person, `Another study ${randomUUID().slice(0, 8)}`);
    try {
      await withTheSkill(async () => {
        const refused = callsOf(await did(CONFINED, asking(other.id)));
        expect(refused).toEqual([expect.objectContaining({ tool: 'projects.get', status: 'refused', reason_code: 'out_of_page', attempts: 0 })]);
        const own = callsOf(await did(CONFINED, asking(world.project.id)));
        expect(own, 'control: the study of the page').toEqual([expect.objectContaining({ tool: 'projects.get', status: 'ok' })]);
        const wide = callsOf(await did(WIDE, asking(other.id)));
        expect(wide, 'the same call of a skill that may leave the page').toEqual([expect.objectContaining({ tool: 'projects.get', status: 'ok' })]);
        const unknown = callsOf(await did(WIDE, asking(randomUUID())));
        expect(unknown, 'and only to what the user may open').toEqual([expect.objectContaining({ status: 'failed', reason_code: 'not_found' })]);
      });
    } finally {
      await removeProject(world.person, other.id);
    }
  });

  test('AXI-3044: a tool the page does not name is withheld, unless the skill declares a wider set', async () => {
    await withTheSkill(async () => {
      const named = await did(CONFINED, undefined, ['projects.get']);
      expect([...new Set(namesOf(named))]).toEqual(['projects.get']);
      const all = namesOf(await did(CONFINED));
      expect(all, 'control: a page that names none takes none away').toContain('studies.list');
      expect(namesOf(await did(WIDE, undefined, ['projects.get'])), 'the same page, a wider set').toEqual(expect.arrayContaining(['projects.get', 'studies.list']));
    });
  });

  test('AXI-3040: the checks of a call take less than 50 ms in 95 of 100 calls', async () => {
    await withTheSkill(async () => {
      const calls: Array<Record<string, unknown>> = [];
      for (let run = 0; run < 10; run += 1) {
        calls.push(...callsOf(await did(CONFINED, asking(...Array.from({ length: 10 }, () => randomUUID())))));
      }
      expect(calls).toHaveLength(100);
      // Refused by the last of the checks and never sent, so the time on record is that of all the checks and nothing else.
      for (const call of calls) expect(call).toMatchObject({ status: 'refused', reason_code: 'out_of_page', attempts: 0 });
      const times = calls.map((call) => Number(call.duration_ms)).sort((one, two) => one - two);
      test.info().annotations.push({ type: 'time of the checks', description: `median ${times[49]} ms, 95th percentile ${times[94]} ms` });
      expect(times[94], `95th percentile, median ${times[49]} ms`).toBeLessThan(50);
    });
  });
});
