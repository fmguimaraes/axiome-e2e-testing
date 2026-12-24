import { expect, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { addressOf, drawer, openDrawer, runState, send, type Request } from '../../AXI-3010/harness/drawer';
import { ANSWER, SHOWN } from '../../AXI-3019/harness/drawer';
import type { Study } from '../../AXI-3019/harness/study';

/** The journeys: a person who works with the assistant on the screen, and agrees with what it asks. */
type Card = keyof typeof ANSWER;
type Next = Card | 'proposal' | 'over';
const OVER = ['completed', 'failed', 'cancelled'];

const cards = (page: Page) => drawer(page).getByTestId('proposal-card');
const stateIn = (card: Locator) => card.getByTestId('proposal-state');
const withState = (page: Page, state: string) => cards(page).filter({ has: page.locator(`[data-testid="proposal-state"][data-state="${state}"]`) });

/** What the person has to do now. Over only when the run ended and every card of a change says that it waits for nobody. */
async function lookAt(page: Page): Promise<Next | null> {
  if (await withState(page, 'waiting').count()) return 'proposal';
  for (const card of Object.keys(ANSWER) as Card[]) if (await page.getByTestId(SHOWN[card]).isVisible()) return card;
  const isOver = OVER.includes((await runState(page).getAttribute('data-state')) ?? '');
  const isRead = (await cards(page).count()) === (await stateIn(cards(page)).count());
  return isOver && isRead ? 'over' : null;
}

async function nextOf(page: Page): Promise<Next> {
  let next: Next | null = null;
  await expect.poll(async () => (next = await lookAt(page)) !== null, { timeout: 120_000, message: 'the run asks for something, or ends' }).toBe(true);
  return next!;
}

/** Opens the change, reads it, approves it, and waits until it is made. */
async function approveChange(page: Page): Promise<void> {
  const made = await withState(page, 'applied').count();
  const card = cards(page).nth(await firstWaiting(page));
  await card.getByTestId('proposal-toggle').click();
  await expect(card.getByTestId('proposal-review')).toBeVisible();
  await card.getByTestId('proposal-approve').click();
  await expect(stateIn(card)).toHaveAttribute('data-state', 'applied', { timeout: 90_000 });
  expect(await withState(page, 'applied').count(), 'one more change is made').toBeGreaterThan(made);
}

async function firstWaiting(page: Page): Promise<number> {
  const states = await cards(page).evaluateAll((all) => all.map((card) => card.querySelector('[data-testid="proposal-state"]')?.getAttribute('data-state')));
  return states.indexOf('waiting');
}

/** Sends the request and approves every card on the screen, until the run has completed. Says which cards there were. */
export async function workThrough(page: Page, request: Request): Promise<Next[]> {
  await send(page, request);
  const passed: Next[] = [];
  for (let next = await nextOf(page); next !== 'over'; next = await nextOf(page)) {
    await (next === 'proposal' ? approveChange(page) : ANSWER[next](page));
    passed.push(next);
  }
  await expect(runState(page)).toHaveAttribute('data-state', 'completed');
  return passed;
}

/** Back on the page of the study, with the drawer open. She is signed in already. */
export async function returnTo(page: Page, study: Study): Promise<void> {
  await page.goto(addressOf({ project: study }));
  await openDrawer(page);
}

export const answer = (page: Page) => page.getByTestId('assistant-answer');

/** The file that this click brings. */
export async function fileFrom(page: Page, button: Locator): Promise<Buffer> {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), button.click()]);
  return readFile(await download.path());
}
