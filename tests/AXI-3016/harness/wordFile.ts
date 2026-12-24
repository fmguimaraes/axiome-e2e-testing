import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const DOCUMENT = 'word/document.xml';
const CONTROL = /<w:sdt>.*?<w:tag w:val="([^"]*)"\/>.*?<w:sdtContent>(.*?)<\/w:sdtContent>/gs;
const CUSTOM_XML = /^customXml\/item\d+\.xml$/;

/** A .docx held in memory, with the parts of it that Office.js lets an add-in read and change. */
export class WordFile {
  /** Word takes no text anywhere, as in a protected document. */
  isProtected = false;
  /** The end of these words, or the content control the cursor is in. */
  private cursor: { after: string } | { inTag: string } | null = null;

  private constructor(private parts: Record<string, Uint8Array>) {}

  static open(path: string): WordFile {
    return WordFile.of(readFileSync(path));
  }

  static of(bytes: Uint8Array): WordFile {
    return new WordFile(unzipSync(bytes));
  }

  /** What Word would write to disk now. */
  bytes(): Uint8Array {
    return zipSync(this.parts);
  }

  /** The same file saved under another name: a second, independent document. */
  copy(): WordFile {
    return WordFile.of(this.bytes());
  }

  customXml(): string[] {
    return this.customXmlPaths().map((path) => strFromU8(this.parts[path]!));
  }

  addCustomXml(xml: string): void {
    const taken = new Set(this.customXmlPaths());
    let number = 1;
    while (taken.has(`customXml/item${number}.xml`)) number += 1;
    this.parts[`customXml/item${number}.xml`] = strToU8(xml);
  }

  deleteCustomXml(xml: string): void {
    const path = this.customXmlPaths().find((each) => strFromU8(this.parts[each]!) === xml);
    if (path) delete this.parts[path];
  }

  putCursorAfter(words: string): void {
    this.cursor = { after: words };
  }

  putCursorIn(tag: string): void {
    this.cursor = { inTag: tag };
  }

  tagAtCursor(): string | null {
    return this.cursor && 'inTag' in this.cursor ? this.cursor.inTag : null;
  }

  assertEditable(): void {
    if (this.isProtected) throw new Error('The document is protected');
  }

  /** What Word writes for a text in a content control inside a sentence. */
  insertControl(tag: string, title: string, text: string): void {
    if (!this.cursor || !('after' in this.cursor)) throw new Error('Put the cursor behind some words first');
    const words = toXmlText(this.cursor.after);
    const run = new RegExp(`<w:r>(<w:rPr>(?:(?!</w:rPr>).)*</w:rPr>)?<w:t[^>]*>([^<]*${escapeRegExp(words)})([^<]*)</w:t></w:r>`, 's');
    const xml = this.documentXml();
    if (!run.test(xml)) throw new Error(`Not in one run of the document: ${this.cursor.after}`);
    this.parts[DOCUMENT] = strToU8(
      xml.replace(run, (_all, format = '', before: string, behind: string) => {
        const toRun = (content: string) => `<w:r>${format}<w:t xml:space="preserve">${content}</w:t></w:r>`;
        const names = `<w:alias w:val="${toXmlText(title)}"/><w:tag w:val="${tag}"/>`;
        const lines = text.split('\n').map((line) => toRun(toXmlText(line)));
        const content = lines.join('<w:r><w:br/></w:r>');
        return `${toRun(before)}<w:sdt><w:sdtPr>${names}</w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>${toRun(behind)}`;
      }),
    );
  }

  /** What the writer types behind these words. */
  type(after: string, words: string): void {
    const [known, longer] = [after, after + words].map((text) => toXmlText(text)) as [string, string];
    const xml = this.documentXml();
    if (!xml.includes(known)) throw new Error(`Not in one run of the document: ${after}`);
    this.parts[DOCUMENT] = strToU8(xml.replace(known, () => longer));
  }

  /** Puts another text in one copy of a content control, as Word does for the pane or the writer. */
  replaceInControl(tag: string, copy: number, text: string): void {
    let seen = 0;
    const xml = this.documentXml().replace(CONTROL, (control, itsTag: string, content: string) => {
      if (itsTag !== tag || (seen += 1) !== copy) return control;
      return control.replace(content, () => `<w:r><w:t xml:space="preserve">${toXmlText(text)}</w:t></w:r>`);
    });
    this.parts[DOCUMENT] = strToU8(xml);
  }

  /** The content controls of the document, with the text they hold now. */
  controls(): { tag: string; text: string }[] {
    const controls = this.documentXml().matchAll(CONTROL);
    return [...controls].map(([, tag, content]) => ({ tag: tag!, text: textOf(content!) }));
  }

  /** The document's paragraphs, as read. */
  paragraphs(): string[] {
    return this.documentXml().split('</w:p>').map(textOf).filter(Boolean);
  }

  private documentXml(): string {
    return strFromU8(this.parts[DOCUMENT]!);
  }

  private customXmlPaths(): string[] {
    return Object.keys(this.parts).filter((path) => CUSTOM_XML.test(path));
  }
}

const toXmlText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function textOf(xml: string): string {
  const texts = [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:br\/>/g)].map(([, text]) => text ?? '\n');
  return texts.join('').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}
