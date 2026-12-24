import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { PASSWORD } from '../../AXI-3009/harness/agents-local';
import { paragraphsOf, withParts } from './word-file';

/**
 * The real pane of the Word add-in against the real gateway. Only Word is a stand-in: `office.js` is
 * replaced by the add-in's own `FakeWord`, which searches and selects under Word's limits.
 */
export const { ADDIN_SRC } = process.env;
export const NO_ADDIN = 'set ADDIN_SRC to a checkout of axiome-word-addin with its dependencies installed; the gateway must admit https://localhost:3100 (CORS_ORIGINS)';
export const PANE = 'https://localhost:3100';
/** The address in the add-in's own `localhost` environment, and the one of the stack under test. */
const BUILT_FOR = 'http://localhost:3000';
export const TENANT = process.env.PANE_TENANT ?? BUILT_FOR;
const SERVED = 'http://localhost:3100';

/** Serves the pane as its own `localhost` environment. */
export async function servePane(): Promise<ChildProcess> {
  const server = spawn(process.execPath, [join(ADDIN_SRC!, 'node_modules/vite/bin/vite.js'), '--mode', 'localhost'], { cwd: ADDIN_SRC, stdio: 'ignore' });
  const answers = () => fetch(`${SERVED}/taskpane.html`).then(({ ok }) => ok, () => false);
  await expect.poll(answers, { timeout: 60_000 }).toBe(true);
  return server;
}

interface StandIn { word: { paragraphs: unknown; bytes: Uint8Array; selected: string | null; selectedParagraph: number | null; xmlParts: string[]; xmlFailure: number | null }; refused: string[] }

const OFFICE = `
const { FakeWord } = await import('${PANE}/src/test/fakeWord.ts');
const word = new FakeWord();
word.sliceSize = 65536;
const refused = [];
window.standIn = { word, refused };
/** Word of a document that is locked: what only reads or selects works, anything else is refused and written down. */
const locked = (object) => object === null || typeof object !== 'object' || object instanceof Promise ? object : new Proxy(object, {
  get(target, key) {
    if (typeof key === 'symbol' || key === 'then' || key in target) {
      const value = Reflect.get(target, key);
      return typeof value === 'function' && !Array.isArray(target) ? (...given) => locked(value.apply(target, given)) : locked(value);
    }
    if (Array.isArray(target)) return undefined;
    refused.push(String(key));
    return () => { throw new Error('AccessDenied: ' + String(key)); };
  },
  set(_target, key) { refused.push(String(key)); throw new Error('AccessDenied: ' + String(key)); },
});
const ui = {
  displayDialogAsync(url, _size, done) {
    const handlers = {};
    const opened = window.open(url);
    window.addEventListener('message', ({ data, origin, source }) => { if (source === opened) handlers.message?.({ message: data, origin }); });
    done({ status: 'succeeded', value: { addEventHandler: (type, handler) => { handlers[type] = handler; }, close: () => opened.close() } });
  },
  messageParent: (message, { targetOrigin }) => window.opener.postMessage(message, targetOrigin),
};
const { document, requirements } = word.office.context;
const { run } = word.word;
window.Word = { run: (work) => run((context) => work(locked(context))) };
window.Office = {
  HostType: { Word: 'Word' }, EventType: { DialogMessageReceived: 'message', DialogEventReceived: 'event' },
  AsyncResultStatus: { Succeeded: 'succeeded' }, FileType: { Compressed: 'compressed' },
  context: { displayLanguage: 'en-US', document, requirements, ui }, onReady: async () => ({ host: 'Word' }),
};`;

/** The served pages wait for the stand-in, know the stack under test, and send their behaviour events, which this environment leaves off. */
const prepared = (body: Buffer) => Buffer.from(body.toString().replace(/"analyticsEnabled": ?false/, '"analyticsEnabled":true').replaceAll(BUILT_FOR, TENANT));

async function route(context: BrowserContext): Promise<void> {
  // A page that the test answers itself counts as remote, and Chromium lets a remote page reach this computer only when allowed.
  await context.grantPermissions(['local-network-access'], { origin: PANE });
  await context.route('**/office.js', (asked) => asked.fulfill({ contentType: 'text/javascript', body: '' }));
  await context.route(`${PANE}/stand-in.js`, (asked) => asked.fulfill({ contentType: 'text/javascript', body: OFFICE }));
  await context.route(`${PANE}/**`, async (asked) => {
    const url = asked.request().url();
    if (url.endsWith('/stand-in.js')) return asked.fallback();
    const answer = await fetch(url.replace(PANE, SERVED));
    const type = answer.headers.get('content-type') ?? '';
    let body = Buffer.from(await answer.arrayBuffer());
    if (type.includes('javascript')) body = prepared(body);
    if (type.includes('html')) body = Buffer.from(body.toString().replace('<head>', '<head><script type="module" src="/stand-in.js"></script>'));
    return asked.fulfill({ status: answer.status, contentType: type, body });
  });
}

export class Pane {
  /** Every address the pane and its sign-in window asked for. */
  readonly asked: string[] = [];
  private document: Buffer = Buffer.alloc(0);
  private constructor(readonly page: Page) {}

  static async open(page: Page, document: Buffer): Promise<Pane> {
    const pane = new Pane(page);
    page.context().on('request', (request) => pane.asked.push(request.url()));
    await route(page.context());
    await page.setViewportSize({ width: 360, height: 900 });
    await page.goto(`${PANE}/taskpane.html`);
    await pane.write(document);
    return pane;
  }

  /** What the writer has on screen in Word from now on. */
  async write(document: Buffer): Promise<void> {
    this.document = document;
    await this.page.waitForFunction(() => 'standIn' in window);
    const file = withParts(document, await this.parts());
    await this.page.evaluate(({ paragraphs, bytes }) => {
      const { word } = (window as unknown as { standIn: StandIn }).standIn;
      Object.assign(word, { paragraphs, bytes: Uint8Array.from(atob(bytes), (each) => each.charCodeAt(0)) });
    }, { paragraphs: paragraphsOf(document), bytes: file.toString('base64') });
  }

  /** What the add-in keeps inside the document beside its text: the report it is tied to. */
  parts = (): Promise<string[]> => this.page.evaluate(() => (window as unknown as { standIn: StandIn }).standIn.word.xmlParts);
  /** From now on Word takes no such part either, as in a protected document. */
  protect = () => this.page.evaluate(() => void ((window as unknown as { standIn: StandIn }).standIn.word.xmlFailure = 5001));

  inWord = () => this.page.evaluate(() => {
    const { paragraphs, selected } = (window as unknown as { standIn: StandIn }).standIn.word;
    return { paragraphs, selected };
  });
  /** The paragraph that is selected in Word, counted from the start of the document. */
  selectedParagraph = () => this.page.evaluate(() => (window as unknown as { standIn: StandIn }).standIn.word.selectedParagraph);
  /** What the pane tried to change in the document. */
  refused = () => this.page.evaluate(() => (window as unknown as { standIn: StandIn }).standIn.refused);

  /** Through the add-in's own sign-in window. */
  async signIn(who: string, password = PASSWORD): Promise<Page> {
    const [dialog] = await Promise.all([this.page.waitForEvent('popup'), this.page.getByRole('button', { name: 'Sign in' }).click()]);
    await dialog.getByLabel('Email').fill(`${who}@agents.local`);
    await dialog.getByLabel('Password').fill(password);
    await dialog.getByRole('button', { name: 'Sign in' }).click();
    return dialog;
  }

  async choose(label: string, option: string | RegExp): Promise<void> {
    const list = this.page.getByLabel(label);
    const wanted = list.locator('option').filter({ hasText: option });
    await expect(wanted).toHaveCount(1);
    await list.selectOption(await wanted.getAttribute('value'));
  }

  /** Makes the open document the report of that report space (AXI-3206): only then are its table deliveries offered. */
  async tieTo(project: string, reportSpace: string): Promise<void> {
    await this.choose('Project', project);
    await this.choose('Study report space', reportSpace);
    await this.page.getByRole('button', { name: 'Tie this document to this report' }).click();
    await expect(this.page.getByText(`This document is the report ${reportSpace}, project ${project}.`)).toBeVisible();
    // The file that Word gives from now on holds the tie, without which the server refuses it.
    await this.write(this.document);
  }

  async verify(name = 'Verify', limit = 120_000): Promise<void> {
    await this.page.getByRole('button', { name, exact: true }).first().click();
    await expect(this.page.getByRole('button', { name: 'Re-check', exact: true }).first()).toBeEnabled({ timeout: limit });
  }

  results = (): Locator => this.page.getByRole('region', { name: 'Results' });
  findings = (): Locator => this.page.getByRole('region', { name: 'Findings' }).locator('li');
  finding = (number: string): Locator => this.findings().filter({ has: this.page.getByText(number, { exact: true }) }).first();

  /** Opens the finding, and answers with what Word has selected then. */
  async click(finding: Locator): Promise<string | null> {
    await finding.locator('button[aria-expanded]').click();
    await expect(finding.getByText('Selected in the document.')).toBeVisible();
    return (await this.inWord()).selected;
  }
}
