import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Locator, Page } from '@playwright/test';
import type { WordVersion } from './fakeOffice';
import { FrenchTexts } from './french';
import { createReport, deliverTables, type Person, type Study } from './study';
import { WordFile } from './wordFile';
import { WordWindow } from './wordWindow';

const FIXTURES = fileURLToPath(new URL('../fixtures', import.meta.url));
export const fixture = (name: string): string => join(FIXTURES, name);

/** A sentence of the report under test, and the value that the search finds in each delivery. */
export const SENTENCE = 'A total of 244 patients were randomised, 124 to the Axiomab 100 mg arm and 120 to the placebo arm.';
export const [OLD, NEW] = ['45 (36.3)', '46 (37.1)'];

/** A Word in French with the pane open and somebody signed in. */
export class FrenchWord {
  private constructor(
    readonly word: WordWindow,
    readonly french: FrenchTexts,
  ) {}

  static async open(browser: Browser, person: Person, file?: WordFile, version: Partial<WordVersion> = {}): Promise<FrenchWord> {
    const report = file ?? WordFile.open(fixture('report-draft-1.docx'));
    const word = await WordWindow.open(browser, report, person, { language: 'fr-FR', ...version });
    return new FrenchWord(word, await FrenchTexts.load(word.pane));
  }

  /** The same, for a document of a new report with these table deliveries. */
  static async tied(browser: Browser, study: Study, name: string, deliveries: string[] = ['tables-delivery-1.zip'], version: Partial<WordVersion> = {}) {
    const root = await createReport(study, name);
    const deliveryIds: string[] = [];
    for (const tables of deliveries) deliveryIds.push(await deliverTables(study, root, fixture(tables)));
    const opened = await FrenchWord.open(browser, study.writer, undefined, version);
    await opened.word.tieTo(study, name);
    await opened.pane.getByRole('searchbox').waitFor();
    return { opened, root, deliveryIds };
  }

  get pane(): Page {
    return this.word.pane;
  }

  shows(...texts: Parameters<FrenchTexts['areShown']> extends [Page, ...infer Texts] ? Texts : never): Promise<void> {
    return this.french.areShown(this.pane, ...texts);
  }

  button(key: string, values: Record<string, string | number> = {}): Locator {
    return this.pane.getByRole('button', { name: this.french.of(key, values), exact: true });
  }

  select(key: string): Locator {
    return this.pane.getByRole('combobox', { name: this.french.of(key), exact: true });
  }

  async search(words: string): Promise<void> {
    await this.pane.getByRole('searchbox').fill(words);
    await this.button('search.action').click();
  }

  /** The table value, inserted behind the sentence. */
  async insertValue(text = OLD): Promise<string> {
    await this.search('acr50 axiomab');
    this.word.file.putCursorAfter(SENTENCE);
    await this.button('quote.insert', { value: text }).click();
    await this.shows(['quote.inserted', { text }]);
    return this.word.file.controls().find((control) => control.text === text)!.tag;
  }

  /** The pane as after closing and opening it: it knows the new deliveries. */
  async reopen(person: Person): Promise<void> {
    await this.pane.reload();
    await this.word.signIn(person);
    await this.pane.getByRole('searchbox').waitFor();
  }
}
