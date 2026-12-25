import { expect, test } from '@playwright/test';
import { API, MAY_STOP, reach, read, start } from '../AXI-3006/harness/runs';
import { recordDecision } from '../AXI-3019/harness/people';
import { makePerson, makeWorld, platformAt } from '../AXI-3010/harness/world';
import { inside, newWord, NO_STACK, PASSWORD, Person, searchOnPage, signIn } from './harness/agents-local';
import { addPaper, indexed, memoryOf, openMemory, textFile } from './harness/memory';
import { organizationServiceRefusing, withOrganizationService } from './harness/organization-service';
import { rowsOf, storeOf, stores } from './harness/stores';

/**
 * AXI-3097, AXI-3106, AXI-3111 (epic AXI-3009): the same platform, whose memory service has other settings. The
 * service of the stack is stopped meanwhile, so nobody else may be using it. It is started again whatever happens.
 */
const NO_SERVICE = 'puts its own organization-service in the place of that of the stack: set AGENTS_LOCAL_DOCKER=1';

test.describe('The memory with other settings of its service', { tag: ['@SI-084', '@SI-002'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!MAY_STOP, NO_SERVICE);
  test.describe.configure({ timeout: 600_000 });

  test('AXI-3106 AXI-3111: without a memory store the assistant answers from the decisions, cites none of them, and the platform logs it', async () => {
    await withOrganizationService({ PROJECT_MEMORY_ADMIN_DATABASE_URL: '' }, async (logs) => {
      const { person, leave } = await newOrganization();
      try {
        const word = newWord();
        const measured = { metric: 'Difference', value: 'large', sourceSnapshotId: 'of-an-invented-snapshot' };
        const decisionId = await recordDecision(person, person.place.projectId, `The higher dose is dropped ${word}`, { evidenceValues: [measured] });
        expect((await person.hits(word)).map(({ layer, type, id }) => ({ layer, type, id }))).toEqual([{ layer: 'ledger', type: 'decision', id: decisionId }]);

        const { id } = await start(person, 'ask', 'none', `What does the memory say about "${word}"?`);
        expect((await reach(person, id)).state).toBe('completed');
        const answer = await (await person.api.get(`${API}/agent-runs/${id}/answer`)).text();
        expect(answer).toContain('The higher dose is dropped');
        const listed = await read<object>(person.api.get(`${memoryOf(person.place.projectId, 'citations')}?runId=${id}`));
        expect(listed).toMatchObject({ citations: [], notCited: [] });
        expect(logs()).toContain(`No memory store: what run ${id} read is not recorded`);
        expect(stores().some(({ organizationId }) => organizationId === person.place.organizationId)).toBe(false);
      } finally {
        await leave();
      }
    });
  });

  test('NFR3 (AXI-3097), AC12 (AXI-3295) — with a region outside the EU for the meaning of papers, the service refuses to start and names the setting', async () => {
    for (const region of ['us-east-1', 'eu-west-2']) {
      const { status, said } = await organizationServiceRefusing({ PROJECT_MEMORY_EMBEDDINGS: 'bedrock', PROJECT_MEMORY_EMBEDDINGS_REGION: region });
      expect(status, `${region}: it ended by itself, with an error`).toBeGreaterThan(0);
      expect(said).toContain(`PROJECT_MEMORY_EMBEDDINGS_REGION must be in the EU, not ${region}`);
    }
  });

  test('AXI-3097: where no meaning is computed, the page says so, and papers are found by their words', async ({ page }) => {
    const world = await makeWorld();
    try {
      await withOrganizationService({ PROJECT_MEMORY_EMBEDDINGS: 'off' }, async () => {
        const word = newWord();
        const { person, project } = world;
        const id = await addPaper(person, textFile(`${word}.txt`, `Arm A was dosed at noon, code ${word}.`));
        expect((await indexed(person, id)).status).toBe('indexed');
        const { index } = await read<{ index: object }>(person.api.get(memoryOf(project.id, 'papers')));
        expect(index).toMatchObject({ mode: 'keyword', problems: ['embeddings_off'], passages: 1, embedded: 0 });
        expect(rowsOf(storeOf(person.place.organizationId), project.id)).toMatchObject({ memory_passages: 1, memory_passage_vectors: 0 });
        await openMemory(page, world, world.who, 'papers');
        await expect(page.getByText('Papers are found by words only for now.')).toBeVisible();
        await searchOnPage(page, word);
        await expect(page.getByTestId('memory-hit')).toContainText(['dosed at noon']);
      });
    } finally {
      await world.close();
    }
  });
});

/** An organisation nobody has written a note or a paper in, with a workspace, a study and a person who may use agents. */
async function newOrganization(): Promise<{ person: Person; leave: () => Promise<void> }> {
  const name = `Test company ${newWord().slice(0, 12)}`;
  const platform = await signIn('platform');
  const { id: organizationId } = await read<{ id: string }>(platform.post(`${API}/organizations`, { data: { name, type: 'cro' } }));
  const { id: workspaceId } = await read<{ id: string }>(platform.post(`${API}/workspaces`, { data: { name, type: 'internal', ownerOrganizationId: organizationId } }));
  const there = await platformAt({ organizationId, workspaceId, projectId: '' });
  await read(there.patch(`${API}/agent-admin/settings`, { data: { enabled: true } }));
  const { who, id: userId } = await makePerson(there, { organizationId, workspaceId, projectId: '' });
  const api = await signIn(who, inside(organizationId, workspaceId));
  const data = { name, workspaceId, description: 'Written before the test', visibility: 'public' };
  await read(api.post(`${API}/projects`, { data }));
  const leave = async () => {
    await there.delete(`${API}/users/${userId}`);
    await there.delete(`${API}/workspaces/${workspaceId}`);
    await there.delete(`${API}/organizations/${organizationId}`);
    for (const each of [api, there, platform]) await each.dispose();
  };
  return { person: await Person.at(who, { organization: name, workspace: name, project: name }), leave };
}
