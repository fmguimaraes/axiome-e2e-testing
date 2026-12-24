import { expect, test } from '@playwright/test';
import { NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { playUntil } from '../AXI-3019/harness/play';
import { armRows, newLetters, Study } from '../AXI-3019/harness/study';
import { outcomes, proposalOf, proposeText, reject, withStudy } from './harness/proposals';

const KIND = 'semantic_profiles.change_project_variables';
const reachOf = (count: number) => (count === 1 ? 'This also changes 1 other project that uses it.' : `This also changes ${count} other projects that use it.`);

test.describe('AXI-3008 what a batch reaches', { tag: ['@SI-089', '@SI-092'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 290_000 });

  /** A study of the shared dictionary, and a change of that dictionary which waits. */
  async function waitingIn(study: Study): Promise<string> {
    const column = `pain_${newLetters()}`;
    await study.useDictionary();
    await study.addData(armRows().map((row, at) => [...row, at === 0 ? column : at % 10]), 'Pain');
    const { id } = await study.ask('map-data', 'Map the columns of my dataset');
    const { proposal } = (await playUntil(study.person, id, 'proposal')).at(-1)!;
    expect(proposal?.toolId).toBe(KIND);
    return proposal!.id;
  }

  test('AXI-3114: before a batch is approved, each change of a shared dictionary says how many other projects it reaches', async ({ page }) => {
    const scientist = await Person.scientist();
    const studies: Study[] = [];
    const ids: string[] = [];
    try {
      for (let each = 0; each < 2; each += 1) {
        studies.push(await Study.begin(scientist));
        ids.push(await waitingIn(studies[each]));
      }
      const counts = await Promise.all(ids.map(async (id) => (await proposalOf(scientist, id)).affectsOtherProjects?.count ?? 0));
      for (const count of counts) expect(count, 'at least the other study of this test').toBeGreaterThan(0);
      await openAs(page, 'scientist', '/assistant/proposals');
      await page.getByTestId('inbox-kind').selectOption(KIND);
      const rows = page.getByTestId('inbox-item');
      for (const { name } of studies) await rows.filter({ hasText: name }).getByTestId('inbox-tick').check();
      await page.getByTestId('inbox-review').click();
      const listed = page.getByTestId('batch-item');
      await expect(listed).toHaveCount(2);
      for (const [index, { name }] of studies.entries()) {
        const item = listed.filter({ hasText: name });
        await expect(item).toHaveAttribute('data-state', 'ready');
        await expect(item.getByTestId('proposal-reach')).toHaveText(reachOf(counts[index]));
      }
      await expect(page.getByTestId('batch-approve')).toBeEnabled();
      for (const id of ids) expect(outcomes(await proposalOf(scientist, id)), 'it was read, not decided').toEqual([]);
    } finally {
      for (const id of ids) await reject(scientist, id, 'Only read by the test.');
      for (const study of studies) await study.remove();
    }
  });

  test('AXI-3114: a batch of changes that stay in their own study speaks of no other project', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, (one) => withStudy(scientist, async (two) => {
      for (const { id, name } of [one, two]) await proposeText(scientist, id, `Alone: ${name}`);
      await openAs(page, 'scientist', '/assistant/proposals');
      for (const { name } of [one, two]) await page.getByTestId('inbox-item').filter({ hasText: `Alone: ${name}` }).getByTestId('inbox-tick').check();
      await page.getByTestId('inbox-review').click();
      await expect(page.getByTestId('batch-item').getByTestId('proposal-after')).toHaveCount(2);
      await expect(page.getByTestId('proposal-reach')).toHaveCount(0);
    }));
  });
});
