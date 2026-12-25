import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, type Page } from '@playwright/test';
import { ADDIN_SRC } from './pane';
import { PANE_ORIGIN } from './wordWindow';

type Catalogue = Readonly<Record<string, string>>;
type Catalogues = Readonly<Record<'fr' | 'en', Catalogue>>;
type Values = Readonly<Record<string, string | number>>;

const PLACEHOLDER = /\{(\w+)\}/g;
/** French puts no-break spaces before its signs; a page may also break a line there. */
const oneSpaced = (text: string) => text.replace(/\s+/g, ' ').trim();
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The text with its values; a value that the test does not know can be anything on the line. */
function pattern(text: string, values: Values = {}, isWhole = false): RegExp {
  const parts = oneSpaced(text).split(PLACEHOLDER);
  const source = parts.map((part, index) => (index % 2 === 0 ? literal(part) : part in values ? literal(oneSpaced(`${values[part]}`)) : '.+?'));
  return new RegExp(isWhole ? `^${source.join('')}$` : source.join(''));
}

/**
 * NFR4: what the pane says in French, against its own catalogues (`src/i18n/fr.ts` and `en.ts` of
 * axiome-word-addin). They come from the checkout in ADDIN_SRC, which has to be the one that the served
 * pane is built from: a built pane does not serve its sources. Without ADDIN_SRC, the development
 * server that serves the pane gives them.
 */
export class FrenchTexts {
  /** English lines that would stand out: those that French says otherwise. */
  private readonly english: { key: string; line: RegExp }[];

  private constructor(
    private readonly fr: Catalogue,
    private readonly en: Catalogue,
  ) {
    const french = new Set(Object.values(fr).map(oneSpaced));
    this.english = Object.entries(en)
      .filter(([, text]) => !french.has(oneSpaced(text)) && /[a-z]{3}/i.test(text.replace(PLACEHOLDER, '')))
      .map(([key, text]) => ({ key, line: pattern(text, {}, true) }));
  }

  static async load(page: Page): Promise<FrenchTexts> {
    const { fr, en } = ADDIN_SRC ? await fromCheckout(ADDIN_SRC) : await fromServer(page);
    return new FrenchTexts(fr, en);
  }

  get keys(): string[] {
    return Object.keys(this.en);
  }

  /** The French text, for a button or a field to use. */
  of(key: string, values: Values = {}): string {
    expect(Object.keys(this.fr), 'a key of the catalogue').toContain(key);
    return this.fr[key]!.replace(PLACEHOLDER, (placeholder, name: string) => String(values[name] ?? placeholder));
  }

  /** The page shows this French text, not its English one, and no other line in English. */
  async areShown(page: Page, ...texts: (string | [key: string, values: Values])[]): Promise<void> {
    for (const text of texts) {
      const [key, values] = typeof text === 'string' ? [text, {}] : text;
      const [french, english] = [this.of(key), this.en[key]!];
      expect(oneSpaced(french), `${key} is translated`).not.toBe(oneSpaced(english));
      await expect.poll(async () => oneSpaced(await visibleText(page)), { message: `${key} in French`, timeout: 15_000 }).toMatch(pattern(french, values));
      expect(oneSpaced(await visibleText(page)), `${key} in English`).not.toMatch(pattern(english, values));
    }
    const lines = (await visibleText(page)).split('\n').map(oneSpaced);
    const left = this.english.flatMap(({ key, line }) => lines.filter((shown) => line.test(shown)).map((shown) => `${key}: ${shown}`));
    expect(left, 'lines in English').toEqual([]);
  }
}

const CATALOGUE_FILE = 'src/i18n/translate.ts';

async function fromCheckout(folder: string): Promise<Catalogues> {
  const { CATALOGUES } = (await import(pathToFileURL(join(folder, CATALOGUE_FILE)).href)) as { CATALOGUES: Catalogues };
  return CATALOGUES;
}

const fromServer = (page: Page): Promise<Catalogues> =>
  page.evaluate(async (url) => {
    const { CATALOGUES } = (await import(url)) as { CATALOGUES: Catalogues };
    return { fr: { ...CATALOGUES.fr }, en: { ...CATALOGUES.en } };
  }, `${PANE_ORIGIN}/${CATALOGUE_FILE}`);

/**
 * As a person sees it, one line for each block. `innerText` would not do: it holds the text of a
 * closed `<details>` too.
 */
const visibleText = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const lines: string[] = [];
    let last: Element | null = null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const parent = walker.currentNode.parentElement!;
      const option = parent.closest('option');
      // The choices of a closed list have no box of their own.
      if (!(option?.closest('select') ?? parent).checkVisibility({ visibilityProperty: true })) continue;
      let block: Element = option ?? parent;
      while (!option && block !== document.body && getComputedStyle(block).display.startsWith('inline')) block = block.parentElement!;
      const text = walker.currentNode.textContent ?? '';
      if (block === last) lines.push(lines.pop()! + text);
      else lines.push(text);
      last = block;
    }
    return lines.join('\n');
  });
