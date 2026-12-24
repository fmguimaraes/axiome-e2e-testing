import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const CUSTOM_XML = /^customXml\/item\d+\.xml$/;

/** A .docx held in memory, with the parts of it that Office.js lets an add-in read and change. */
export class WordFile {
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

  private customXmlPaths(): string[] {
    return Object.keys(this.parts).filter((path) => CUSTOM_XML.test(path));
  }
}
