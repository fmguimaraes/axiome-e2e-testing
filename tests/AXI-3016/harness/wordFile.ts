import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const DOCUMENT = 'word/document.xml';
const CONTROL = /<w:sdt>.*?<w:tag w:val="([^"]*)"\/>.*?<w:sdtContent>(.*?)<\/w:sdtContent><\/w:sdt>/gs;
const CONTROL_ID = /<w:id w:val="(\d+)"\/><\/w:sdtPr>/g;
const CUSTOM_XML = /^customXml\/item\d+\.xml$/;

/** Stands where a tag was taken out, until the text that replaces it goes in. */
const GAP = '\ue000';

/** A .docx held in memory, with the parts of it that Office.js lets an add-in read and change. */
export class WordFile {
  /** Word takes no text anywhere, as in a protected document. */
  isProtected = false;
  /** The number of the newest content control: as in Word, each new or pasted one gets its own. */
  private lastId = 100;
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

  /** The tag of the control that holds these words, if one does. */
  tagAround(words: string): string | null {
    return this.controls().find(({ text }) => text.includes(words))?.tag ?? null;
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
        const names = `<w:alias w:val="${toXmlText(title)}"/><w:tag w:val="${tag}"/><w:id w:val="${(this.lastId += 1)}"/>`;
        const lines = text.split('\n').map((line) => toRun(toXmlText(line)));
        const content = lines.join('<w:r><w:br/></w:r>');
        return `${toRun(before.replace(GAP, ''))}<w:sdt><w:sdtPr>${names}</w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>${toRun(behind)}`;
      }),
    );
  }

  /** Takes a text out of a paragraph (as `paragraphs` counts them); the cursor is where it was. */
  takeOut(paragraph: number, copy: number, text: string): void {
    let [seen, copies] = [-1, 0];
    const parts = this.documentXml().split('</w:p>').map((xml) => {
      if (textOf(xml) === '' || (seen += 1) !== paragraph) return xml;
      return xml.replaceAll(toXmlText(text), (words) => ((copies += 1) === copy ? GAP : words));
    });
    if (copies < copy) throw new Error(`Not in one run of the document: ${text}`);
    this.parts[DOCUMENT] = strToU8(parts.join('</w:p>'));
    this.cursor = { after: GAP };
  }

  /** What the writer types behind these words. */
  type(after: string, words: string): void {
    const [known, longer] = [after, after + words].map((text) => toXmlText(text)) as [string, string];
    const xml = this.documentXml();
    if (!xml.includes(known)) throw new Error(`Not in one run of the document: ${after}`);
    this.parts[DOCUMENT] = strToU8(xml.replace(known, () => longer));
  }

  /** What the writer types right behind the first content control. */
  typeBehindControl(words: string): void {
    const run = `</w:sdt><w:r><w:t xml:space="preserve">${toXmlText(words)}</w:t></w:r>`;
    this.parts[DOCUMENT] = strToU8(this.documentXml().replace('</w:sdt>', () => run));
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

  /** The writer writes other words in place of these, which stand in one run of the text. */
  edit(words: string, others: string): void {
    const xml = this.documentXml();
    if (xml.split(words).length !== 2) throw new Error(`Not once in the document: ${words}`);
    this.parts[DOCUMENT] = strToU8(xml.replace(words, () => others));
  }

  /** The writer deletes one copy, mark and text. */
  removeControl(tag: string, copy: number): void {
    let seen = 0;
    const isIt = (itsTag: string) => itsTag === tag && (seen += 1) === copy;
    this.parts[DOCUMENT] = strToU8(this.documentXml().replace(CONTROL, (control, itsTag: string) => (isIt(itsTag) ? '' : control)));
  }

  /** As the pane addresses a control: by its number, wherever it stands now. */
  replaceInControlById(id: number, text: string): void {
    const at = this.controlIds().indexOf(id);
    if (at < 0) throw new Error('ItemNotFound');
    const { tag } = this.controls()[at]!;
    const copy = this.controls().slice(0, at + 1).filter((other) => other.tag === tag).length;
    this.replaceInControl(tag, copy, text);
  }

  controlIds(): number[] {
    return [...this.documentXml().matchAll(CONTROL_ID)].map(([, id]) => Number(id));
  }

  /** The writer deletes the first paragraph with these words. */
  removeParagraph(words: string): void {
    const paragraphs = this.documentXml().split('</w:p>');
    const at = paragraphs.findIndex((xml) => textOf(xml).includes(words));
    const xml = paragraphs[at]!;
    paragraphs.splice(at, 2, xml.slice(0, xml.search(/<w:p[ >]/)) + paragraphs[at + 1]!);
    this.parts[DOCUMENT] = strToU8(paragraphs.join('</w:p>'));
  }

  /** The writer pastes the paragraph with these words once more, right behind it or before it. */
  repeatParagraph(words: string, where: 'behind' | 'before' = 'behind'): void {
    const paragraphs = this.documentXml().split('</w:p>');
    const at = paragraphs.findIndex((xml) => textOf(xml).includes(words));
    const start = paragraphs[at]!.search(/<w:p[ >]/);
    const own = paragraphs[at]!.slice(start);
    const pasted = own.replace(CONTROL_ID, () => `<w:id w:val="${(this.lastId += 1)}"/></w:sdtPr>`);
    const both = where === 'behind' ? [own, pasted] : [pasted, own];
    paragraphs.splice(at, 1, paragraphs[at]!.slice(0, start) + both[0]!, both[1]!);
    this.parts[DOCUMENT] = strToU8(paragraphs.join('</w:p>'));
  }

  /** The writer, with tracked changes on, puts a text in the place of another in one copy. */
  replaceTracked(tag: string, copy: number, was: string, is: string): void {
    this.replaceInControl(tag, copy, was);
    const change = 'w:author="Writer" w:date="2026-01-01T00:00:00Z"';
    const toRun = (name: string, text: string) => `<w:r><w:${name} xml:space="preserve">${toXmlText(text)}</w:${name}></w:r>`;
    const tracked = `<w:del w:id="901" ${change}>${toRun('delText', was)}</w:del><w:ins w:id="902" ${change}>${toRun('t', is)}</w:ins>`;
    let seen = 0;
    const xml = this.documentXml().replace(CONTROL, (control, itsTag: string, content: string) =>
      itsTag === tag && (seen += 1) === copy ? control.replace(content, () => tracked) : control,
    );
    this.parts[DOCUMENT] = strToU8(xml);
  }

  /** The content controls of the document, with the text they hold now. */
  controls(): { tag: string; text: string }[] {
    const controls = this.documentXml().matchAll(CONTROL);
    return [...controls].map(([, tag, content]) => ({ tag: tag!, text: textOf(content!) }));
  }

  /** The text before, between and behind the content controls. */
  textAround(): string[] {
    const pieces = this.documentXml().split(CONTROL).filter((_, index) => index % 3 === 0);
    return pieces.map((xml) => xml.split('</w:p>').map(textOf).join('\r'));
  }

  /** The document's paragraphs, as read. */
  paragraphs(): string[] {
    return this.documentXml().split('</w:p>').map(textOf).filter(Boolean);
  }

  /** The file's own text of the document: equal means unchanged to the last character. */
  documentXml(): string {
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
