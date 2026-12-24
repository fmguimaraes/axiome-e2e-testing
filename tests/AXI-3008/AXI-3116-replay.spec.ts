import { expect, test, type Page } from '@playwright/test';
import { ELSEWHERE, NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, eventsOf } from '../AXI-3006/harness/runs';
import { administrator, approve, proposeText, refused, reject, whoIs, withStudy } from './harness/proposals';

const steps = (page: Page) => page.getByTestId('replay-step');
const position = (page: Page) => page.getByTestId('replay-position');

async function openReplay(page: Page, who: string, runId: string): Promise<void> {
  await openAs(page, who, `/assistant/runs/${runId}/replay`);
  await expect(page.getByTestId('assistant-run-replay-page')).toBeVisible();
}

/** Until the log of the run holds what was decided and what came of it. */
const decided = (person: Person, runId: string, count: number) =>
  expect.poll(async () => (await eventsOf(person, runId)).filter(({ type }) => type === 'proposal_decided').length, { timeout: 30_000 }).toBe(count);

/** What the page calls each kind of entry that is an action, a proposal or a decision. */
const WORDS: Record<string, RegExp> = {
  model_call: /The AI model was called/, tool_call: /(Done: Read|Proposed: Change) a project/, write_intended: /Sent the change/,
  write_applied: /The proposal was stored/, proposal_decided: /The proposal was approved|The approved change was made/,
};

test.describe('AXI-3008 the replay of a run', { tag: ['@SI-035', '@SI-092', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 120_000 });

  test('AXI-3116: every entry of the run is there in order, and a person steps through its actions and decisions', async ({ page }) => {
    const [scientist, admin] = [await Person.scientist(), await administrator()];
    const { name: approver } = await whoIs(admin);
    await withStudy(scientist, async (study) => {
      const { run, proposal } = await proposeText(scientist, study.id, 'Seen again in the replay.');
      expect((await approve(admin, proposal.id)).ok()).toBe(true);
      await decided(scientist, run.id, 2);
      const events = await eventsOf(scientist, run.id);
      await openReplay(page, 'scientist', run.id);
      await expect(steps(page)).toHaveCount(events.length);
      await expect(page.getByTestId('replay-checks')).toContainText('No problem found');
      const words = await steps(page).allInnerTexts();
      for (const kind of Object.keys(WORDS)) expect(events.map(({ type }) => type)).toContain(kind);
      events.forEach(({ type }, index) => { if (WORDS[type]) expect(words[index], `entry ${index + 1}`).toMatch(WORDS[type]); });
      const order = ['Began: Change a project', 'The proposal was stored', 'The proposal was approved', 'The approved change was made'];
      const found = order.map((text) => words.findIndex((each) => each.includes(text)));
      expect(found.every((at, index) => at > (found[index - 1] ?? -1)), JSON.stringify(found)).toBe(true);
      await expect(position(page)).toHaveText(`Step 1 of ${events.length}`);
      await expect(page.getByTestId('replay-asked')).toContainText('Seen again in the replay.');
      for (let at = 2; at <= events.length; at += 1) {
        await page.getByTestId('replay-next').click();
        await expect(position(page)).toHaveText(`Step ${at} of ${events.length}`);
      }
      await expect(page.getByTestId('replay-next')).toBeDisabled();
      await page.getByTestId('replay-previous').click();
      await expect(position(page)).toHaveText(`Step ${events.length - 1} of ${events.length}`);
      await steps(page).nth(found[2]).click();
      await expect(page.getByTestId('replay-frame')).toContainText('The proposal was approved');
      await expect(page.getByTestId('replay-frame')).toContainText(approver);
      await expect(page.getByTestId('replay-frame')).toContainText('Matches its fingerprint');
      await page.getByTestId('replay-frame').getByRole('link', { name: 'Open the proposal' }).click();
      await expect(page.getByTestId('proposal-after')).toHaveText('Seen again in the replay.');
    });
  });

  test('AXI-3116: a rejection is replayed with its reason', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { run, proposal } = await proposeText(scientist, study.id, 'Rejected in the replay.');
      expect((await reject(scientist, proposal.id, 'We keep our own words.')).ok()).toBe(true);
      await decided(scientist, run.id, 1);
      await openReplay(page, 'scientist', run.id);
      await steps(page).filter({ hasText: 'rejected' }).click();
      await expect(page.getByTestId('replay-frame')).toContainText('We keep our own words.');
      await expect(steps(page).filter({ hasText: 'The approved change was made' })).toHaveCount(0);
    });
  });

  test('AXI-3116: an administrator replays the run of another person, and a member and another organisation do not', async ({ page, browser }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { run } = await proposeText(scientist, study.id, 'For the auditor.');
      await openReplay(page, 'admin', run.id);
      await expect(steps(page)).toHaveCount((await eventsOf(scientist, run.id)).length);
      await expect(page.getByTestId('replay-limits')).toBeVisible();
      const other = await (await browser.newContext({ locale: 'en-GB' })).newPage();
      await openAs(other, 'member', `/assistant/runs/${run.id}/replay`);
      await expect(other.getByTestId('replay-denied')).toBeVisible();
      await expect(steps(other)).toHaveCount(0);
      await other.context().close();
      const outsider = await Person.at('outsider', ELSEWHERE);
      await refused(await outsider.api.get(`${API}/agent-runs/${run.id}/replay`), 404);
      expect((await scientist.api.get(`${API}/agent-runs/${run.id}/replay`)).ok()).toBe(true);
    });
  });
});
