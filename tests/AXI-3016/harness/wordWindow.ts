import type { Browser, BrowserContext, Page } from '@playwright/test';
import { fakeOffice } from './fakeOffice';
import type { Person, Study } from './study';
import type { WordFile } from './wordFile';

/** Where the add-in is served: `npm run dev` in axiome-word-addin. */
export const PANE_ORIGIN = process.env.WORD_ADDIN_URL?.trim() || 'https://localhost:3100';

/** One Word with one document open and the Axiome pane beside it. */
export class WordWindow {
  private dialog: Page | null = null;

  private constructor(
    private readonly context: BrowserContext,
    readonly pane: Page,
    readonly file: WordFile,
  ) {}

  /** Opens the document and signs in through the add-in's own window. */
  static async open(browser: Browser, file: WordFile, person: Person): Promise<WordWindow> {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 350, height: 900 } });
    await context.route('**/office.js', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: `(${fakeOffice.toString()})();` }),
    );
    const word = new WordWindow(context, await context.newPage(), file);
    await context.exposeFunction('wordCall', (name: string, ...args: string[]) => word.answer(name, args));
    await word.pane.goto(`${PANE_ORIGIN}/taskpane.html`);
    await word.signIn(person);
    return word;
  }

  /** Makes the open document the report of that report space. */
  async tieTo({ projectName }: Study, report: string): Promise<void> {
    await this.pane.getByLabel('Project').selectOption({ label: projectName });
    await this.pane.getByLabel('Study report space').selectOption({ label: report });
    await this.pane.getByRole('button', { name: 'Tie this document to this report' }).click();
  }

  close(): Promise<void> {
    return this.context.close();
  }

  private async signIn({ email, password }: Person): Promise<void> {
    const opened = this.context.waitForEvent('page');
    await this.pane.getByRole('button', { name: 'Sign in' }).click();
    this.dialog = await opened;
    await this.dialog.getByLabel('Email').fill(email);
    await this.dialog.getByLabel('Password').fill(password);
    await this.dialog.getByRole('button', { name: 'Sign in' }).click();
    await this.pane.getByText(`Signed in as ${email}`).waitFor();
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
