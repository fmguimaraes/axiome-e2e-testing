import { expect, type Page } from '@playwright/test';
import { Person } from '../../AXI-3009/harness/agents-local';
import { approve, proposalsOf } from '../../AXI-3006/harness/runs';
import { reaches, runState, send } from './drawer';

/** The skill “Set up a study” on the screen: a run that reads on after each of its changes was decided. */
export const checkpoint = (page: Page) => page.getByTestId('assistant-question-approve');

/** Up to the first change it proposes, on which it waits. */
export async function proposeProtocol(page: Page): Promise<void> {
  await send(page, { text: 'Set up the study for "Does the score at week 12 differ between the two arms?"', mode: 'do_it', skill: 'Set up a study' });
  await page.getByTestId('assistant-question-option').first().click({ timeout: 60_000 });
  await page.getByTestId('assistant-question-send').click();
  await checkpoint(page).click({ timeout: 60_000 });
  await page.getByTestId('assistant-plan-start').click({ timeout: 60_000 });
  // It holds by itself, says why, and goes on by itself once the change is decided.
  await reaches(page, 'paused');
  await expect(runState(page)).toContainText('What it proposed waits for a decision. It goes on by itself once everything is decided.');
}

/** The change this run waits for, approved by somebody else. */
export async function approveNext(person: Person, runId: string): Promise<void> {
  const open = async () => (await proposalsOf(person, runId)).filter(({ status }) => status === 'proposed');
  await expect.poll(async () => (await open()).length, { timeout: 60_000 }).toBe(1);
  const answer = await approve(person, (await open())[0].id);
  expect(answer.ok(), await answer.text()).toBe(true);
}

/**
 * Its first change approved by a colleague, up to its second one. The colleague's next approval lets the run read on
 * with the rights it was given: only what its own person answers in the drawer gives it new ones.
 */
export async function waitForSecondChange(page: Page, colleague: Person, runId: string): Promise<void> {
  await approveNext(colleague, runId);
  await checkpoint(page).click({ timeout: 60_000 });
  await expect(page.getByTestId('proposal-card')).toHaveCount(2, { timeout: 60_000 });
  await reaches(page, 'paused');
}
