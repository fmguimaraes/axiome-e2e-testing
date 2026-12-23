import { expect, test } from '@playwright/test';
import { ELSEWHERE, HOME, inside, NO_STACK, openAs, PASSWORD, Person, signIn } from '../AXI-3009/harness/agents-local';
import { administrator, API, approve, member, projectOf, proposalsOf, propose, runBody } from './harness/runs';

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

  const reads = () => ['', '/events?afterSeq=0', '/plan', '/answer', '/questions', '/proposals', '/confirmation', '/replay'].map((path) => `/agent-runs/${runId}${path}`);
  const acts = () => ['pause', 'resume', 'cancel', 'accept-plan', 'confirm-step'].map((act) => `/agent-runs/${runId}/${act}`);

  async function expectNothing(person: Person) {
    for (const path of [...reads(), `/workspaces/${scientist.place.workspaceId}/agent-proposals`, `/workspaces/${scientist.place.workspaceId}/agent-proposals/${proposalId}`, `/projects/${scientist.place.projectId}/memory/notes`]) {
      const answer = await person.api.get(`${API}${path}`);
      expect(REFUSED, `GET ${path}: ${answer.status()}`).toContain(answer.status());
      expect(await answer.text()).not.toContain('Isolation');
    }
    for (const path of acts()) {
      const answer = await person.api.post(`${API}${path}`, { data: {} });
      expect(REFUSED, `POST ${path}: ${answer.status()}`).toContain(answer.status());
    }
    expect(REFUSED, 'approval').toContain((await approve({ api: person.api, place: scientist.place } as Person, proposalId)).status());
  }

  test('AC1 NFR5 — a person of another organisation reads, steers and approves nothing', async () => {
    const outsider = await Person.at('outsider', ELSEWHERE);
    await expectNothing(outsider);
    await outsider.api.dispose();
  });

  test('NFR5 — naming the other organisation in the headers opens nothing', async () => {
    const { organizationId, workspaceId } = scientist.place;
    const borrowed = await signIn('outsider', inside(organizationId, workspaceId));
    await expectNothing({ api: borrowed, place: scientist.place } as Person);
    await borrowed.dispose();
  });

  test('AC1 — a member without the right to use agents has no assistant and starts no run', async ({ page }) => {
    const person = await member();
    expect((await person.api.post(`${API}/agent-runs`, { data: runBody(scientist.place.projectId) })).status()).toBe(403);
    await person.api.dispose();
    await openAs(page, 'member', '/projects');
    await expect(page.getByRole('table').getByText(HOME.project)).toBeVisible();
    await expect(page.getByTestId('assistant-toggle')).toHaveCount(0);
  });

  test('NFR5 — an administrator sees the runs of his own organisation only, without what was asked', async () => {
    const admin = await administrator();
    const own = await admin.api.get(`${API}/agent-admin/runs/${runId}`);
    expect(own.status()).toBe(200);
    expect(await own.text()).not.toContain('Isolation');
    const outsider = await Person.at('outsider', ELSEWHERE);
    expect(REFUSED).toContain((await outsider.api.get(`${API}/agent-admin/runs/${runId}`)).status());
    await Promise.all([admin.api.dispose(), outsider.api.dispose()]);
  });

  test('NFR5 — after all of that, the project is unchanged', async () => {
    expect((await projectOf(scientist)).description).not.toContain('Isolation');
  });
});
