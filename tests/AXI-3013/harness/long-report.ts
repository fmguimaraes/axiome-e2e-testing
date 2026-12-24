import { fixture } from './reports';
import { unzip, zipOf } from './zip';

const DOCUMENT = 'word/document.xml';
/** 795 words each: 120 copies are more than 95,000 words, or 300 pages of 300 words. */
export const COPIES = 120;

/** The first draft over and over, as one long report. */
export function longReport(): Buffer {
  const files = unzip(fixture('report-draft-1.docx'));
  const [, head, body, tail] = files[DOCUMENT].toString().match(/^([\s\S]*?<w:body>)([\s\S]*?)((?:<w:sectPr[\s\S]*)?<\/w:body>[\s\S]*)$/)!;
  return zipOf({ ...files, [DOCUMENT]: Buffer.from(head + body.repeat(COPIES) + tail) });
}
