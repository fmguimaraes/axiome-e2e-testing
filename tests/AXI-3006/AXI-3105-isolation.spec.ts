import { expect, test } from '@playwright/test';
import { ELSEWHERE, HOME, inside, NO_STACK, openAs, PASSWORD, Person, signIn } from '../AXI-3009/harness/agents-local';
import { makePerson, platformAt } from '../AXI-3010/harness/world';
import { administrator, API, approve, listOf, member, projectOf, proposalsOf, propose, reach, read, runBody, start } from './harness/runs';

/** AXI-3105 (NFR5, AC1): what one organisation did with agents does not exist for another one. */
test.describe('Isolation of agent runs', { tag: ['@SI-081', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 120_000 });
  let scientist: Person;
  let runId: string;
  let proposalId: string;
  const REFUSED = [400, 403, 404];

  test.beforeAll(async () => {
    if (!PASSWORD) return;
    scientist = await Person.scientist();
    runId = (await propose(scientist, `Change the description to "Isolation ${Date.now()}"`)).id;
    proposalId = (await proposalsOf(scientist, runId))[0].id;
  });
  test.afterAll(async () => {
    await scientist?.api.post(`${API}/workspaces/${scientist.place.workspaceId}/agent-proposals/${proposalId}/decisions`, { data: { action: 'reject', reason: 'End of the test' } });
    await scientist?.api.dispose();
  });

  const ofRun = (path: string) => `/agent-runs/${runId}${path}`;
  /** Every address a run is read by, with what its owner gets. This run has no step to confirm: its owner gets that reason. */
  const reads = (): Array<{ path: string; owner: number; says: string }> => [
    { path: ofRun(''), owner: 200, says: 'update-this-project' },
    { path: ofRun('/events?afterSeq=0'), owner: 200, says: 'run_created' },
    { path: ofRun('/plan'), owner: 200, says: 'steps' },
    { path: ofRun('/answer'), owner: 200, says: 'text' },
    { path: ofRun('/questions'), owner: 200, says: 'questions' },
    { path: ofRun('/proposals'), owner: 200, says: 'proposals' },
    { path: ofRun('/confirmation'), owner: 404, says: 'confirmation_not_ready' },
    { path: ofRun('/replay'), owner: 200, says: 'moments' },
    { path: `/workspaces/${scientist.place.workspaceId}/agent-proposals`, owner: 200, says: proposalId },
    { path: `/workspaces/${scientist.place.workspaceId}/agent-proposals/${proposalId}`, owner: 200, says: proposalId },
    { path: `/projects/${scientist.place.projectId}/memory/notes`, owner: 200, says: 'text' },
  ];
  const acts = () => ['pause', 'resume', 'cancel', 'accept-plan', 'confirm-step'].map((act) => `/agent-runs/${runId}/${act}`);

  async function expectNothing(person: Person) {
    for (const { path, says } of reads()) {
      const answer = await person.api.get(`${API}${path}`);
      expect(REFUSED, `GET ${path}: ${answer.status()}`).toContain(answer.status());
      const body = await answer.text();
      expect(body, `GET ${path}`).not.toContain('Isolation');
      // The right reason would already say that the run exists.
      expect(body, `GET ${path}`).not.toContain(`"${says}"`);
    }
    for (const path of acts()) {
      const answer = await person.api.post(`${API}${path}`, { data: {} });
      expect(REFUSED, `POST ${path}: ${answer.status()}`).toContain(answer.status());
    }
    expect(REFUSED, 'approval').toContain((await approve({ api: person.api, place: scientist.place } as Person, proposalId)).status());
  }

  test('NFR5 (AXI-3105) — control: the owner reads each of these addresses, so a refusal below is about the person', async () => {
    for (const { path, owner, says } of reads()) {
      const answer = await scientist.api.get(`${API}${path}`);
      expect(answer.status(), `GET ${path}`).toBe(owner);
      expect(await answer.text(), `GET ${path}`).toContain(says);
    }
  });

  test('AC1 NFR5 (AXI-3105) — a person of another organisation reads, steers and approves nothing', async () => {
    const outsider = await Person.at('outsider', ELSEWHERE);
    await expectNothing(outsider);
    await outsider.api.dispose();
  });

  test('NFR5 (AXI-3105) — naming the other organisation in the headers opens nothing', async () => {
    const { organizationId, workspaceId } = scientist.place;
    const borrowed = await signIn('outsider', inside(organizationId, workspaceId));
    await expectNothing({ api: borrowed, place: scientist.place } as Person);
    await borrowed.dispose();
  });

  test('AC1 (AXI-3105) — a member without the right to use agents has no assistant and starts no run', async ({ page }) => {
    const person = await member();
    expect((await person.api.post(`${API}/agent-runs`, { data: runBody(scientist.place.projectId) })).status()).toBe(403);
    await person.api.dispose();
    await openAs(page, 'member', '/projects');
    await page.getByPlaceholder('Search projects').fill(HOME.project);
    await expect(page.getByRole('table').getByText(HOME.project)).toBeVisible();
    await expect(page.getByTestId('assistant-toggle')).toHaveCount(0);
  });

  test('NFR5 (AXI-3105) — an administrator sees the runs of his own organisation only, without what was asked', async () => {
    const admin = await administrator();
    const own = await admin.api.get(`${API}/agent-admin/runs/${runId}`);
    expect(own.status()).toBe(200);
    expect(await own.text()).not.toContain('Isolation');
    const outsider = await Person.at('outsider', ELSEWHERE);
    const { id: theirRun } = await start(outsider);
    await reach(outsider, theirRun);
    const platform = await platformAt(outsider.place);
    const { who, id } = await makePerson(platform, outsider.place, 'Agent Administrator');
    try {
      const other = await Person.at(who, ELSEWHERE);
      const seenBy = ({ api }: Person, run: string) => api.get(`${API}/agent-admin/runs/${run}`);
      const listedFor = async ({ api }: Person) => listOf(await read<{ data: Array<{ id: string }> }>(api.get(`${API}/agent-admin/runs?limit=100`))).map((run) => run.id);
      expect((await seenBy(other, theirRun)).status(), 'control: an administrator, of the other organisation').toBe(200);
      expect(await listedFor(other)).toContain(theirRun);
      expect((await seenBy(other, runId)).status(), 'a run of this organisation, for the other administrator').toBe(404);
      expect(await listedFor(other)).not.toContain(runId);
      expect((await seenBy(admin, theirRun)).status(), 'a run of the other organisation, for this administrator').toBe(404);
      expect(await listedFor(admin)).not.toContain(theirRun);
      await other.api.dispose();
    } finally {
      await platform.delete(`${API}/users/${id}`);
      await Promise.all([admin, outsider].map((each) => each.api.dispose()));
      await platform.dispose();
    }
  });

  test('NFR5 (AXI-3105) — after all of that, the project is unchanged', async () => {
    expect((await projectOf(scientist)).description).not.toContain('Isolation');
  });
});
