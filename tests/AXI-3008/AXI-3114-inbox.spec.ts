import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, read } from '../AXI-3006/harness/runs';
import { change, listed, outcomes, proposalOf, proposalsRoot, proposeProtocol, proposeText, reject, studyOf, whoIs, withStudy, type Study } from './harness/proposals';

const items = (page: Page) => page.getByTestId('inbox-item');

async function openInbox(page: Page, project: string): Promise<void> {
  await openAs(page, 'scientist', '/assistant/proposals');
  await expect(page.getByTestId('assistant-proposals-page')).toBeVisible();
  await page.getByTestId('inbox-project').selectOption(project);
}

const answered = (page: Page) => page.waitForResponse((answer) => answer.url().includes('/agent-proposals?') && answer.ok());

async function choose(page: Page, filter: string, value: string, count: number): Promise<void> {
  const read = answered(page);
  await page.getByTestId(`inbox-${filter}`).selectOption(value);
  await read;
  await expect(items(page)).toHaveCount(count);
}

/** Three waiting changes of three studies: they never touch one another. */
async function withThree(person: Person, act: (studies: Study[]) => Promise<void>): Promise<void> {
  await withStudy(person, (one) => withStudy(person, (two) => withStudy(person, (three) => act([one, two, three]))));
}

test.describe('AXI-3008 the approval inbox', { tag: ['@SI-089', '@SI-092', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 170_000 });

  test('AXI-3114: the inbox is narrowed by study, state, kind of change and request', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const waiting = (await proposeText(scientist, study.id, 'Waits in the inbox.')).proposal;
      const rejected = (await proposeText(scientist, study.id, 'Rejected before.')).proposal;
      expect((await reject(scientist, rejected.id, 'Not now.')).ok()).toBe(true);
      await openInbox(page, study.id);
      await expect(items(page)).toHaveCount(1);
      await expect(items(page)).toContainText('Waits in the inbox.');
      await choose(page, 'status', 'rejected', 1);
      await expect(items(page)).toContainText('Rejected before.');
      await page.getByTestId('inbox-status').selectOption({ label: 'All states' });
      await expect(items(page)).toHaveCount(2);
      await choose(page, 'kind', 'studies.save_protocol', 0);
      await choose(page, 'kind', 'projects.update', 2);
      await page.goto(`/assistant/proposals?runId=${waiting.runId}`);
      await expect(page.getByTestId('inbox-one-request')).toBeVisible();
      await expect(items(page)).toHaveCount(1);
      await expect(items(page)).toContainText('Waits in the inbox.');
      const ids = async (query: string) => (await listed(scientist, `projectId=${study.id}&${query}`)).map(({ id }) => id);
      expect(await ids('status=proposed')).toEqual([waiting.id]);
      expect(await ids(`runId=${rejected.runId}`)).toEqual([rejected.id]);
      expect(await ids('toolId=studies.save_protocol')).toEqual([]);
      expect((await ids('toolId=projects.update')).sort()).toEqual([waiting.id, rejected.id].sort());
    });
  });

  test('AXI-3114: the inbox leaves out the proposals of a deleted study', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (kept) => {
      await withStudy(scientist, async (gone) => {
        await proposeText(scientist, kept.id, `Stays: ${kept.name}`);
        await proposeText(scientist, gone.id, `Goes: ${gone.name}`);
        await openAs(page, 'scientist', '/assistant/proposals');
        const [stays, goes] = [`Stays: ${kept.name}`, `Goes: ${gone.name}`].map((words) => items(page).filter({ hasText: words }));
        await expect(stays).toHaveCount(1);
        await expect(goes, 'control: listed while its study is there').toHaveCount(1);
        expect((await scientist.api.delete(`${API}/projects/${gone.id}`)).ok()).toBe(true);
        await page.reload();
        await expect(stays).toHaveCount(1);
        await expect(goes).toHaveCount(0);
      });
    });
  });

  test('AXI-3114: a proposal opens on its whole change in the inbox and is decided there', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'Approved in the inbox.');
      await openInbox(page, study.id);
      await page.getByTestId('inbox-open').click();
      await expect(items(page).getByTestId('proposal-after')).toHaveText('Approved in the inbox.');
      await items(page).getByTestId('proposal-approve').click();
      await expect.poll(async () => (await proposalOf(scientist, proposal.id)).status).toBe('applied');
      expect((await studyOf(scientist, study.id)).description).toBe('Approved in the inbox.');
    });
  });

  test('AXI-3114: several of one kind are all listed before they are approved, and each has its own decision', async ({ page }) => {
    const scientist = await Person.scientist();
    const { id: approver } = await whoIs(scientist);
    await withThree(scientist, async (studies) => {
      const proposals = [];
      for (const { id, name } of studies) proposals.push((await proposeText(scientist, id, `Together: ${name}`)).proposal);
      await openAs(page, 'scientist', '/assistant/proposals');
      for (const { name } of studies) await items(page).filter({ hasText: `Together: ${name}` }).getByTestId('inbox-tick').check();
      await page.getByTestId('inbox-review').click();
      await expect(page.getByTestId('batch-item')).toHaveCount(3);
      for (const { name } of studies) await expect(page.getByTestId('batch-item').getByTestId('proposal-after').filter({ hasText: `Together: ${name}` })).toHaveCount(1);
      expect(outcomes(await proposalOf(scientist, proposals[0].id))).toEqual([]);
      await change(scientist, studies[2].id, { description: 'Changed by hand meanwhile.' });
      await page.getByRole('button', { name: 'Approve all 3' }).click();
      await expect(page.getByTestId('batch-results')).toContainText('2 of 3 changes are made');
      const ended = await Promise.all(proposals.map(({ id }) => proposalOf(scientist, id)));
      expect(ended.map(outcomes)).toEqual([['approved', 'applied'], ['approved', 'applied'], ['stale']]);
      expect(ended.slice(0, 2).map(({ decisions }) => decisions[0].decidedBy)).toEqual([approver, approver]);
      expect((await studyOf(scientist, studies[0].id)).description).toBe(`Together: ${studies[0].name}`);
      expect((await studyOf(scientist, studies[2].id)).description).toBe('Changed by hand meanwhile.');
    });
  });

  test('AXI-3114: changes of two kinds cannot be approved together, neither on the page nor by the API', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const text = (await proposeText(scientist, study.id, 'One kind.')).proposal;
      const { runId, proposal: protocol } = await proposeProtocol(scientist, study.id);
      await openInbox(page, study.id);
      await expect(items(page)).toHaveCount(2);
      await page.getByTestId('inbox-tick').first().check();
      await expect(page.getByTestId('inbox-review')).toBeEnabled();
      await page.getByTestId('inbox-tick').last().check();
      await expect(page.getByTestId('inbox-block')).toContainText('different kinds of change');
      await expect(page.getByTestId('inbox-review')).toBeDisabled();
      const together = (proposalIds: string[]) => scientist.api.post(`${proposalsRoot(scientist)}/batch-approvals`, { data: { proposalIds } });
      const answer = await together([text.id, protocol.id]);
      expect([answer.status(), await answer.text()]).toEqual([409, expect.stringContaining('AGENT_PROPOSAL_MIXED_BATCH')]);
      for (const { id } of [text, protocol]) expect((await proposalOf(scientist, id)).status).toBe('proposed');
      await read(together([text.id]));
      expect((await proposalOf(scientist, text.id)).status).toBe('applied');
      await scientist.api.post(`${API}/agent-runs/${runId}/cancel`);
    });
  });

  test('AXI-3114: the inbox shows a member without the agents nothing', async ({ page, browser }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      await proposeText(scientist, study.id, 'Not for a member.');
      await openInbox(page, study.id);
      await expect(items(page)).toHaveCount(1);
      const other = await (await browser.newContext({ locale: 'en-GB' })).newPage();
      await openAs(other, 'member', '/assistant/proposals');
      await expect(other.getByTestId('assistant-proposals-denied')).toBeVisible();
      await expect(items(other)).toHaveCount(0);
      await other.context().close();
    });
  });
});
