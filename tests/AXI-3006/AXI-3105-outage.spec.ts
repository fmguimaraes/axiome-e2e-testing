import { expect, test } from '@playwright/test';
import { NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, container, listOf, MAY_STOP, NO_DOCKER, projectOf, reach, read, runBody, start, startAgents } from './harness/runs';

interface Named { id: string; name: string; status?: string }

/** AXI-3105 (AC7, NFR4): the agent service is stopped, and everybody else goes on working. */
test.describe('The platform without the agent service', { tag: ['@SI-081', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!MAY_STOP, NO_DOCKER);
  test.describe.configure({ mode: 'serial', timeout: 180_000 });
  let scientist: Person;

  test.beforeAll(async () => {
    if (!PASSWORD || !MAY_STOP) return;
    scientist = await Person.scientist();
    container('stop', 'agents');
  });
  test.afterAll(async () => {
    if (!PASSWORD || !MAY_STOP) return;
    await startAgents(scientist);
    await scientist.api.dispose();
  });

  test('NFR4 — a run is refused at once with a reason, not after a wait', async () => {
    const from = Date.now();
    const answer = await scientist.api.post(`${API}/agent-runs`, { data: runBody(scientist.place.projectId) });
    expect([502, 503, 504]).toContain(answer.status());
    expect(Date.now() - from).toBeLessThan(10_000);
  });

  test('AC7 NFR4 — every page of the project opens without a server error', async ({ page }) => {
    const broken: string[] = [];
    page.on('response', (answer) => {
      if (answer.status() >= 500 && !/\/agent/.test(answer.url())) broken.push(`${answer.status()} ${answer.url()}`);
    });
    await openAs(page, 'scientist', '/projects');
    await page.getByRole('table').getByText('Arm comparison study').first().click();
    for (const path of ['', '/overview', '/study', '/sap', '/view-analyses', '/discovery-workbench', '/decisions', '/reports', '/knowledge', '/settings']) {
      await page.goto(`/projects/${scientist.place.projectId}${path}`);
      await page.waitForLoadState('networkidle');
      await expect(page.getByText(/Something went wrong|Page not found/)).toHaveCount(0);
    }
    expect(broken).toEqual([]);
  });

  test('AC7 NFR4 — a person changes a project and an analysis, and verifies a report', async () => {
    const { projectId } = scientist.place;
    const { description } = await projectOf(scientist);
    await read(scientist.api.patch(`${API}/projects/${projectId}`, { data: { description: 'Changed during the outage' } }));
    expect((await projectOf(scientist)).description).toBe('Changed during the outage');
    await read(scientist.api.patch(`${API}/projects/${projectId}`, { data: { description } }));
    const root = `${API}/projects/${projectId}/report-spaces`;
    const [space] = listOf(await read<Named[]>(scientist.api.get(root)));
    const [document] = listOf(await read<Named[]>(scientist.api.get(`${root}/${space.id}/documents`)));
    const [delivery] = listOf(await read<Named[]>(scientist.api.get(`${root}/${space.id}/deliveries`)));
    const run = await read<Named>(scientist.api.post(`${root}/${space.id}/verification-runs`, { data: { documentId: document.id, deliveryId: delivery.id } }));
    await expect.poll(async () => (await read<Named>(scientist.api.get(`${root}/${space.id}/verification-runs/${run.id}`))).status, { timeout: 120_000 }).toBe('completed');
  });

  test('NFR4 — once the service is back, the assistant answers again', async () => {
    await startAgents(scientist);
    const { id } = await start(scientist);
    expect((await reach(scientist, id)).state).toBe('completed');
  });
});
