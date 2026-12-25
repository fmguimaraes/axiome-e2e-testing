import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { FrenchTexts } from './harness/french';
import { WordFile } from './harness/wordFile';
import { WordWindow } from './harness/wordWindow';

/**
 * AXI-3016 — NFR4: which error, refusal, offline and "nothing here" texts of the pane a test opens in
 * French. A new one in the catalogue fails this test until a test opens it, or until it is listed
 * here with the reason why none can. The other `reason.*` and the `meaning.*` texts say why a number is
 * a finding: they are results of a check that went well, not errors, so they are not listed. It proves that a test names the text; that test proves the rest.
 * Manual-e2e: `axiome-docs/manual-e2e/AXI-3016-Word-Add-In.md`.
 */
const FOLDER = fileURLToPath(new URL('.', import.meta.url));

const IS_ERROR_TEXT = [
  /^(problem|error|signedOut)\./,
  /^signIn\.(wrongCredentials|invalidRequest)$/,
  /^link\.(taken|unavailable)$/,
  /^picker\.\w+\.empty$/,
  /^search\.(nothing|noDelivery|noDecision|skipped\.\w+)$/,
  /^decision\.(noResults|unreadable|unknownPerson)$/,
  /^delivery\.status\./,
  /^(tags|origin)\.none$/,
  /^quote\.(unconfirmed|onlyZeros)$/,
  /^quotes\.(unread|outdated|noCopy|status\.\w+)$/,
  /^verify\.offline/,
  /^results\.nothing$/,
  /^findings\.(none|noneShown)$/,
  /^finding\.noSource$/,
  /^jump\.(not-found|failed|paragraph)$/,
  /^reason\.(unread_cell|unparsed_table|in_text_cell_unread|cited_table_missing)$/,
  /^accept\.required$/,
];

/** Opened in French by a test that names the text itself, not its key. */
const NAMED_BY_TEXT: Record<string, string> = {
  'problem.insert.tag-refused': 'AXI-3211-typed-tags.spec.ts',
};

/** Texts that no test can open, each with the reason. */
const NOT_OPENED: Record<string, string> = {};

test.describe('AXI-3016 — French texts, the list', { tag: ['@SI-010', '@SI-091'] }, () => {
  test('NFR4 — every error text of the pane is opened in French by a test, or has a reason why not', async ({ browser }) => {
    const word = await WordWindow.start(browser, WordFile.open(join(FOLDER, 'fixtures', 'report-draft-1.docx')), { language: 'fr-FR' });
    const french = await FrenchTexts.load(word.pane);
    await word.close();
    const specs = readdirSync(FOLDER).filter((name) => /^epic-french-(?!inventory).*\.spec\.ts$/.test(name));
    const written = specs.map((name) => readFileSync(join(FOLDER, name), 'utf8')).join('\n');
    const errors = french.keys.filter((key) => IS_ERROR_TEXT.some((each) => each.test(key)));
    expect(errors.length).toBeGreaterThan(70);

    // Three reasons are named without their first part, in one loop.
    const isOpened = (key: string) => written.includes(`'${key}'`) || (key.startsWith('reason.') && written.includes(`'${key.slice(7)}'`)) || key in NAMED_BY_TEXT;
    expect(errors.filter((key) => !isOpened(key))).toEqual(Object.keys(NOT_OPENED));
    for (const [key, spec] of Object.entries(NAMED_BY_TEXT)) {
      const start = french.of(key).replace(/\s+/g, ' ').split(' :')[0]!;
      expect(readFileSync(join(FOLDER, spec), 'utf8').replace(/\s+/g, ' '), key).toContain(start);
    }
  });
});
