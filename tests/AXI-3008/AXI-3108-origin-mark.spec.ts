import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API } from '../AXI-3006/harness/runs';
import { approve, BEFORE, change, marksOf, proposeProtocol, proposeText, reject, whoIs, withStudy } from './harness/proposals';

const mark = (page: Page) => page.getByTestId('agent-origin-mark');

async function openStudy(page: Page, who: string, id: string, name: string): Promise<void> {
  await openAs(page, who, `/projects/${id}`);
  await expect(page.getByRole('heading', { name }).first()).toBeVisible();
}

test.describe('AXI-3008 the mark on what the assistant changed', { tag: ['@SI-035', '@SI-092'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 120_000 });

  test('AXI-3108: the page of a study carries the mark once a proposal is applied, and says from which run and approved by whom', async ({ page }) => {
    const scientist = await Person.scientist();
    const { name: approver } = await whoIs(scientist);
    await withStudy(scientist, async (study) => {
      const { run, proposal } = await proposeText(scientist, study.id, 'Marked.');
      const marks = page.waitForResponse((answer) => answer.url().includes('agent-origin-marks') && answer.url().includes(study.id));
      await openStudy(page, 'scientist', study.id, study.name);
      await marks;
      await expect(mark(page)).toHaveCount(0);
      expect((await approve(scientist, proposal.id)).ok()).toBe(true);
      await page.reload();
      await expect(mark(page)).toHaveText('From the assistant');
      await expect(mark(page)).toHaveAttribute('data-state', 'assistant');
      await expect(mark(page).locator('svg')).toHaveCount(1);
      await mark(page).hover();
      const details = page.getByTestId('agent-origin-details');
      await expect(details).toContainText(run.id);
      await expect(details).toContainText(`Approved by${approver}`);
      await expect(details).toContainText('demo-model');
    });
  });

  test('AXI-3108: after a person rewrites the content the mark stays and says so, also to a member without the agents', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'Of the assistant.');
      expect((await approve(scientist, proposal.id)).ok()).toBe(true);
      await openStudy(page, 'member', study.id, study.name);
      await expect(mark(page)).toHaveText('From the assistant');
      await change(scientist, study.id, { description: 'Of a person.' });
      await page.reload();
      await expect(mark(page)).toHaveText('From the assistant, edited by a person');
      await expect(mark(page)).toHaveAttribute('data-state', 'assistant_human_edited');
      await expect(mark(page).locator('svg')).toHaveCount(2);
      await mark(page).focus();
      await expect(page.getByTestId('agent-origin-details')).toContainText('A person has edited it');
    });
  });

  test('AXI-3108: the protocol that a proposal wrote carries its own mark on its page', async ({ page }) => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { runId, proposal } = await proposeProtocol(scientist, study.id);
      const protocol = `/projects/${study.id}/study/protocol`;
      await openAs(page, 'scientist', protocol);
      await expect(page.getByTestId('project-protocol-page')).toBeVisible();
      await expect(mark(page)).toHaveCount(0);
      expect((await approve(scientist, proposal.id)).ok()).toBe(true);
      await page.reload();
      await expect(mark(page)).toHaveText('From the assistant');
      await mark(page).hover();
      await expect(page.getByTestId('agent-origin-details')).toContainText(runId);
      expect(await marksOf(scientist, study.id)).toEqual([]);
      await scientist.api.post(`${API}/agent-runs/${runId}/cancel`);
    });
  });

  test('AXI-3108: a rejected proposal marks nothing', async () => {
    const scientist = await Person.scientist();
    await withStudy(scientist, async (study) => {
      const { proposal } = await proposeText(scientist, study.id, 'Rejected.');
      expect((await reject(scientist, proposal.id, 'Not needed.')).ok()).toBe(true);
      expect(await marksOf(scientist, study.id)).toEqual([]);
      const taken = (await proposeText(scientist, study.id, `${BEFORE} And after.`)).proposal;
      expect((await approve(scientist, taken.id)).ok()).toBe(true);
      expect(await marksOf(scientist, study.id)).toHaveLength(1);
    });
  });
});
