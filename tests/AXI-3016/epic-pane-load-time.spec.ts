import { expect, test, type Browser } from '@playwright/test';
import { serveOffice } from './harness/wordWindow';

/**
 * AXI-3016 — NFR1: the pane loads in under two seconds. The production build of the add-in
 * (`vite build`), served over HTTPS by `vite preview`, opened each time in a new browser profile, so
 * with an empty cache. The clock runs from the navigation to the pane until a person can type in
 * both fields of the sign-in form. That form is in a window of its own, which the pane opens, so the
 * time covers both pages, one after the other: stricter than the requirement, which is on the pane.
 *
 * What this does not prove: how long Word itself takes to start and to open its task pane (a desktop
 * browser stands in for Word's), how fast Microsoft's host delivers the real Office.js (the test
 * answers for it at once), what a real network and Axiome's web server add (everything is on this
 * machine), and how long a slower computer takes. It proves that the add-in's own code and files leave room for them, no more.
 *
 * Set-up: WORD_ADDIN_BUILD_URL, the address of the served build. Do not run it beside other suites.
 * Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const BUILD_URL = process.env.WORD_ADDIN_BUILD_URL?.trim() ?? '';
const LIMIT_MS = 2_000;
const MEASUREMENTS = 11;

interface LoadTime {
  pane: number;
  form: number;
}

async function measure(browser: Browser): Promise<LoadTime> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 350, height: 900 } });
  try {
    await serveOffice(context, { language: 'en-US', wordApi: 9, host: 'Word', dialogError: null });
    await context.exposeFunction('wordCall', () => []);
    const loaded: string[] = [];
    context.on('request', (request) => loaded.push(request.url()));
    const pane = await context.newPage();
    const signIn = pane.getByRole('button', { name: 'Sign in' });

    const start = performance.now();
    await pane.goto(`${BUILD_URL}/taskpane.html`, { waitUntil: 'commit' });
    await signIn.click({ trial: true });
    const paneAt = performance.now();
    const [form] = await Promise.all([context.waitForEvent('page'), signIn.click()]);
    await form.getByLabel('Email').fill('writer@axiome.local');
    await form.getByLabel('Password').fill('not-sent');
    await form.getByRole('button', { name: 'Sign in' }).click({ trial: true });
    const formAt = performance.now();

    // Bundled and hashed files, not the modules of a development server.
    // Bundles are read once more here, after the clock has stopped.
    const scripts = loaded.map((url) => new URL(url)).filter(({ origin, pathname }) => origin === new URL(BUILD_URL).origin && pathname.endsWith('.js'));
    expect(scripts.length).toBeGreaterThan(0);
    for (const { pathname } of scripts) expect(pathname).toMatch(/^\/assets\/[\w.-]+-[\w-]{8}\.js$/);
    for (const { href } of scripts) {
      const code = await (await context.request.get(href)).text();
      expect(code.includes('jsxDEV'), `${href} holds the development version of React`).toBe(false);
    }
    expect(loaded.filter((url) => url.includes('/@vite/') || url.includes('/src/'))).toEqual([]);
    return { pane: paneAt - start, form: formAt - start };
  } finally {
    await context.close();
  }
}

test.describe('AXI-3016 — load time of the pane', { tag: ['@SI-010', '@SI-091'] }, () => {
  test.skip(!BUILD_URL, 'no production build to load — set WORD_ADDIN_BUILD_URL to a served `vite build` of axiome-word-addin');

  test('NFR1 — the production build of the pane is ready to sign in within two seconds, every time, with an empty cache', async ({
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const times: LoadTime[] = [];
    for (let index = 0; index < MEASUREMENTS; index += 1) times.push(await measure(browser));

    const report = (['pane', 'form'] as const).map((part) => {
      const sorted = times.map((time) => Math.round(time[part])).sort((x, y) => x - y);
      return { part, median: sorted[Math.floor(sorted.length / 2)]!, worst: sorted.at(-1)!, all: times.map((time) => Math.round(time[part])) };
    });
    for (const { part, median, worst, all } of report) {
      const description = `${part}: median ${median} ms, worst ${worst} ms, in order ${all.join(', ')}`;
      testInfo.annotations.push({ type: 'load time', description });
      console.log(`NFR1 ${description}`);
    }

    for (const { part, worst } of report) expect(worst, `worst time until the ${part} can be used`).toBeLessThan(LIMIT_MS);
  });
});
