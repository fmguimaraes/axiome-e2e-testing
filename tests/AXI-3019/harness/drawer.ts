import { expect, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { HOME, Person } from '../../AXI-3009/harness/agents-local';
import { API, administrator, endOpenRuns } from '../../AXI-3006/harness/runs';
import { inProject, runState } from '../../AXI-3010/harness/drawer';
import { makePerson, newestRun, platformAt, type World } from '../../AXI-3010/harness/world';
import { armRows, Study } from './study';

/** AXI-3092: a person of the test, with a study of her own, at the drawer. Nobody else has a request in it. */
export class AtTheDrawer {
  private constructor(readonly who: string, readonly person: Person, readonly study: Study, private readonly leave: () => Promise<void>) {}

  static async begin(dictionaries?: string[], rows = armRows()): Promise<AtTheDrawer> {
    const admin = await administrator();
    const platform = await platformAt(admin.place);
    const { who, id } = await makePerson(platform, admin.place);
    await admin.api.dispose();
    const person = await Person.at(who, HOME);
    const study = await Study.begin(person, dictionaries);
    await study.addData(rows, 'Arms');
    return new AtTheDrawer(who, person, study, async () => {
      await platform.delete(`${API}/users/${id}`);
      await platform.dispose();
    });
  }

  /** Signed in, on the page of the study, with the drawer open. */
  open = (page: Page) => inProject(page, { who: this.who, project: this.study } as unknown as World);
  runId = async () => (await newestRun(this.person)).id;

  async end(): Promise<void> {
    await endOpenRuns(this.person);
    await this.study.remove();
    await this.person.api.dispose();
    await this.leave();
  }
}

/** On the screen: takes the first choice of every list, approves every checkpoint and starts the plan, until the run has ended. */
export async function agreeOnScreen(page: Page): Promise<string[]> {
  const cards: string[] = [];
  for (;;) {
    const card = await nextCard(page);
    if (card === 'over') return cards;
    await ANSWER[card](page);
    cards.push(card);
  }
}

/** What a person does with each card on which a run waits, and where that card is. */
export const ANSWER = { options: choose, checkpoint: approve, plan: startPlan };
export const SHOWN = { options: 'assistant-options', checkpoint: 'assistant-checkpoint', plan: 'assistant-plan-start' };

async function nextCard(page: Page): Promise<keyof typeof ANSWER | 'over'> {
  let found: keyof typeof ANSWER | 'over' | undefined;
  await expect.poll(async () => {
    const isOver = ['completed', 'failed', 'cancelled'].includes((await runState(page).getAttribute('data-state')) ?? '');
    const visible = await Promise.all(Object.entries(SHOWN).map(async ([name, id]) => ((await page.getByTestId(id).isVisible()) ? name : null)));
    found = isOver ? 'over' : (visible.find(Boolean) as keyof typeof ANSWER | undefined);
    return found;
  }, { timeout: 60_000 }).toBeTruthy();
  return found!;
}

async function startPlan(page: Page): Promise<void> {
  await page.getByTestId('assistant-plan-start').click();
  await expect(page.getByTestId('assistant-plan-start')).toBeHidden({ timeout: 60_000 });
}

async function choose(page: Page): Promise<void> {
  const card = page.getByTestId('assistant-options');
  const asked = await card.innerText();
  for (const list of await card.getByRole('group').all()) await list.getByRole('radio').first().check();
  await card.getByTestId('assistant-question-send').click();
  await expect(card.filter({ hasText: asked.split('\n').at(2) })).toBeHidden({ timeout: 60_000 });
}

async function approve(page: Page): Promise<void> {
  const card = page.getByTestId('assistant-checkpoint');
  await card.getByTestId('assistant-question-approve').click();
  await expect(card).toBeHidden({ timeout: 60_000 });
}

/**
 * The stack is built without behaviour tracking (`VITE_ANALYTICS_ENABLED`). For FR17 the same application is built
 * with it, and its files take the place of those of the stack. The API stays the one of the stack.
 */
export const WITH_EVENTS = process.env.AGENTS_LOCAL_FRONT_WITH_EVENTS ?? '';
export const NO_EVENTS = 'needs the application built with VITE_ANALYTICS_ENABLED=true: set AGENTS_LOCAL_FRONT_WITH_EVENTS to its dist folder';
const TYPES: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

export async function serveWithEvents(page: Page): Promise<void> {
  await page.route((url) => !/^\/(api|socket\.io|agents-local)\//.test(url.pathname), async (route) => {
    const asked = join(WITH_EVENTS, new URL(route.request().url()).pathname);
    const file = extname(asked) && existsSync(asked) ? asked : join(WITH_EVENTS, 'index.html');
    await route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' });
  });
}

export interface Tracked { event: string; actor_role: string; props: Record<string, unknown> }

/** The events whose name begins so, as the platform took them. */
export function trackedOn(page: Page, prefix = 'operator_'): Tracked[] {
  const taken: Tracked[] = [];
  page.on('response', (answer) => {
    if (!answer.url().endsWith(`${API}/events`) || !answer.ok()) return;
    const { events } = answer.request().postDataJSON() as { events: Tracked[] };
    taken.push(...events.filter(({ event }) => event.startsWith(prefix)));
  });
  return taken;
}
