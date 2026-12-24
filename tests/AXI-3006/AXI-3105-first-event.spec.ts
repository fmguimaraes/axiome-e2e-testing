import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { endOpenRuns, QUESTION } from './harness/runs';

const RUNS = Number(process.env.FIRST_EVENT_RUNS ?? 40);

/** Milliseconds from the request that starts the run to its first event in the browser, by socket or by request. */
async function firstEvent(page: Page): Promise<number> {
  const seen = page.evaluate(() => (window as unknown as { nextEvent: () => Promise<number> }).nextEvent());
  await page.getByTestId('assistant-message').fill(QUESTION);
  await page.getByTestId('assistant-send').click();
  return seen;
}

/** Runs in the page: its own clock measures both ends. */
function watchEvents(): void {
  const state = { sentAt: 0, done: (_: number) => {} };
  const known = new Set<string>();
  /** A late message of the run before does not count. */
  const isNew = (runId: string | undefined) => runId !== undefined && !known.has(runId);
  const arrived = (text: unknown, from?: string) => {
    if (!state.sentAt || typeof text !== 'string' || !/"events":\[\{/.test(text)) return;
    const runId = from ?? /"runId":"([^"]+)"/.exec(text)?.[1];
    if (isNew(runId)) {
      known.add(runId as string);
      state.done(performance.now() - state.sentAt);
      state.sentAt = 0;
    }
  };
  Object.assign(window, { nextEvent: () => new Promise<number>((resolve) => { state.done = resolve; }) });
  const Socket = window.WebSocket;
  window.WebSocket = class extends Socket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      this.addEventListener('message', ({ data }) => arrived(data));
    }
  };
  const ask = window.fetch;
  window.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (/\/agent-runs$/.test(url) && (init?.method ?? 'GET') === 'POST') state.sentAt = performance.now();
    const answer = await ask(input, init);
    const runId = /\/agent-runs\/([^/]+)\/events/.exec(url)?.[1];
    if (runId) void answer.clone().text().then((text) => arrived(text, runId));
    return answer;
  };
}

test.describe('First event of a run', { tag: ['@SI-081', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);

  test(`NFR2 (AXI-3105) — reaches the front in under 2 seconds in 95 of 100 runs (${RUNS} runs)`, async ({ page }, info) => {
    test.setTimeout(RUNS * 30_000);
    const scientist = await Person.scientist();
    const { place } = scientist;
    await endOpenRuns(scientist);
    await scientist.api.dispose();
    await page.addInitScript(watchEvents);
    await openAs(page, 'scientist', `/projects/${place.projectId}`);
    if (!(await page.getByTestId('assistant-drawer').isVisible())) await page.getByTestId('assistant-toggle').click();
    const times: number[] = [];
    for (let i = 0; i < RUNS; i += 1) {
      times.push(await firstEvent(page));
      await expect(page.getByTestId('assistant-run-state')).toContainText('Done', { timeout: 60_000 });
    }
    times.sort((a, b) => a - b);
    const at = (share: number) => Math.round(times[Math.ceil(times.length * share) - 1]);
    const line = `first event, ${RUNS} runs: median ${at(0.5)} ms, p95 ${at(0.95)} ms, longest ${at(1)} ms`;
    info.annotations.push({ type: 'NFR2', description: line });
    console.log(line);
    expect(at(0.95)).toBeLessThan(2000);
  });
});
