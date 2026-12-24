import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, newWord, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { NO_EVENTS, serveWithEvents, trackedOn, WITH_EVENTS, type Tracked } from '../AXI-3019/harness/drawer';
import { mark } from './harness/marks';
import { approve, proposalOf, proposeText, withStudy, type Proposal } from './harness/proposals';

/** AXI-3108, AXI-3112, AXI-3114, AXI-3116 (FR15): what the front end reports, as the platform took it. */
const facts = ({ id, runId, toolId, toolVersion }: Proposal, surface: string) =>
  ({ surface, proposal_id: id, run_id: runId, tool_id: toolId, tool_version: toolVersion });

const named = (taken: Tracked[], event: string) => taken.filter((each) => each.event === event);

/** They leave the page together, every few seconds, in the order in which they happened. */
const arrived = (taken: Tracked[], event: string, count = 1) =>
  expect.poll(() => named(taken, event).length, { timeout: 30_000, message: event }).toBe(count);

async function openWithEvents(page: Page, path: string): Promise<Tracked[]> {
  await serveWithEvents(page);
  const taken = trackedOn(page, 'agent_');
  await openAs(page, 'scientist', path);
  return taken;
}

test.describe('AXI-3008 the events of approvals', { tag: ['@SI-092', '@SI-089'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!WITH_EVENTS, NO_EVENTS);
  test.describe.configure({ timeout: 170_000 });

  test('AXI-3108: reading the card of a mark is reported once, with the entity and the run', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const text = `Secret ${newWord()}`;
      const { run, proposal } = await proposeText(scientist, study.id, text);
      expect((await approve(scientist, proposal.id)).ok()).toBe(true);
      const taken = await openWithEvents(page, `/projects/${study.id}`);
      const badge = mark(page).first();
      for (let time = 0; time < 2; time += 1) {
        await badge.hover();
        await expect(page.getByTestId('agent-origin-details')).toBeVisible();
        await page.mouse.move(0, 0);
        await expect(page.getByTestId('agent-origin-details')).toHaveCount(0);
      }
      await arrived(taken, 'agent_origin_mark_opened');
      const [{ props }] = named(taken, 'agent_origin_mark_opened');
      expect(props).toMatchObject({ entity_kind: 'project', entity_id: study.id, state: 'assistant', run_id: run.id });
      expect(JSON.stringify(taken)).not.toContain(text);
    });
  });

  test('AXI-3112: opening, rejecting and approving a proposal are reported without its text or the reason', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const [text, reason] = [`Secret ${newWord()}`, `Because ${newWord()}`];
      const { proposal } = await proposeText(scientist, study.id, text);
      const taken = await openWithEvents(page, `/assistant/proposals/${proposal.id}`);
      await page.getByTestId('proposal-reject').click();
      await page.getByTestId('proposal-reject-form').getByRole('textbox').fill(reason);
      await page.getByTestId('proposal-reject-confirm').click();
      await arrived(taken, 'agent_proposal_rejected');
      expect((await proposalOf(scientist, proposal.id)).decisions[0].reason).toBe(reason);
      for (const event of ['agent_proposal_opened', 'agent_proposal_rejected']) {
        expect(named(taken, event).map(({ props }) => props)).toEqual([expect.objectContaining(facts(proposal, 'inbox'))]);
      }
      expect(named(taken, 'agent_proposal_approved')).toEqual([]);

      const next = (await proposeText(scientist, study.id, text)).proposal;
      await page.goto(`/assistant/proposals/${next.id}`);
      await page.getByTestId('proposal-approve').click();
      await arrived(taken, 'agent_proposal_approved');
      expect(named(taken, 'agent_proposal_approved')[0].props).toMatchObject({ ...facts(next, 'inbox'), edited: false });
      const sent = JSON.stringify(taken);
      for (const secret of [text, reason]) expect(sent).not.toContain(secret);
    });
  });

  test('AXI-3114: the inbox reports its opening and a batch as one event, with how many were asked and approved', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, (one) => withStudy(scientist, async (two) => {
      const word = newWord();
      const made: Proposal[] = [];
      for (const { id, name } of [one, two]) made.push((await proposeText(scientist, id, `${word} ${name}`)).proposal);
      const taken = await openWithEvents(page, '/assistant/proposals');
      for (const { name } of [one, two]) await page.getByTestId('inbox-item').filter({ hasText: `${word} ${name}` }).getByTestId('inbox-tick').check();
      await page.getByTestId('inbox-review').click();
      await page.getByRole('button', { name: 'Approve all 2' }).click();
      await expect(page.getByTestId('batch-results')).toBeVisible();
      await arrived(taken, 'agent_proposals_batch_approved');
      const [{ toolId, toolVersion }] = made;
      const batch = { surface: 'inbox', tool_id: toolId, tool_version: toolVersion, item_count: 2, asked_count: 2 };
      expect(named(taken, 'agent_proposals_batch_approved')[0].props).toMatchObject(batch);
      expect(named(taken, 'agent_approval_inbox_opened').map(({ props }) => props)).toEqual([expect.objectContaining({ project_id: null, run_id: null })]);
      expect(named(taken, 'agent_proposal_approved'), 'not one event each').toEqual([]);
      expect(JSON.stringify(taken)).not.toContain(word);
    }));
  });

  test('AXI-3116: opening the replay of an own run is reported once, not as an administrator', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { run } = await proposeText(scientist, study.id, 'Replayed.');
      const taken = await openWithEvents(page, `/assistant/runs/${run.id}/replay`);
      await expect(page.getByTestId('assistant-run-replay-page')).toBeVisible();
      await page.getByTestId('replay-next').click();
      await arrived(taken, 'agent_run_replay_opened');
      const [{ props, actor_role: role }] = named(taken, 'agent_run_replay_opened');
      expect(props).toMatchObject({ run_id: run.id, project_id: study.id });
      expect(role).toBe('analyst');
    });
  });
});
