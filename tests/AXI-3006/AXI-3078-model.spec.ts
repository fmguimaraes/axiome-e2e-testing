import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { NO_RECORDS, rows } from '../AXI-3008/harness/records';
import { makeWorld, type World } from '../AXI-3010/harness/world';
import { besideTheService, configuredWith } from './harness/evidence';
import { adminAt, administrator, API, ask, endOpenRuns, eventsOf, MAY_STOP, NO_DOCKER, ofType, QUESTION, reach, read, steer } from './harness/runs';

interface Call {
  model_id: string; prompt_id: string; prompt_version: string; input_hash: string; output_hash: string;
  input_tokens: number; output_tokens: number; cost_usd: string | null; latency_ms: number; outcome: string; transport: string;
}
interface WithSpend { spend: { calls: number; unpricedCalls: number; chargedCostUsd: string; chargedTokens: number } }

/** AXI-3078 (epic AXI-3006): the one way to a model. Scenarios and how to run them: `tests/AXI-3006/SCENARIOS.md`. */
test.describe('Agent runs: calls of the model', { tag: ['@SI-082', '@SI-081'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  test('FR7 AC3 (AXI-3078) — each call of a run is recorded whole: model, prompt, hashes, tokens and time', async ({ page }) => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const { person, project } = world;
    const { id } = await ask(person, project.id, QUESTION);
    await reach(person, id);
    const calls = rows<Call>(`SELECT * FROM model_call WHERE run_id = '${id}' ORDER BY created_at`, 'agents-db');
    expect(calls.length, 'a question that needs a tool takes more than one call').toBeGreaterThan(1);
    for (const call of calls) {
      expect(call).toMatchObject({ model_id: 'demo-model', outcome: 'succeeded', transport: 'demo' });
      expect([call.prompt_id, call.prompt_version].every(Boolean), 'prompt and version').toBe(true);
      expect(call.input_hash).toMatch(/[0-9a-f]{64}$/);
      expect(call.output_hash).toMatch(/[0-9a-f]{64}$/);
      expect(Math.min(call.input_tokens, call.output_tokens, call.latency_ms)).toBeGreaterThan(0);
    }
    expect(new Set(calls.map(({ input_hash: hash }) => hash)).size, 'each call was sent something else').toBe(calls.length);
    // The log of the run, the figures of the page and the records are the same calls.
    expect(ofType(await eventsOf(person, id), 'model_call')).toHaveLength(calls.length);
    await adminAt(page, `/agents/runs/${id}`);
    const shown = page.getByTestId('agent-run-model-calls').locator('tbody tr');
    await expect(shown).toHaveCount(calls.length);
    for (const [index, call] of calls.entries()) {
      await expect(shown.nth(index)).toContainText(call.model_id);
      await expect(shown.nth(index)).toContainText(call.prompt_version);
      await expect(shown.nth(index)).toContainText(new Intl.NumberFormat('en-US').format(call.input_tokens + call.output_tokens));
    }
  });

  test('FR7 FR9 (AXI-3078, AXI-3087) — a model without a price is not free: a high price is assumed, and the page calls it an estimate', async ({ page }) => {
    const { person, project } = world;
    const { id } = await ask(person, project.id, QUESTION);
    await reach(person, id);
    const admin = await administrator();
    const { spend } = await read<WithSpend>(admin.api.get(`${API}/agent-admin/runs/${id}`));
    await admin.api.dispose();
    expect(spend.calls).toBeGreaterThan(0);
    expect(spend.unpricedCalls).toBe(spend.calls);
    // 100 USD for a million tokens, as the service is configured on this stack.
    expect(Number(spend.chargedCostUsd)).toBeCloseTo(spend.chargedTokens / 10_000, 6);
    await adminAt(page, `/agents/runs/${id}`);
    await expect(page.getByTestId('agent-run-facts')).toContainText('estimate');
  });

  test('FR7 EC3 (AXI-3078) — a model that does not answer is asked four times, later each time, and then the run pauses', async ({ page }) => {
    const { person, project } = world;
    const { id } = await ask(person, project.id, 'Rehearse a model that does not answer');
    const run = await reach(person, id, ['paused']);
    expect([run.state, run.stateReason]).toEqual(['paused', 'model_unavailable']);
    const tries = ofType(await eventsOf(person, id), 'model_call');
    expect(tries.map(({ detail }) => [detail.attempt, detail.outcome])).toEqual([1, 2, 3, 4].map((attempt) => [attempt, 'failed']));
    // Each try itself takes the demo model 1.5 seconds. The waits after them are at least 0.5, 1 and 2 seconds.
    const [first, second, third] = [1, 2, 3].map((next) => Date.parse(tries[next].createdAt) - Date.parse(tries[next - 1].createdAt));
    expect(first, 'before the second try').toBeGreaterThan(1_900);
    expect(second, 'before the third try').toBeGreaterThan(2_400);
    expect(third, 'before the fourth try').toBeGreaterThan(3_400);
    await adminAt(page, `/agents/runs/${id}`);
    await expect(page.getByTestId('agent-run-state')).toContainText('The model did not answer');
    await expect(page.getByTestId('agent-run-model-calls').locator('tbody tr')).toHaveCount(4);
    await expect(page.getByTestId('agent-run-model-calls')).toContainText('attempt 4');
    // Its person may continue it: the same model is asked again.
    await read(steer(person, id, 'resume'));
    await expect.poll(async () => ofType(await eventsOf(person, id), 'model_call').length, { timeout: 60_000 }).toBeGreaterThan(4);
  });

  test('AC12 FR23 (AXI-3078) — in production the service does not start with a model that no skill was evaluated with', () => {
    test.skip(!MAY_STOP, NO_DOCKER);
    const production = {
      AGENTS_ENVIRONMENT: 'production', AGENTS_OFFER_UNEVALUATED_SKILLS: 'false', AGENTS_LLM_TRANSPORT: 'live', AGENTS_LLM_MODEL_ID: 'eu.nobody.never-evaluated-v1',
    };
    expect(configuredWith(production).said, 'control: nothing else is wrong with this configuration').toContain('accepted');
    // A second process at another door: it stops before it looks at any run, and it never calls a model.
    const { status, said } = besideTheService(production, 'uvicorn', '--factory', 'src.main:create_app', '--port', '8199');
    expect(status, said).not.toBe(0);
    expect(status, 'it stopped by itself').not.toBeNull();
    expect(said).toContain('eu.nobody.never-evaluated-v1');
    expect(said).toContain('no published skill was evaluated with the model');
    expect(said).not.toContain('Application startup complete');
  });

  test('FR23 (AXI-3078) — in production neither the demo model nor a skill without evaluation is accepted', () => {
    test.skip(!MAY_STOP, NO_DOCKER);
    const script = configuredWith({ AGENTS_ENVIRONMENT: 'production', AGENTS_OFFER_UNEVALUATED_SKILLS: 'false' });
    expect(script.status).not.toBe(0);
    expect(script.said).toContain('the demo model is refused in production');
    const skills = configuredWith({ AGENTS_ENVIRONMENT: 'production', AGENTS_LLM_TRANSPORT: 'live' });
    expect(skills.status).not.toBe(0);
    expect(skills.said).toContain('offer_unevaluated_skills is refused in production');
  });
});
