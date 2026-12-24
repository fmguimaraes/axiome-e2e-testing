import { expect, test, type Page } from '@playwright/test';
import { HOME, NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, MAY_STOP, read } from '../AXI-3006/harness/runs';
import { BEFORE, outcomes, proposalOf, proposeText, proposeWith, projectNamed, reject, studyOf, whoIs, withStudy, type Proposal } from './harness/proposals';
import { holdStudy, NO_RECORDS } from './harness/records';

const state = (page: Page) => page.getByTestId('proposal-state').first();

async function openProposal(page: Page, id: string): Promise<void> {
  await openAs(page, 'scientist', `/assistant/proposals/${id}`);
  await expect(page.getByTestId('proposal-changes')).toBeVisible();
}

async function writeInstead(page: Page, text: string): Promise<void> {
  await page.getByTestId('proposal-edit').click();
  await page.getByTestId('proposal-edit-form').getByRole('textbox', { name: 'Description' }).fill(text);
  await page.getByTestId('proposal-edit-done').click();
}

/** The time from the answer of the server to the first picture that holds the difference. */
async function timeToShow(page: Page, id: string): Promise<number> {
  return page.evaluate((proposal) => {
    const [answer] = performance.getEntriesByType('resource').filter(({ name }) => name.endsWith(`/agent-proposals/${proposal}`)) as PerformanceResourceTiming[];
    return (window as unknown as { shownAt: number }).shownAt - answer.responseEnd;
  }, id);
}

const watchForDifference = () => {
  const target = window as unknown as { shownAt?: number };
  new MutationObserver(() => {
    if (target.shownAt || !document.querySelector('[data-testid="proposal-after"] ins')) return;
    target.shownAt = Infinity;
    requestAnimationFrame(() => setTimeout(() => { target.shownAt = performance.now(); }));
  }).observe(document, { childList: true, subtree: true });
};

/** Two versions of 1 MB, with one line in a hundred rewritten. */
function twoLargeTexts(): { before: string; after: string } {
  const line = (index: number) => `Line ${index} of a long protocol, with enough words on it to be read as a sentence.`;
  const lines = Array.from({ length: 12_800 }, (_, index) => line(index));
  const after = lines.map((text, index) => (index % 100 === 50 ? `${text} Rewritten.` : text));
  return { before: lines.join('\n'), after: after.join('\n') };
}

test.describe('AXI-3008 the review of a proposal', { tag: ['@SI-089', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 150_000 });

  test('AXI-3112 AXI-3089: a person sees the value before and after, writes another, and approves that one', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'Words of the assistant.');
      await openProposal(page, proposal.id);
      await expect(state(page)).toHaveAttribute('data-state', 'waiting');
      await expect(page.getByTestId('proposal-before')).toHaveText(BEFORE);
      await expect(page.getByTestId('proposal-after')).toHaveText('Words of the assistant.');
      await writeInstead(page, 'Words of a person.');
      await expect(page.getByTestId('proposal-after')).toHaveText('Words of a person.');
      await expect(page.getByTestId('proposal-edited-mark')).toContainText('Words of the assistant.');
      expect((await studyOf(scientist, study.id)).description).toBe(BEFORE);
      await page.getByRole('button', { name: 'Approve my version' }).click();
      await expect(state(page)).toHaveAttribute('data-state', 'applied');
      await expect(page.getByTestId('proposal-edited-mark')).toContainText('Words of the assistant.');
      expect((await studyOf(scientist, study.id)).description).toBe('Words of a person.');
      expect((await proposalOf(scientist, proposal.id)).versions).toHaveLength(2);
    });
  });

  test('AXI-3112: an edit the operation does not take is refused beside its field, and corrected there', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'Short enough.');
      await openProposal(page, proposal.id);
      await writeInstead(page, 'x'.repeat(5001));
      await page.getByTestId('proposal-approve').click();
      const field = page.getByTestId('proposal-edit-form').getByRole('textbox', { name: 'Description' });
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(field).toHaveAccessibleDescription('This is too long.');
      expect((await proposalOf(scientist, proposal.id)).status).toBe('proposed');
      await field.fill('Corrected.');
      await page.getByTestId('proposal-edit-done').click();
      await page.getByTestId('proposal-approve').click();
      await expect(state(page)).toHaveAttribute('data-state', 'applied');
      expect((await studyOf(scientist, study.id)).description).toBe('Corrected.');
    });
  });

  test('AXI-3112 AXI-3089: a rejection takes a reason, which stays on the page with the name of who gave it', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'Will be rejected.');
      await openProposal(page, proposal.id);
      await page.getByTestId('proposal-reject').click();
      await expect(page.getByTestId('proposal-reject-confirm')).toBeDisabled();
      await page.getByTestId('proposal-reject-form').getByRole('textbox').fill('We say this in the protocol.');
      await page.getByTestId('proposal-reject-confirm').click();
      await expect(state(page)).toHaveAttribute('data-state', 'rejected');
      await expect(page.getByTestId('proposal-review')).toContainText('We say this in the protocol.');
      await expect(page.getByTestId('proposal-review')).toContainText('Rejected by');
      await expect(page.getByTestId('proposal-approve')).toHaveCount(0);
      expect((await studyOf(scientist, study.id)).description).toBe(BEFORE);
    });
  });

  test('AXI-3112 AXI-3100: a person settles on the page a change whose outcome nobody knows', async ({ page }) => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'Answer lost.');
      await openProposal(page, proposal.id);
      const holder = holdStudy(study.id, 9);
      await holder.held;
      await page.getByTestId('proposal-approve').click();
      await expect(state(page)).toHaveAttribute('data-state', 'unknown', { timeout: 30_000 });
      await holder.over;
      const form = page.getByTestId('proposal-settle-form');
      await form.getByLabel('The change was made').check();
      await expect(page.getByTestId('proposal-settle')).toBeDisabled();
      await form.getByLabel('How do you know?').fill('I read it on the page of the study.');
      await page.getByTestId('proposal-settle').click();
      await expect(state(page)).toHaveAttribute('data-state', 'applied');
      expect(outcomes(await proposalOf(scientist, proposal.id))).toEqual(['approved', 'applied']);
    });
  });

  test('AXI-3112: a change of what other studies share says how many it reaches, before it is approved', async ({ page }) => {
    const scientist = await Person.scientist();
    const symptom = await projectNamed(scientist, 'Symptom study at week 12');
    const { runId, proposal } = await proposeWith(scientist, symptom.id, 'map-data', 'Map the data of this study');
    try {
      const shared = { profileId: proposal.dryRun.after.profileId };
      const others = (await proposalOf(scientist, proposal.id)).affectsOtherProjects?.count ?? 0;
      await withStudy(scientist, (one) => withStudy(scientist, async (two) => {
        for (const { id } of [one, two]) await read(scientist.api.patch(`${API}/projects/${id}/profile`, { data: shared }));
        await openProposal(page, proposal.id);
        await expect(page.getByTestId('proposal-reach')).toHaveText(`This also changes ${others + 2} other projects that use it.`);
        await expect(page.getByTestId('proposal-approve')).toBeVisible();
      }));
    } finally {
      await reject(scientist, proposal.id, 'Only to see how far it reaches.');
      await scientist.api.post(`${API}/agent-runs/${runId}/cancel`);
    }
  });

  test('AXI-3112: the difference of two texts of 1 MB is shown within a second (answer of the server widened in the browser)', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'To be widened.');
      const { before, after } = twoLargeTexts();
      expect(before.length).toBeGreaterThan(1_000_000);
      await page.route(`**/agent-proposals/${proposal.id}`, async (route) => {
        const answer = await route.fetch();
        const real = (await answer.json()) as Proposal;
        real.dryRun = { ...real.dryRun, before: { description: before }, after: { description: after } };
        real.versions[0].input.body.description = after;
        await route.fulfill({ response: answer, json: real });
      });
      await page.addInitScript(watchForDifference);
      await openProposal(page, proposal.id);
      await expect(page.locator('[data-testid="proposal-after"] ins').first()).toContainText('Rewritten.');
      await expect(page.locator('[data-testid="proposal-after"] ins')).toHaveCount(128);
      const took = await timeToShow(page, proposal.id);
      test.info().annotations.push({ type: 'measured', description: `${Math.round(took)} ms` });
      expect(took).toBeGreaterThan(0);
      expect(took).toBeLessThan(1000);
    });
  });

  test('AXI-3112: who decided is named on the page of a proposal, and the page says no to a member without the agents', async ({ page, browser }) => {
    const scientist = await Person.scientist();
    const { name } = await whoIs(await Person.at('admin', HOME));
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'Decided by another.');
      expect((await reject(await Person.at('admin', HOME), proposal.id, 'Decided elsewhere.')).ok()).toBe(true);
      await openProposal(page, proposal.id);
      await expect(page.getByTestId('proposal-review')).toContainText(`Rejected by ${name}`);
      const other = await (await browser.newContext({ locale: 'en-GB' })).newPage();
      await openAs(other, 'member', `/assistant/proposals/${proposal.id}`);
      await expect(other.getByTestId('assistant-proposal-denied')).toBeVisible();
      await expect(other.getByText('Decided elsewhere.')).toHaveCount(0);
      await other.context().close();
    });
  });
});
