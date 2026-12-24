import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, eventsOf, member, reach, runBody, start } from '../AXI-3006/harness/runs';
import { addressOf, knownIds, NOTHING_TO_READ } from './harness/reads';
import { MAY_READ_CONTAINERS, NO_CONTAINERS, servedCatalogue } from './harness/registry';
import { callsOf, goOn, namesOf, seen, withProject } from './harness/tools';

/** AXI-3049 (epic AXI-3007). Scenarios and how to run them: `tests/AXI-3007/SCENARIOS.md`. */
test.describe('The read tools of agents', { tag: ['@SI-083', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  // The seeded report may have to be checked first, which can take two minutes.
  test.describe.configure({ timeout: 300_000 });
  let scientist: Person;

  test.beforeAll(async () => {
    if (PASSWORD) scientist = await Person.scientist();
  });
  test.afterAll(() => scientist?.api.dispose());

  /** Entity family → a tool of it that a run has to have been answered by. */
  const RUNS = [
    { skill: 'none', message: 'What does this project hold?', reads: { projects: 'projects.get', studies: 'studies.list', datasets: 'datasets.get', analyses: 'analyses.list', reports: 'reports.list_published' } },
    { skill: 'match-question', message: 'Does the score differ between the two arms?', reads: { templates: 'templates.match_dataset' } },
    { skill: 'map-data', mode: 'do_it', message: 'Map my data', reads: { 'semantic profile': 'semantic_profiles.list_project_variables' } },
    { skill: 'prepare-review', message: 'What is left to review?', reads: { results: 'results.list_sign_off' } },
  ];
  for (const { skill, mode, message, reads } of RUNS) {
    test(`AXI-3049: a run reads ${Object.keys(reads).join(', ')} through their tools, and changes nothing`, async () => {
      const { id } = await start(scientist, mode ?? 'ask', skill, message);
      const run = await goOn(scientist, id, ['Compare groups', 'Scores by arm']);
      expect(run.state, run.stateReason ?? '').toBe('completed');
      const events = await eventsOf(scientist, id);
      for (const tool of Object.values(reads)) {
        expect(callsOf(events).filter((call) => call.tool === tool && call.status === 'ok').length, tool).toBeGreaterThan(0);
      }
      expect(callsOf(events).filter(({ status }) => status === 'proposed')).toEqual([]);
    });
  }

  test('AXI-3049: each read tool gives a person of another organisation nothing of this one', async () => {
    test.skip(!MAY_READ_CONTAINERS, NO_CONTAINERS);
    const outsider = await Person.outsider();
    const known = await knownIds(scientist);
    // Dictionaries and ready-made workflows belong to the platform and hold nothing of an organisation.
    const ours = [known.projectId, known.analysisId, known.datasetId, known.sapId, known.spaceId, known.publishedId];
    const reads = servedCatalogue().tools.filter(({ id, tier }) => tier === 'read' && !NOTHING_TO_READ.includes(id));
    let refused = 0;
    for (const tool of reads) {
      const address = addressOf(tool, known);
      const answer = await outsider.api.get(address);
      const names = ours.some((id) => address.includes(id));
      if (names) expect([403, 404], `${tool.id}: ${answer.status()}`).toContain(answer.status());
      if (names) refused += 1;
      else for (const id of ours) expect(await answer.text(), tool.id).not.toContain(id);
      expect((await scientist.api.get(address)).status(), `control: ${tool.id}`).toBe(200);
    }
    expect(refused).toBeGreaterThan(15);
    await outsider.api.dispose();
  });

  test('AXI-3049: what its user can no longer open, the agent cannot either', async () => {
    await withProject(scientist, async (projectId) => {
      const ask = async () => ((await (await scientist.api.post(`${API}/agent-runs`, { data: runBody(projectId) })).json()) as { id: string }).id;
      const before = await ask();
      await reach(scientist, before);
      expect(callsOf(await eventsOf(scientist, before)).find(({ tool }) => tool === 'projects.get')?.status, 'control').toBe('ok');
      const during = await ask();
      await seen(scientist, during, (events) => events.some(({ type }) => type === 'step_started'));
      expect((await scientist.api.delete(`${API}/projects/${projectId}`)).ok()).toBe(true);
      expect((await scientist.api.get(`${API}/projects/${projectId}`)).status()).toBe(404);
      await reach(scientist, during);
      const events = await eventsOf(scientist, during);
      expect(callsOf(events).find(({ tool }) => tool === 'projects.get')).toMatchObject({ status: 'failed', reason_code: 'not_found' });
      expect(namesOf(events), 'nothing that needs the project was read').not.toContain('datasets.get');
    });
  });

  test('AXI-3049: a member without agents reads the project himself, and starts no run on it', async () => {
    const person = await member();
    const { projectId } = scientist.place;
    expect((await person.api.get(`${API}/projects/${projectId}`)).status()).toBe(200);
    expect((await person.api.post(`${API}/agent-runs`, { data: runBody(projectId) })).status()).toBe(403);
    await person.api.dispose();
  });
});
