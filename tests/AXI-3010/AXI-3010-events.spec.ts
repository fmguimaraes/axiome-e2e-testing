import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, newWord, PASSWORD } from '../AXI-3009/harness/agents-local';
import { endOpenRuns } from '../AXI-3006/harness/runs';
import { listed, whoIs } from '../AXI-3008/harness/proposals';
import { NO_EVENTS, serveWithEvents, trackedOn, WITH_EVENTS, type Tracked } from '../AXI-3019/harness/drawer';
import { planOf } from '../AXI-3019/harness/play';
import { chip, inProject, mention, message, openProposal, proposeDescription, reaches, removeFrom, send } from './harness/drawer';
import { askGuide, FIRST, guideStep } from './harness/guide';
import { makeWorld, newestRun, type World } from './harness/world';

const OF_THE_DRAWER = /^(assistant|agent_run|agent_proposal)_/;
/** A kind of page: words, and never which one. */
const PAGE_KEY = expect.stringMatching(/^[a-z/-]+$/);
/** Events leave every five seconds. */
const SENT = { timeout: 30_000 };

type Props = Record<string, unknown>;

/** AXI-3010, FR21: what the use of the drawer tells the platform. Scenarios and how to run them: `tests/AXI-3010/SCENARIOS.md`. */
test.describe('Assistant drawer: behaviour tracking', { tag: ['@SI-089'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!WITH_EVENTS, NO_EVENTS);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD && WITH_EVENTS) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  /** At the drawer, with every event the platform takes from now on. */
  async function begin(page: Page) {
    await serveWithEvents(page);
    const all = trackedOn(page, '');
    const ours = () => all.filter(({ event }) => OF_THE_DRAWER.test(event));
    const of = (name: string) => ours().filter(({ event }) => event === name).map(({ props }) => props);
    await inProject(page, world);
    return { ours, of };
  }

  /** Exactly these events, whatever their order, all by an analyst and none with a word of a person. */
  async function expectOnly(tracked: Tracked[], expected: Record<string, Props[]>, words: string[]) {
    const found = Object.fromEntries(Object.keys(expected).map((name) => [name, tracked.filter(({ event }) => event === name).map(({ props }) => props)]));
    expect(found).toEqual(expected);
    expect(tracked.map(({ event }) => event).filter((event) => !(event in expected))).toEqual([]);
    expect(new Set(tracked.map(({ actor_role: role }) => role))).toEqual(new Set(['analyst']));
    const { id } = await whoIs(world.person);
    const said = JSON.stringify(tracked.map(({ props }) => props));
    for (const word of [...words, id, world.who, world.dataset.name, world.project.name]) expect(said).not.toContain(word);
  }

  test('AXI-3039 AXI-3041 AXI-3045 AXI-3047 AXI-3058: opening, context, requests, control and history are counted once each', async ({ page }) => {
    const { ours, of } = await begin(page);
    const secret = newWord();
    await message(page).fill('Compare with ');
    await mention(page, world.dataset.name, 'dataset');
    await removeFrom(chip(page, 'page'));
    await removeFrom(chip(page, 'mention'));
    await send(page, { text: `What is ${secret}?` });
    await page.getByTestId('assistant-run-pause').click();
    await reaches(page, 'paused');
    await page.getByTestId('assistant-run-resume').click();
    await reaches(page, 'completed');
    const first = { run_id: (await newestRun(world.person)).id };
    await send(page, { text: `And ${secret} again?` });
    await page.getByTestId('assistant-run-cancel').click();
    await reaches(page, 'cancelled');
    const second = { run_id: (await newestRun(world.person)).id };
    await page.getByTestId('assistant-history-toggle').click();
    await expect.poll(() => of('assistant_run_history_opened').length, SENT).toBe(1);

    const asked = { mode: 'ask', project_id: world.project.id };
    await expectOnly(ours(), {
      assistant_drawer_opened: [{ entry: 'header_button', page_key: PAGE_KEY }],
      assistant_entity_mentioned: [{ entity_kind: 'dataset' }],
      assistant_context_chip_removed: [{ chip_kind: 'page' }, { chip_kind: 'mention', entity_kind: 'dataset' }],
      assistant_run_requested: [{ ...asked, ...first }, { ...asked, ...second }],
      assistant_run_finished: [{ ...asked, ...first, final_state: 'completed' }, { ...asked, ...second, final_state: 'cancelled' }],
      agent_run_paused: [{ ...first, surface: 'drawer' }],
      agent_run_resumed: [{ ...first, surface: 'drawer' }],
      agent_run_canceled: [{ ...second, surface: 'drawer' }],
      assistant_run_history_opened: [{ project_id: world.project.id }],
    }, [secret]);
  });

  test('AXI-3045 AXI-3053: a plan and the decision on what it proposes are counted once each', async ({ page }) => {
    const { ours, of } = await begin(page);
    const [kept, refused, reason] = [newWord(), newWord(), newWord()];
    const factsNow = async () => {
      const { id: runId } = await newestRun(world.person);
      const [{ id, toolId, toolVersion }] = await listed(world.person, `runId=${runId}`);
      const run = { mode: 'do_it', run_id: runId, project_id: world.project.id };
      const plan = { ...run, step_count: (await planOf(world.person, runId)).steps.length, max_risk_tier: 'write' };
      return { run, plan, proposal: { surface: 'drawer', proposal_id: id, run_id: runId, tool_id: toolId, tool_version: toolVersion } };
    };
    await proposeDescription(page, kept);
    const one = await factsNow();
    await (await openProposal(page)).getByTestId('proposal-approve').click();
    await expect(page.getByTestId('proposal-state')).toHaveAttribute('data-state', 'applied', { timeout: 30_000 });
    await proposeDescription(page, refused);
    const two = await factsNow();
    const card = await openProposal(page);
    await card.getByTestId('proposal-reject').click();
    await card.getByLabel('Why do you reject it?').fill(reason);
    await card.getByTestId('proposal-reject-confirm').click();
    await expect.poll(() => of('agent_proposal_rejected').length, SENT).toBe(1);

    await expectOnly(ours(), {
      assistant_drawer_opened: [{ entry: 'header_button', page_key: PAGE_KEY }],
      assistant_run_requested: [one.run, two.run],
      assistant_plan_previewed: [one.plan, two.plan],
      assistant_plan_started: [one.plan, two.plan],
      assistant_run_finished: [{ ...one.run, final_state: 'completed' }, { ...two.run, final_state: 'completed' }],
      agent_proposal_opened: [one.proposal, two.proposal],
      agent_proposal_approved: [{ ...one.proposal, edited: false }],
      agent_proposal_rejected: [two.proposal],
    }, [kept, refused, reason]);
  });

  test('AXI-3050: a step of Show me is counted when its user says it is done, and not when the run ends', async ({ page }) => {
    const { ours, of } = await begin(page);
    await askGuide(page);
    await reaches(page, 'completed');
    await expect.poll(() => of('assistant_run_finished').length, SENT).toBe(1);
    expect(of('assistant_show_me_step_completed')).toEqual([]);
    await page.getByTestId('assistant-guide-confirm').click();
    await expect(guideStep(page, FIRST)).toHaveAttribute('data-standing', 'done');
    await page.getByTestId('assistant-guide-confirm').click();
    await expect(page.getByTestId('assistant-guide-finished')).toBeVisible();
    await expect.poll(() => of('assistant_show_me_step_completed').length, SENT).toBe(2);
    const run = { mode: 'show_me', run_id: (await newestRun(world.person)).id, project_id: world.project.id };
    const step = { ...run, page_key: PAGE_KEY, step_count: 2 };
    await expectOnly(ours(), {
      assistant_drawer_opened: [{ entry: 'header_button', page_key: PAGE_KEY }],
      assistant_run_requested: [run],
      assistant_run_finished: [{ ...run, final_state: 'completed' }],
      assistant_show_me_step_completed: [step, step],
    }, ['assemble']);
  });
});
