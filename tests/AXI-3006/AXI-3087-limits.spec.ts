import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, newWord, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { NO_RECORDS, sql } from '../AXI-3008/harness/records';
import { refused, startOn } from '../AXI-3008/harness/proposals';
import { makeWorld, type World } from '../AXI-3010/harness/world';
import { auditOf, audited } from './harness/evidence';
import {
  adminAt, administrator, API, ask, changesOf, changeSettings, endOpenRuns, keepingSettings, MAY_STOP, projectOf, proposalsOf, QUESTION, reach, read,
  releasingPlatform, runBody, runOf, settingsOf, start, steer, thinking, withSettings, type Run,
} from './harness/runs';

const LONG = 'Rehearse a long step';
interface Usage { months: Array<{ month: string; chargedTokens: number; chargedCostUsd: string }>; alert: string }
interface Estimate { basis: string; tokens: number; costUsd: string; isEstimatedPrice: boolean; sampleSize: number }

const usageOf = (admin: Person) => read<Usage>(admin.api.get(`${API}/agent-admin/usage?months=1`));
const estimateOf = (person: Person, skill: string) => read<Estimate>(person.api.get(`${API}/agent-runs/cost-estimate?skillId=${skill}`));

/** AXI-3087 (epic AXI-3006): limits, switches and cost. Scenarios and how to run them: `tests/AXI-3006/SCENARIOS.md`. */
test.describe('Agent runs: limits and switches', { tag: ['@SI-081', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 240_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  const waiting = async (words = 'Never applied') => {
    const { id } = await startOn(world.person, world.project.id, 'update-this-project', `Change the description to "${words}"`);
    expect((await reach(world.person, id, ['awaiting_approval'])).state).toBe('awaiting_approval');
    return id;
  };

  /** One run that waits, one that is paused, and one in the middle of a step of 21 seconds. */
  async function unfinished(): Promise<string[]> {
    const paused = await waiting();
    await read(steer(world.person, paused, 'pause'));
    const asked = await waiting();
    const { id: working } = await ask(world.person, world.project.id, LONG);
    await thinking(world.person, working);
    return [working, paused, asked];
  }

  async function allCancelled(ids: string[], reason: string, since: number): Promise<void> {
    const found = () => Promise.all(ids.map(async (id) => {
      const { state, stateReason } = await runOf(world.person, id);
      return [state, stateReason];
    }));
    await expect.poll(found, { timeout: 10_000, intervals: [250] }).toEqual(ids.map(() => ['cancelled', reason]));
    expect(Date.now() - since, 'milliseconds from the switch').toBeLessThan(10_000);
  }

  async function pageSays(page: Page, id: string, words: string): Promise<void> {
    await adminAt(page, `/agents/runs/${id}`);
    await expect(page.getByTestId('agent-run-state')).toContainText(words);
  }

  test('AC4 FR10 (AXI-3087) — agents off for the organisation: every open run is cancelled within 10 seconds, also in a step, and none starts', async ({ page }) => {
    const { person, project } = world;
    const ids = await unfinished();
    await keepingSettings(async (admin) => {
      expect((await settingsOf(admin)).enabled, 'control: they are on').toBe(true);
      const since = Date.now();
      await changeSettings(admin, { enabled: false });
      await allCancelled(ids, 'agents_disabled', since);
      await refused(await person.api.post(`${API}/agent-runs`, { data: runBody(project.id) }), 403, 'agents_disabled');
      expect(await read(person.api.get(`${API}/agent-runs/availability`))).toEqual({ available: false, reason: 'agents_disabled' });
      await pageSays(page, ids[0], 'Agents were turned off for the organization');
    });
    const { id } = await ask(person, project.id, QUESTION);
    expect((await reach(person, id)).state, 'control: on again').toBe('completed');
    expect((await runOf(person, ids[1])).state, 'a cancelled run does not come back').toBe('cancelled');
  });

  test('FR10 (AXI-3087) — the stop of the whole platform cancels within 10 seconds, starts nothing, and is in the audit trail with its reason', async ({ page }) => {
    const { person, project } = world;
    const ids = await unfinished();
    const why = `Test ${newWord()}`;
    await releasingPlatform(async (stop) => {
      const since = Date.now();
      await stop(why);
      await allCancelled(ids, 'agents_platform_stopped', since);
      await refused(await person.api.post(`${API}/agent-runs`, { data: runBody(project.id) }), 403, 'agents_platform_stopped');
      await pageSays(page, ids[0], 'Agents were stopped on the whole platform');
      await audited(() => auditOf('agent_platform', 'platform'), ({ action, changes }) => action === 'agent_platform.updated' && JSON.stringify(changes).includes(why));
    });
    const { id } = await ask(person, project.id, QUESTION);
    expect((await reach(person, id)).state, 'control: released').toBe('completed');
  });

  test('FR10 FR13 (AXI-3087) — the administrator of an organisation can neither read nor use the stop of the platform', async () => {
    const admin = await administrator();
    expect((await admin.api.get(`${API}/agent-platform/switch`)).status()).toBe(403);
    expect((await admin.api.put(`${API}/agent-platform/switch`, { data: { stopped: true, reason: 'Not mine' } })).status()).toBe(403);
    expect((await settingsOf(admin)) as unknown as { platformStopped: boolean }).toMatchObject({ platformStopped: false });
    await admin.api.dispose();
  });

  test('FR9 (AXI-3087) — a run at its limit of steps, or of time, pauses and says which', async ({ page }) => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const { person, project } = world;
    // Nobody waits for 50 steps or 30 minutes: these two runs get a limit of 1, after they have started.
    for (const [limit, reason, words] of [
      ['max_steps', 'run_step_cap_reached', 'The run took all the steps one run may take'],
      ['max_wall_seconds', 'run_time_cap_reached', 'The run worked for the longest time allowed'],
    ]) {
      const { id } = await ask(person, project.id, LONG);
      await thinking(person, id);
      sql(`UPDATE agent_run SET ${limit} = 1 WHERE id = '${id}'`, 'agents-db');
      const run = await reach(person, id, ['paused']);
      expect([run.state, run.stateReason]).toEqual(['paused', reason]);
      await pageSays(page, id, words);
      await steer(person, id, 'cancel');
    }
  });

  test('FR9 (AXI-3087) — the budget of the month is used up, in tokens or in cost: a run on its way pauses, and none starts', async ({ page }) => {
    const { person, project } = world;
    for (const [limit, reason, words] of [
      [{ monthlyTokenCap: 1 }, 'monthly_token_cap_reached', 'The month’s token budget is used up'],
      [{ monthlyCostCapUsd: '0.01' }, 'monthly_cost_cap_reached', 'The month’s cost budget is used up'],
    ] as const) {
      const { id } = await ask(person, project.id, LONG);
      await thinking(person, id);
      await withSettings(limit, async () => {
        const run = await reach(person, id, ['paused']);
        expect([run.state, run.stateReason]).toEqual(['paused', reason]);
        await refused(await person.api.post(`${API}/agent-runs`, { data: runBody(project.id) }), 409, 'budget_reached');
        await refused(await steer(person, id, 'resume'), 409, 'budget_reached');
        await pageSays(page, id, words);
      });
      await read(steer(person, id, 'resume'));
      expect((await reach(person, id)).state, 'control: with a budget again').toBe('completed');
    }
  });

  test('FR9 EC5 (AXI-3087) — the budget ends in the middle of an approved change: the run pauses, no half of it is made, and later it is made once', async () => {
    const { person } = world;
    const words = `Whole ${newWord()}`;
    const { description } = await projectOf(person);
    const id = await waiting(words);
    await keepingSettings(async (admin) => {
      const { monthlyTokenCap } = await settingsOf(admin);
      await read(steer(person, id, 'accept-plan'));
      await changeSettings(admin, { monthlyTokenCap: 1 });
      const run = await reach(person, id, ['paused']);
      expect([run.state, run.stateReason]).toEqual(['paused', 'monthly_token_cap_reached']);
      expect((await changesOf(person, id)).map(({ to }) => to), 'it was acting').toContain('acting');
      expect((await projectOf(person)).description).toBe(description);
      expect((await proposalsOf(person, id)).length, 'a whole proposal, or none').toBeLessThanOrEqual(1);
      await changeSettings(admin, { monthlyTokenCap });
    });
    await read(steer(person, id, 'resume'));
    expect((await reach(person, id)).state).toBe('completed');
    expect(await proposalsOf(person, id)).toHaveLength(1);
  });

  test('FR9 (AXI-3087) — near the end of the budget, and at it, the administrator is warned on the page and in the audit trail', async ({ page }) => {
    const { person, project } = world;
    await keepingSettings(async (admin) => {
      const { organizationId } = admin.place;
      await reach(person, (await ask(person, project.id, QUESTION)).id);
      const [{ chargedTokens }] = (await usageOf(admin)).months;
      expect(chargedTokens, 'agents have worked this month').toBeGreaterThan(0);
      // Far from its end, but over one percent of it.
      const roomy = chargedTokens * 50;
      const near = ({ action, changes }: { action: string; changes: Record<string, unknown> }) =>
        action === 'agent_budget.threshold_reached' && changes.monthly_token_cap === roomy;
      await changeSettings(admin, { monthlyTokenCap: roomy, alertThresholdPercent: 1 });
      expect((await usageOf(admin)).alert).toBe('threshold_reached');
      await reach(person, (await ask(person, project.id, QUESTION)).id);
      await audited(() => auditOf('agent_budget', organizationId), near);
      await adminAt(page, '/agents/settings');
      await expect(page.getByTestId('agent-budget-alert')).toBeVisible();
      const { id } = await ask(person, project.id, LONG);
      await thinking(person, id);
      await changeSettings(admin, { monthlyTokenCap: chargedTokens });
      expect((await reach(person, id, ['paused'])).stateReason).toBe('monthly_token_cap_reached');
      expect((await usageOf(admin)).alert).toBe('exhausted');
      await audited(() => auditOf('agent_budget', organizationId), ({ action, changes }) => action === 'agent_budget.exhausted' && changes.monthly_token_cap === chargedTokens);
    });
    await adminAt(page, '/agents/settings');
    await expect(page.getByTestId('agent-budget-use')).toBeVisible();
    await expect(page.getByTestId('agent-budget-alert'), 'control: with the budget as it was').toHaveCount(0);
  });

  test('FR9 (AXI-3087) — an organisation that set no limit has 5,000,000 tokens a month, and cannot raise the limit of one run', async () => {
    await withSettings({ monthlyTokenCap: null, runTokenCap: null }, async () => {
      const admin = await administrator();
      const none = (await settingsOf(admin)) as unknown as { effectiveMonthlyTokenCap: number; effectiveRunTokenCap: number };
      expect(none.effectiveMonthlyTokenCap).toBe(5_000_000);
      const raised = (await changeSettings(admin, { runTokenCap: none.effectiveRunTokenCap * 2 })) as unknown as typeof none;
      expect(raised.effectiveRunTokenCap).toBe(none.effectiveRunTokenCap);
      const lowered = (await changeSettings(admin, { runTokenCap: 1_000 })) as unknown as typeof none;
      expect(lowered.effectiveRunTokenCap, 'control: it can be lowered').toBe(1_000);
      await admin.api.dispose();
    });
  });

  test('FR19 (AXI-3087) — before it acts, a run says what it may cost: what earlier runs did, or without any the most it may use', async () => {
    const { person } = world;
    const admin = await administrator();
    const { effectiveRunTokenCap } = (await settingsOf(admin)) as unknown as { effectiveRunTokenCap: number };
    await admin.api.dispose();
    // Nobody of the second organisation runs this skill. It allows itself 60,000 tokens, less than the service does.
    const outsider = await Person.outsider();
    const never = await estimateOf(outsider, 'update-this-project');
    await outsider.api.dispose();
    expect(never).toMatchObject({ basis: 'cap', tokens: 60_000, sampleSize: 0, isEstimatedPrice: true });
    expect(Number(never.costUsd)).toBeCloseTo(6, 6);
    const first = await waiting();
    await read(steer(person, first, 'accept-plan'));
    expect((await reach(person, first)).state).toBe('completed');
    const known = await estimateOf(person, 'update-this-project');
    expect(known.basis).toBe('history');
    expect(known.sampleSize).toBeGreaterThan(0);
    expect(Number(known.costUsd)).toBeGreaterThan(0);
    expect(known.tokens, 'what runs used, not the most they may').toBeLessThan(effectiveRunTokenCap);
    const { estimate } = await read<{ estimate: { costUsd: string; basis: string } }>(person.api.get(`${API}/agent-runs/${await waiting()}/plan`));
    expect(estimate.basis).toBe('past_runs');
    expect(Number(estimate.costUsd)).toBeCloseTo(Number(known.costUsd), 6);
  });

  test('AC5 (AXI-3087) — a run at its own limit of tokens cannot go on, and one with the usual limit can', async () => {
    const { person, project } = world;
    let stopped: Run | undefined;
    await withSettings({ runTokenCap: 1 }, async () => {
      stopped = await start(person);
      const run = await reach(person, stopped.id, ['paused']);
      expect([run.state, run.stateReason]).toEqual(['paused', 'run_token_cap_reached']);
    });
    await refused(await steer(person, stopped!.id, 'resume'), 409, 'budget_reached');
    const { id } = await ask(person, project.id, QUESTION);
    expect((await reach(person, id)).state, 'control: a run with the usual limit').toBe('completed');
  });
});
