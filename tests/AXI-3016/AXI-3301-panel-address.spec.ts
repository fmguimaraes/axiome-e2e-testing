import { expect, test, type Browser, type BrowserContext, type Frame, type Page } from '@playwright/test';
import { serveOffice } from './harness/wordWindow';

/**
 * AXI-3301 — AC14, AC3: the pane on the platform's own address. The image of its production build behind Caddy, with the file
 * that a server gets (axiome-infra), over HTTPS. Word on the web is a page of the test at one of Microsoft's addresses: the browser takes it for
 * that address, and it is the browser that allows or refuses a frame, by what Caddy answers.
 *
 * What this does not prove: that Word on the web shows the pane from one of the addresses in the list. Microsoft
 * does not publish which it uses, so that needs Word on the web itself.
 *
 * Set-up: WORD_PANEL_ADDRESS, by the part `word-address` of `agents-local-whole-run.sh` (axiome-infra).
 * Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const ADDRESS = process.env.WORD_PANEL_ADDRESS?.trim().replace(/\/$/, '') ?? '';
const PANE = '/word-panel/taskpane.html';
const PERSON = { email: process.env.E2E_ADMIN_EMAIL ?? '', password: process.env.E2E_ADMIN_PASSWORD ?? '' };
const ALLOWED = [
  'https://word-edit.officeapps.live.com',
  'https://word.cloud.microsoft',
  'https://www.office.com',
  'https://customer.sharepoint.com',
];

async function browserAt(browser: Browser, hosts: string[]): Promise<BrowserContext> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: 'en-US' });
  await serveOffice(context, { language: 'en-US', wordApi: 9, host: 'Word', dialogError: null });
  for (const host of hosts) {
    // A page that the test answers counts as remote, and may reach this computer only when allowed.
    await context.grantPermissions(['local-network-access'], { origin: host });
    await context.route(`${host}/**`, (route) => {
      const framed = new URL(route.request().url()).searchParams.get('frame') ?? '';
      return route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>Host</title><iframe src="${framed}" width="350" height="800"></iframe>` });
    });
  }
  return context;
}

/**
 * Shows an address in a frame of a page of that host, and gives the frame once the browser has decided. Refused means that the
 * browser put its own error page there because of the answer: an address that cannot be reached is a failure of the test.
 */
async function framed(page: Page, host: string, address: string): Promise<{ frame: Frame; refused: boolean }> {
  const ended = Promise.race([
    page.waitForEvent('response', (response) => response.url() === address).then(() => 'answered'),
    page.waitForEvent('requestfailed', (request) => request.url() === address).then((request) => request.failure()?.errorText ?? ''),
  ]);
  await page.goto(`${host}/?frame=${encodeURIComponent(address)}`);
  expect(await ended, `${address} in a frame of ${host}`).toMatch(/^answered$|ERR_BLOCKED_BY_RESPONSE/);
  const frame = page.frames()[1]!;
  await expect.poll(() => frame.url(), { message: `${address} in a frame of ${host}` }).toMatch(/^(https|chrome-error):/);
  return { frame, refused: !frame.url().startsWith('https:') };
}

test.describe('AXI-3301 — the pane on the platform’s own address', { tag: ['@SI-041', '@SI-091'] }, () => {
  test.skip(!ADDRESS, 'needs the pane’s image behind the server’s Caddy: only the part `word-address` of the whole run starts it');

  test('AC14 — a page at any of Microsoft’s addresses shows the pane, and a person signs in from there to this platform', async ({ browser }) => {
    const context = await browserAt(browser, ALLOWED);
    try {
      const page = await context.newPage();
      let pane!: Frame;
      let dialog: Page | undefined;
      await context.exposeFunction('wordCall', async (name: string, message: string, origin: string) => {
        if (name === 'closeDialog') await dialog?.close();
        if (name !== 'messageParent') return [];
        await pane.evaluate((event) => (window as unknown as { receiveDialogMessage(e: object): void }).receiveDialogMessage(event), { message, origin });
      });
      for (const host of ALLOWED) {
        const shown = await framed(page, host, ADDRESS + PANE);
        expect(shown.refused, host).toBe(false);
        pane = shown.frame;
        await expect(pane.getByRole('button', { name: 'Sign in' })).toBeVisible();
      }

      const asked: string[] = [];
      context.on('request', (request) => request.url().includes('/api/') && asked.push(new URL(request.url()).origin));
      const opened = context.waitForEvent('page');
      await pane.getByRole('button', { name: 'Sign in' }).click();
      dialog = await opened;
      expect(new URL(dialog.url()).origin + new URL(dialog.url()).pathname).toBe(`${ADDRESS}/word-panel/dialog.html`);
      await dialog.getByLabel('Email').fill(PERSON.email);
      await dialog.getByLabel('Password').fill(PERSON.password);
      await dialog.getByRole('button', { name: 'Sign in' }).click();
      await expect(pane.getByText(`Signed in as ${PERSON.email}`)).toBeVisible();
      expect([...new Set(asked)]).toEqual([ADDRESS]);
    } finally {
      await context.close();
    }
  });

  test('AC14 AC3 — nobody shows the application, or the page that asks for the password, in a frame', async ({ browser }) => {
    const [host] = ALLOWED as [string];
    const context = await browserAt(browser, ALLOWED);
    try {
      const page = await context.newPage();
      await context.exposeFunction('wordCall', () => []);
      // The same page shows the pane, so what follows is refused for what it is.
      expect((await framed(page, host, ADDRESS + PANE)).refused).toBe(false);
      for (const path of ['/', '/login', '/word-panel/dialog.html', '/taskpane.html']) {
        expect((await framed(page, host, ADDRESS + path)).refused, path).toBe(true);
      }
      for (const other of ALLOWED) expect((await framed(page, other, `${ADDRESS}/login`)).refused, other).toBe(true);
      await page.goto(`${ADDRESS}/login`);
      await expect(page.locator('input[type="password"]')).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('AC14 — an address that is not Microsoft’s does not show the pane, also when it looks like one', async ({ browser }) => {
    const foreign = ['https://other.example', 'https://officeapps.live.com.other.example', 'https://notoffice.com'];
    const context = await browserAt(browser, foreign);
    try {
      const page = await context.newPage();
      await context.exposeFunction('wordCall', () => []);
      for (const host of foreign) expect((await framed(page, host, ADDRESS + PANE)).refused, host).toBe(true);
    } finally {
      await context.close();
    }
  });
});
