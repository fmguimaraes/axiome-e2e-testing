import { expect, type Locator, type Page } from '@playwright/test';
import { inProject, send } from './drawer';
import type { World } from './world';

/** AXI-3010: the guide of a Show me run, and the control it highlights on the page. */
export const highlighted = (page: Page): Locator => page.locator('[data-assistant-spotlight]');
export const note = (page: Page): Locator => page.getByTestId('assistant-spotlight');
export const guideStep = (page: Page, title: string): Locator => page.getByTestId('assistant-guide-step').filter({ hasText: title });

/** The words of the Study link in the menu of a project: the first control the report skill points to. */
export const STUDY = 'Study';
export const FIRST = 'Sort the results';
export const SECOND = 'Prepare the reports';

/** Asks, in Show me, how to assemble the report. */
export async function askGuide(page: Page): Promise<void> {
  await send(page, { text: 'How do I assemble the report?', mode: 'show_me', skill: 'Assemble the report' });
  await expect(guideStep(page, FIRST)).toHaveAttribute('data-standing', 'now');
}

export async function guideMe(page: Page, world: World): Promise<void> {
  await inProject(page, world);
  await askGuide(page);
}
