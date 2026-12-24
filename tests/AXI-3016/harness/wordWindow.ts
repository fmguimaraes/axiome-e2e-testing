import type { Browser, BrowserContext, Page } from '@playwright/test';
import { fakeOffice, type WordVersion } from './fakeOffice';
import type { Person, Study } from './study';
import type { WordFile } from './wordFile';

/** Where the add-in is served: `npm run dev` in axiome-word-addin. */
export const PANE_ORIGIN = process.env.WORD_ADDIN_URL?.trim() || 'https://localhost:3100';

/** What a person reads and clicks in the pane, by the language of Word. */
const LABELS = {
  en: {
    ...{ signIn: 'Sign in', email: 'Email', password: 'Password', signedInAs: 'Signed in as ' },
    ...{ project: 'Project', report: 'Study report space', tie: 'Tie this document to this report' },
    ...{ delivery: 'Table delivery', verify: 'Verify', again: 'Re-check' },
  },
  fr: {
    ...{ signIn: 'Se connecter', email: 'E-mail', password: 'Mot de passe', signedInAs: 'Connecté : ' },
    ...{ project: 'Projet', report: 'Espace de rapport d’étude', tie: 'Lier ce document à ce rapport' },
    ...{ delivery: 'Livraison de tables', verify: 'Vérifier', again: 'Revérifier' },
  },
};

/** One behaviour event, as it left the pane. */
export interface SentEvent {
  event: string;
  props: Record<string, unknown>;
}

/** The browser gives no body of requests that outlive the page (`keepalive`), so it is kept as it leaves. */
function recordEvents(): void {
  const page = window as unknown as { recordEvents(body: string, status: number): void };
  const send = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const answer = await send(input, init);
    if (String(input).endsWith('/events')) page.recordEvents(String(init?.body), answer.status);
    return answer;
  };
}

/** One Word with one document open and the Axiome pane beside it. */
export class WordWindow {
  private dialog: Page | null = null;
  /** The last verification the pane showed. */
  runId: string | null = null;
  /** What the pane selected last in the document. */
  selected: string | null = null;
  /** Which of the document's content controls the pane selected last, from 0. */
  selectedControl: number | null = null;
  /** What the pane sent as behaviour events, and what the server answered. */
  readonly events: SentEvent[] = [];
  readonly eventAnswers = new Set<number>();

  private constructor(
    private readonly context: BrowserContext,
    readonly pane: Page,
    readonly file: WordFile,
    private readonly labels: (typeof LABELS)['en'],
  ) {}

  /** Opens the document and signs in through the add-in's own window. */
  static async open(browser: Browser, file: WordFile, person: Person, version: Partial<WordVersion> = {}): Promise<WordWindow> {
    const { language, wordApi } = { language: 'en-US', wordApi: 9, ...version };
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 350, height: 900 } });
    await context.route('**/office.js', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: `(${fakeOffice.toString()})(${JSON.stringify({ language, wordApi })});` }),
    );
    await context.addInitScript(recordEvents);
    const word = new WordWindow(context, await context.newPage(), file, LABELS[language.startsWith('fr') ? 'fr' : 'en']);
    await context.exposeFunction('recordEvents', (body: string, status: number) => {
      word.events.push(...(JSON.parse(body) as { events: SentEvent[] }).events);
      word.eventAnswers.add(status);
    });
    await context.exposeFunction('wordCall', (name: string, ...args: string[]) => word.answer(name, args));
    await word.pane.goto(`${PANE_ORIGIN}/taskpane.html`);
    await word.signIn(person);
    return word;
  }

  /** Makes the open document the report of that report space. */
  async tieTo({ projectName }: Study, report: string): Promise<void> {
    await this.pane.getByRole('combobox', { name: this.labels.project, exact: true }).selectOption({ label: projectName });
    await this.pane.getByLabel(this.labels.report).selectOption({ label: report });
    await this.pane.getByRole('button', { name: this.labels.tie }).click();
  }

  /** Checks the document as it is now against the newest delivery, and waits for the results. */
  async verify(): Promise<void> {
    const delivery = this.pane.getByLabel(this.labels.delivery);
    if (!(await delivery.inputValue())) await delivery.selectOption({ index: 1 });
    const [answer] = await Promise.all([
      this.pane.waitForResponse((response) => /\/verification-runs\/[^/]+\/quote-check$/.test(response.url())),
      this.pane.getByRole('button', { name: new RegExp(`^(${this.labels.verify}|${this.labels.again})$`) }).first().click(),
    ]);
    this.runId = answer.url().split('/').at(-2)!;
    await this.pane.getByRole('button', { name: this.labels.again }).first().waitFor();
  }

  /** The writer types behind these words, and Word tells the pane. */
  async type(after: string, words: string): Promise<void> {
    this.file.type(after, words);
    await this.pane.evaluate(() => (window as unknown as { tellTyping(): void }).tellTyping());
  }

  close(): Promise<void> {
    return this.context.close();
  }

  async signIn({ email, password }: Person): Promise<void> {
    const opened = this.context.waitForEvent('page');
    await this.pane.getByRole('button', { name: this.labels.signIn }).click();
    this.dialog = await opened;
    await this.dialog.getByLabel(this.labels.email).fill(email);
    await this.dialog.getByLabel(this.labels.password).fill(password);
    await this.dialog.getByRole('button', { name: this.labels.signIn }).click();
    await this.pane.getByText(`${this.labels.signedInAs}${email}`).waitFor();
  }

  /** What Word does when the pane, or its sign-in window, calls it. */
  private answer(name: string, args: string[]): unknown {
    const calls: Record<string, () => unknown> = {
      file: () => [...this.file.bytes()],
      findXml: () => this.file.customXml().filter((xml) => xml.includes(`"${args[0]}"`)),
      addXml: () => this.file.addCustomXml(args[0]!),
      deleteXml: () => this.file.deleteCustomXml(args[0]!),
      assertEditable: () => this.file.assertEditable(),
      insertControl: () => this.file.insertControl(args[0]!, args[1]!, args[2]!),
      replaceInControl: () => this.file.replaceInControlById(Number(args[0]), args[1]!),
      controls: () => ({ controls: this.file.controls(), ids: this.file.controlIds(), around: this.file.textAround() }),
      selectControl: () => void (this.selectedControl = Number(args[0])),
      paragraphs: () => this.file.paragraphs(),
      select: () => void (this.selected = args[0]!),
      takeOut: () => this.file.takeOut(Number(args[0]), Number(args[1]), args[2]!),
      tagAtCursor: () => this.file.tagAtCursor(),
      closeDialog: () => void this.dialog?.close(),
      messageParent: () => this.tellPane({ message: args[0], origin: args[1] }),
    };
    return calls[name]!();
  }

  private async tellPane(event: object): Promise<void> {
    await this.pane.evaluate(
      (received) => (window as unknown as { receiveDialogMessage(e: object): void }).receiveDialogMessage(received),
      event,
    );
  }
}
