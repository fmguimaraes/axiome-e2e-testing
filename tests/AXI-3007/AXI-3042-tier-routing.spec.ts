import { expect, test } from '@playwright/test';
import { HOME, NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, approve, endOpenRuns, eventsOf, listOf, proposalsOf, reach, read, start } from '../AXI-3006/harness/runs';
import { callsOf, goOn, proposalOf, reject, RENAME, withProject } from './harness/tools';

interface Project { name: string; description: string | null; version: number }

/** AXI-3042 (epic AXI-3007). Scenarios and how to run them: `tests/AXI-3007/SCENARIOS.md`. */
test.describe('Tools that change something make a proposal', { tag: ['@SI-083', '@SI-002'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 150_000 });
  let scientist: Person;

  test.beforeAll(async () => {
    if (PASSWORD) scientist = await Person.scientist();
  });
  test.afterAll(() => scientist?.api.dispose());

  const projectAt = (id: string) => read<Project>(scientist.api.get(`${API}/projects/${id}`));

  /** One finished “Do it” run on this project, and the one proposal it left. */
  async function proposed(projectId: string, description: string) {
    const there = { api: scientist.api, place: { ...scientist.place, projectId } } as Person;
    const { id } = await start(there, 'do_it', RENAME, `Change the description to "${description}"`);
    expect((await reach(there, id, ['awaiting_approval'])).state).toBe('awaiting_approval');
    expect(await proposalsOf(there, id), 'a plan is no proposal').toEqual([]);
    await read(there.api.post(`${API}/agent-runs/${id}/accept-plan`));
    expect((await reach(there, id)).stateReason).toBe('proposals_waiting');
    const proposals = await proposalsOf(there, id);
    expect(proposals).toHaveLength(1);
    return { runId: id, proposal: await proposalOf(there, proposals[0].id) };
  }

  test('AXI-3042: a write tool stores a proposal with the state before and after, and the project stays as it is until a person approves', async () => {
    await withProject(scientist, async (projectId) => {
      await read(scientist.api.patch(`${API}/projects/${projectId}`, { data: { description: 'As it was' } }));
      const before = await projectAt(projectId);
      const { runId, proposal } = await proposed(projectId, 'As the agent proposed');
      expect(proposal).toMatchObject({ status: 'proposed', toolId: 'projects.update' });
      expect(proposal.dryRun).toMatchObject({ available: true, before: { description: 'As it was' }, after: { description: 'As the agent proposed' } });
      expect(callsOf(await eventsOf(scientist, runId)).at(-1)).toMatchObject({ tool: 'projects.update', status: 'proposed', proposal_id: proposal.id });
      expect(await projectAt(projectId), 'nothing was saved').toEqual(before);
      await read(approve(scientist, proposal.id));
      await expect.poll(async () => (await projectAt(projectId)).description, { timeout: 30_000 }).toBe('As the agent proposed');
      expect((await projectAt(projectId)).version - before.version, 'one change').toBe(1);
    });
  });

  test('AXI-3042: a proposal that is rejected changes nothing', async () => {
    await withProject(scientist, async (projectId) => {
      const before = await projectAt(projectId);
      const { proposal } = await proposed(projectId, 'Never applied');
      await reject(scientist, proposal.id);
      expect((await proposalOf(scientist, proposal.id)).status).toBe('rejected');
      expect((await approve(scientist, proposal.id)).ok(), 'it cannot be approved afterwards').toBe(false);
      expect(await projectAt(projectId)).toEqual(before);
    });
  });

  test('AXI-3042: a tool that only proposes also waits for a person, and says what approving would do', async () => {
    const { id } = await start(scientist, 'do_it', 'assemble-report', 'Assemble the report');
    await goOn(scientist, id);
    await read(scientist.api.post(`${API}/agent-runs/${id}/accept-plan`));
    expect((await reach(scientist, id)).stateReason).toBe('proposals_waiting');
    const [{ id: proposalId }] = await proposalsOf(scientist, id);
    const proposal = await proposalOf(scientist, proposalId);
    expect(proposal).toMatchObject({ status: 'proposed', toolId: 'reports.generate' });
    expect(proposal.dryRun.note).toBeTruthy();
    const call = callsOf(await eventsOf(scientist, id)).find(({ tool }) => tool === 'reports.generate');
    expect(call).toMatchObject({ status: 'proposed', proposal_id: proposalId });
    await reject(scientist, proposalId);
  });

  test('AXI-3042: in the browser, the person sees before and after, and the project page is unchanged until then', async ({ page }) => {
    const text = `Seen in the browser ${Date.now()}`;
    const { projectId } = scientist.place;
    const before = await projectAt(projectId);
    await endOpenRuns(scientist);
    await openAs(page, 'scientist', `/projects/${projectId}`);
    await page.getByTestId('assistant-toggle').click();
    await expect(page.getByTestId('assistant-context')).toContainText(HOME.project);
    await page.getByTestId('assistant-mode').selectOption('do_it');
    await page.getByTestId('assistant-skill').click();
    await page.getByTestId('assistant-skill-choice').filter({ hasText: 'Update this project' }).first().click();
    await page.getByTestId('assistant-message').fill(`Change the description to "${text}"`);
    await page.getByTestId('assistant-send').click();
    await page.getByTestId('assistant-plan-start').click();
    const card = page.getByTestId('proposal-card').first();
    await expect(card).toBeVisible({ timeout: 60_000 });
    if (!(await card.getByTestId('proposal-approve').isVisible())) await card.getByTestId('proposal-toggle').click();
    await expect(card.getByTestId('proposal-before')).toContainText(before.description!);
    await expect(card.getByTestId('proposal-after')).toContainText(text);
    expect(await projectAt(projectId)).toEqual(before);
    await card.getByTestId('proposal-reject').click();
    await card.getByTestId('proposal-reject-form').getByRole('textbox').fill('End of the test');
    await card.getByTestId('proposal-reject-confirm').click();
    await expect(card.getByTestId('proposal-approve')).toHaveCount(0);
    expect(await projectAt(projectId)).toEqual(before);
    const waiting = listOf(await read<Array<{ status: string }>>(scientist.api.get(`${API}/workspaces/${scientist.place.workspaceId}/agent-proposals?status=proposed`)));
    expect(JSON.stringify(waiting)).not.toContain(text);
  });
});
