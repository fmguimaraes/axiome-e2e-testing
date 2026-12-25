import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page, type Route } from '@playwright/test';
import { FrenchTexts } from './harness/french';
import type { WordVersion } from './harness/fakeOffice';
import { ApiCaller, createStudy, type Study } from './harness/study';
import { WordFile } from './harness/wordFile';
import { PANE_ORIGIN, serveOffice, WordWindow } from './harness/wordWindow';

/**
 * AXI-3016 — NFR4, first part: what the pane says in French when it cannot start or nobody can sign
 * in. Every text is compared with the add-in's own catalogue (`harness/french.ts`). The situation is
 * the real one, unless a comment says that the server's answer is made up.
 *
 * Set-up: as `AXI-3206-document-link.spec.ts`. Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const REPORT = join(fileURLToPath(new URL('./fixtures', import.meta.url)), 'report-draft-1.docx');
const FRENCH = 'fr-FR';
const IS_API = /\/api\/v1\//;

test.describe('AXI-3016 — French texts of start and sign-in', { tag: ['@SI-010', '@SI-091'] }, () => {
  test.describe.configure({ mode: 'default' });
  let study: Study;
  const windows: WordWindow[] = [];

  test.beforeAll(async () => {
    study = await createStudy();
  });
  test.afterEach(async () => {
    for (const word of windows.splice(0)) await word.close();
  });

  const start = async (browser: Browser, version: Partial<WordVersion> = {}) => {
    const word = await WordWindow.start(browser, WordFile.open(REPORT), { language: FRENCH, ...version });
    windows.push(word);
    return { word, pane: word.pane, french: await FrenchTexts.load(word.pane) };
  };
  /** A page of the add-in outside Word: its language is then the browser's. */
  const openAlone = async (browser: Browser, path: string, prepare: (page: Page) => Promise<void> = async () => undefined) => {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: FRENCH });
    const page = await context.newPage();
    await prepare(page);
    await page.goto(`${PANE_ORIGIN}${path}`);
    return page;
  };
  /** The request reaches the real server with a token that it refuses, as after the token's time is over. */
  const refuseToken = (route: Route) => route.continue({ headers: { ...route.request().headers(), authorization: 'Bearer no-longer-valid' } });

  test('NFR4 EC1 — without Microsoft’s library, outside Word and in an old Word, the pane says why in French', async ({ browser }) => {
    const blocked = await openAlone(browser, '/taskpane.html', async (page) => {
      await page.route('**/office.js', (route) => route.abort('blockedbyclient'));
    });
    await (await FrenchTexts.load(blocked)).areShown(blocked, 'problem.office-unavailable');
    await blocked.context().close();

    const excel = await start(browser, { host: 'Excel' });
    await excel.french.areShown(excel.pane, 'problem.not-word');
    const old = await start(browser, { wordApi: 2 });
    await old.french.areShown(old.pane, 'problem.word-too-old');
  });

  test('NFR4 AC1 — a sign-in window that is blocked, does not open or answers from elsewhere is explained in French', async ({ browser }) => {
    // 12009: the person refused Word's question; 12007: a window is open already.
    for (const [dialogError, key] of [[12009, 'signedOut.blocked'], [12007, 'signedOut.window-failed']] as const) {
      const { pane, french } = await start(browser, { dialogError });
      await pane.getByRole('button', { name: french.of('signIn.action') }).click();
      await french.areShown(pane, key);
    }

    const { word, pane, french } = await start(browser);
    word.dialogOrigin = 'https://elsewhere.example.com';
    await word.fillSignIn(study.writer);
    await french.areShown(pane, 'signedOut.untrusted');
    word.dialogOrigin = null;
    await word.signIn(study.writer);
  });

  test('NFR4 AC1 — a wrong password, and a sign-in window opened by itself, are answered in French', async ({ browser }) => {
    const { word, french } = await start(browser);
    const dialog = await word.fillSignIn({ ...study.writer, password: 'Not-the-password-1!' });
    await french.areShown(dialog, 'signIn.wrongCredentials');

    // Microsoft's script starts here outside Office; its stand-in does too, and says another language than the browser.
    const alone = await openAlone(browser, '/dialog.html', (page) =>
      serveOffice(page.context(), { language: 'en-US', wordApi: 9, host: '', dialogError: null }),
    );
    await french.areShown(alone, 'signIn.invalidRequest');
    await alone.context().close();
  });

  test('NFR4 EC4 — a server that cannot be reached, at the form and right after it, is explained in French', async ({ browser }) => {
    const { word, pane, french } = await start(browser);
    await pane.context().route(IS_API, (route) => route.abort('connectionrefused'));
    const dialog = await word.fillSignIn(study.writer);
    await french.areShown(dialog, 'error.network');
    await pane.context().unroute(IS_API);

    // The sign-in reaches Axiome, and the pane's own first question does not.
    await pane.context().route('**/api/v1/auth/me', (route) => route.abort('connectionrefused'));
    await dialog.getByRole('button', { name: french.of('signIn.action') }).click();
    await french.areShown(pane, 'error.network');
  });

  test('NFR4 — a refused sign-in and a session that ended are said in French', async ({ browser }) => {
    const { word, pane, french } = await start(browser);
    const context = pane.context();
    await context.route('**/api/v1/auth/me', refuseToken);
    await word.fillSignIn(study.writer);
    await french.areShown(pane, 'error.unauthorized');
    await context.unroute('**/api/v1/auth/me');

    await word.signIn(study.writer);
    await expect(pane.getByRole('combobox', { name: french.of('picker.project'), exact: true })).toBeEnabled();
    // Signing out elsewhere ends every session of the person: the server gives this pane no new token.
    await (await ApiCaller.signIn(study.writer)).expectOk('POST', '/auth/logout');
    await context.route(/\/api\/v1\/projects/, refuseToken);
    await pane.getByRole('combobox', { name: french.of('picker.project'), exact: true }).selectOption({ label: study.projectName });
    await french.areShown(pane, 'signedOut.expired');
  });

  test('NFR4 — a fault of the server, and an answer the pane does not know, are said in French', async ({ browser }) => {
    const { word, pane, french } = await start(browser);
    // Made-up answers: a sound server gives neither.
    const answers = [
      ['error.server', { status: 500, json: { statusCode: 500, message: 'Internal server error' } }],
      ['error.unexpected', { status: 200, contentType: 'text/html', body: '<html>A proxy says hello</html>' }],
    ] as const;
    for (const [key, answer] of answers) {
      await pane.context().route('**/api/v1/auth/login', (route) => route.fulfill(answer));
      const dialog = await word.fillSignIn(study.writer);
      await french.areShown(dialog, key);
      await dialog.close();
      await pane.context().unroute('**/api/v1/auth/login');
      await pane.reload();
    }
  });
});
