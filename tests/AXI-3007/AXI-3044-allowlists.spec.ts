import { expect, test } from '@playwright/test';
import { ELSEWHERE, NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { administrator, API, eventsOf, proposalsOf, reach, read, runBody, start } from '../AXI-3006/harness/runs';
import { AGENT_ROLE, allow, namesOf, RENAME, roleId, servedTools, takingAway } from './harness/tools';

/** AXI-3044 (epic AXI-3007). Scenarios and how to run them: `tests/AXI-3007/SCENARIOS.md`. */
test.describe('Which tools a role may use', { tag: ['@SI-083', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 150_000 });
  let scientist: Person;

  test.beforeAll(async () => {
    if (PASSWORD) scientist = await Person.scientist();
  });
  test.afterAll(() => scientist?.api.dispose());

  async function toolsUsed(person: Person): Promise<unknown[]> {
    const { id } = await start(person);
    expect((await reach(person, id)).state).toBe('completed');
    return namesOf(await eventsOf(person, id));
  }

  test('AXI-3044: a tool taken from a role is gone from the runs of its people, and comes back when given back', async () => {
    expect(await toolsUsed(scientist), 'control: before').toContain('studies.list');
    await takingAway('studies.list', async (take) => {
      await take();
      const used = await toolsUsed(scientist);
      expect(used).not.toContain('studies.list');
      expect(used, 'the other tools stay').toContain('analyses.list');
    });
    expect(await toolsUsed(scientist), 'given back').toContain('studies.list');
  });

  test('AXI-3044: another organisation keeps the tool that this one took away from the same role', async () => {
    const outsider = await Person.at('outsider', ELSEWHERE);
    const admin = await administrator();
    const theirs = await roleId(admin, 'Agent User');
    try {
      await read(allow(admin, 'studies.list', theirs, { allowed: false }));
      const { removedFrom } = (await servedTools(admin)).tools.find(({ id }) => id === 'studies.list')!;
      expect(removedFrom.map((each) => each.roleId), 'taken away here').toEqual([theirs]);
      expect(await toolsUsed(outsider), 'and not there').toContain('studies.list');
    } finally {
      await read(allow(admin, 'studies.list', theirs, { allowed: true }));
      await Promise.all([admin.api.dispose(), outsider.api.dispose()]);
    }
  });

  test('AXI-3044: a tool the page and the skill both name is not offered when the role may not use it', async () => {
    const ask = async () => {
      const body = runBody(scientist.place.projectId);
      const data = { ...body, pageContext: { ...body.pageContext, tools: ['projects.get', 'studies.list'] } };
      const { id } = await read<{ id: string }>(scientist.api.post(`${API}/agent-runs`, { data }));
      expect((await reach(scientist, id)).state).toBe('completed');
      return namesOf(await eventsOf(scientist, id));
    };
    expect(await ask(), 'control').toContain('studies.list');
    await takingAway('studies.list', async (take) => {
      await take();
      const used = await ask();
      expect(used).toContain('projects.get');
      expect(used).not.toContain('studies.list');
    });
  });

  test('AXI-3044: a skill that cannot do without the tool is refused before a run exists', async () => {
    const ask = () => scientist.api.post(`${API}/agent-runs`, { data: runBody(scientist.place.projectId, 'do_it', RENAME, 'Change the description to "Never applied"') });
    await takingAway('projects.update', async (take) => {
      await take();
      const refused = await ask();
      expect(refused.status()).toBe(409);
      expect(((await refused.json()) as { details: { code: string } }).details.code).toBe('skill_unavailable');
    });
    const { id } = await read<{ id: string }>(ask());
    expect((await reach(scientist, id, ['awaiting_approval'])).state, 'control: given back, a plan with the tool').toBe('awaiting_approval');
    await read(scientist.api.post(`${API}/agent-runs/${id}/cancel`));
  });

  test('AXI-3044: an accepted plan does not outlive the right to its tool', async () => {
    const { id } = await start(scientist, 'do_it', RENAME, 'Change the description to "Never applied"');
    await reach(scientist, id, ['awaiting_approval']);
    await takingAway('projects.update', async (take) => {
      await take();
      await scientist.api.post(`${API}/agent-runs/${id}/accept-plan`);
      const ended = await reach(scientist, id);
      expect([ended.state, ended.stateReason]).toEqual(['failed', 'permission_refused: skill_tools_missing']);
      expect(namesOf(await eventsOf(scientist, id))).not.toContain('projects.update');
      expect(await proposalsOf(scientist, id)).toEqual([]);
    });
  });

  test('AXI-3044: nobody sets the tier of a tool, and only an administrator changes who may use it', async () => {
    const admin = await administrator();
    const role = await roleId(admin, AGENT_ROLE);
    const before = await servedTools(admin);
    expect((await allow(admin, 'projects.update', role, { allowed: true, tier: 'read' })).status()).toBe(400);
    expect((await allow(admin, 'projects.update', role, { tier: 'read' })).status()).toBe(400);
    expect((await allow(scientist, 'projects.update', role, { allowed: false })).status()).toBe(403);
    expect((await scientist.api.get(`${API}/agent-tools`)).status()).toBe(403);
    expect((await allow(admin, 'projects.update', role, { allowed: true })).status(), 'control').toBe(200);
    expect(await servedTools(admin)).toEqual(before);
    await admin.api.dispose();
  });
});
