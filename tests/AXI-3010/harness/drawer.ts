import { expect, type Locator, type Page } from '@playwright/test';
import { openAs } from '../../AXI-3009/harness/agents-local';
import type { World } from './world';

/** AXI-3010: the drawer, as its user has it on the screen. */
export const WIDTH = 400;
export const drawer = (page: Page): Locator => page.getByTestId('assistant-drawer');
export const runState = (page: Page): Locator => page.getByTestId('assistant-run-state');
export const steps = (page: Page): Locator => page.getByTestId('assistant-step');

const slug = (name: string) => name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-');

/** The address as the application writes it. */
export const addressOf = ({ project }: Pick<World, 'project'>, path = '') =>
  `/harbour-test-institute/harbour-workspace/${slug(project.name)}/projects/${project.id}${path}`;

export async function openDrawer(page: Page): Promise<void> {
  const toggle = page.getByTestId('assistant-toggle');
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(page.getByTestId('assistant-message')).toBeVisible();
}

/** Signed in, on a page of the application that has finished opening. */
export async function enter(page: Page, { who }: Pick<World, 'who'>): Promise<void> {
  await openAs(page, who, '/overview');
  await expect(page.getByTestId('assistant-toggle')).toBeVisible();
}

/** A request sent before the page has named its project goes without one, and the drawer shows it so. */
export async function openAt(page: Page, world: World, path = ''): Promise<void> {
  await page.goto(addressOf(world, path));
  await openDrawer(page);
  if (!path) await expect(chip(page, 'project')).toContainText(world.project.name);
}

/** Signed in, on the page of the project, with the drawer open. */
export async function inProject(page: Page, world: World, path = ''): Promise<void> {
  await enter(page, world);
  await openAt(page, world, path);
}

export interface Request { text: string; mode?: 'ask' | 'show_me' | 'do_it'; skill?: string }

export async function chooseSkill(page: Page, title: string): Promise<void> {
  await page.getByTestId('assistant-skill').click();
  await page.getByTestId('assistant-skill-choice').filter({ hasText: title }).first().click();
  await expect(page.getByTestId('assistant-skill')).toContainText(title);
}

export async function send(page: Page, { text, mode = 'ask', skill }: Request): Promise<void> {
  await page.getByTestId('assistant-mode').selectOption(mode);
  if (skill) await chooseSkill(page, skill);
  await page.getByTestId('assistant-message').fill(text);
  await page.getByTestId('assistant-send').click();
  await expect(page.getByTestId('assistant-run')).toContainText(text);
}

export const reaches = (page: Page, state: string, timeout = 60_000) =>
  expect(runState(page)).toHaveAttribute('data-state', state, { timeout });

/** Asks for a change of the description, reads the plan, and starts it. */
export async function proposeDescription(page: Page, words: string): Promise<void> {
  await send(page, { text: `Change the description to "${words}"`, mode: 'do_it', skill: 'Update this project' });
  await page.getByTestId('assistant-plan-start').click({ timeout: 60_000 });
  await reaches(page, 'completed');
  await expect(page.getByTestId('proposal-card')).toBeVisible();
}

export async function openProposal(page: Page): Promise<Locator> {
  const card = page.getByTestId('proposal-card');
  await card.getByTestId('proposal-toggle').click();
  await expect(card.getByTestId('proposal-review')).toBeVisible();
  return card;
}

/** Title and status of each step, as they are read on the screen. */
export const stepTexts = (page: Page): Promise<string[]> => steps(page).allInnerTexts();

export const chip = (page: Page, kind: string): Locator => page.getByTestId(`assistant-chip-${kind}`);
export const message = (page: Page): Locator => page.getByTestId('assistant-message');
export const removeFrom = (which: Locator) => which.getByRole('button', { name: /^Remove from the context/ }).click();
const longestWord = (name: string) => name.split(' ').sort((one, two) => two.length - one.length)[0];

/** Types `@` and one word of the name at the end of the message, and takes the entity that is offered: of this kind, when one is given. */
export async function mention(page: Page, name: string, kind?: string, word = longestWord(name)): Promise<void> {
  await message(page).press('End');
  await message(page).pressSequentially(`@${word}`);
  const list = page.getByTestId('assistant-mention-list');
  const offered = kind ? list.getByTestId(`assistant-mention-${kind}`) : list.getByRole('option');
  await offered.filter({ hasText: name }).first().click();
}
