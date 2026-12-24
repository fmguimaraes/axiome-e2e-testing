import { expect } from '@playwright/test';
import { unzip, zipOf } from '../../AXI-3013/harness/zip';

export const DOCUMENT = 'word/document.xml';
export interface WordParagraph { text: string; reviewed: string; isInTable: boolean }

const plain = (xml: string) => xml.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const textOf = (xml: string, tag: RegExp) => plain([...xml.matchAll(tag)].map(([, text]) => text).join(''));

/** The paragraphs as Word shows them: `text` keeps what a tracked change strikes out, `reviewed` has every change accepted. */
export function paragraphsOf(file: Buffer): WordParagraph[] {
  let depth = 0;
  const found: WordParagraph[] = [];
  for (const [part] of unzip(file)[DOCUMENT].toString().matchAll(/<w:tbl>|<\/w:tbl>|<w:p[ >].*?<\/w:p>/gs)) {
    if (part.startsWith('<w:p')) found.push({ text: textOf(part, /<w:(?:t|delText)(?: [^>]*)?>([^<]*)</g), reviewed: textOf(part, /<w:t(?: [^>]*)?>([^<]*)</g), isInTable: depth > 0 });
    else depth += part === '<w:tbl>' ? 1 : -1;
  }
  return found;
}

/** The Word file with some of its markup worded differently. */
export function edited(file: Buffer, ...changes: Array<[before: string, after: string]>): Buffer {
  const files = unzip(file);
  const text = changes.reduce((given, [before, after]) => {
    expect(given, before).toContain(before);
    return given.replace(before, () => after);
  }, files[DOCUMENT].toString());
  return zipOf({ ...files, [DOCUMENT]: Buffer.from(text) });
}

const run = (tag: string, text: string) => `<w:r><w:${tag} xml:space="preserve">${text}</w:${tag}></w:r>`;
const by = 'w:id="901" w:author="Writer" w:date="2026-12-24T08:00:00Z"';
/** Markup that ends a run's text, holds a tracked replacement, and starts the text again. */
export const trackedChange = (before: string, after: string) =>
  `</w:t></w:r><w:del ${by}>${run('delText', before)}</w:del><w:ins ${by}>${run('t', after)}</w:ins><w:r><w:t xml:space="preserve">`;

/** The file as Word saves it, with these parts of an add-in in it. */
export function withParts(file: Buffer, parts: string[]): Buffer {
  if (parts.length === 0) return file;
  return zipOf({ ...unzip(file), ...Object.fromEntries(parts.map((xml, index) => [`customXml/item${index + 1}.xml`, Buffer.from(xml)])) });
}

/** The same text with Word's "read only" protection switched on. */
export function protectedCopy(file: Buffer): Buffer {
  const files = unzip(file);
  const added = (part: string, end: string, more: string) => {
    const text = files[part].toString();
    expect(text, part).toContain(end);
    return Buffer.from(text.replace(end, () => more + end));
  };
  const schema = 'http://schemas.openxmlformats.org';
  const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="${schema}/wordprocessingml/2006/main"><w:documentProtection w:edit="readOnly" w:enforcement="1"/></w:settings>`;
  const relation = `<Relationship Id="rIdSettings" Type="${schema}/officeDocument/2006/relationships/settings" Target="settings.xml"/>`;
  const type = '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>';
  return zipOf({
    ...files, 'word/settings.xml': Buffer.from(settings),
    'word/_rels/document.xml.rels': added('word/_rels/document.xml.rels', '</Relationships>', relation),
    '[Content_Types].xml': added('[Content_Types].xml', '</Types>', type),
  });
}
