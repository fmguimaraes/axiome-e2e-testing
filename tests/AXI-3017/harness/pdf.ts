import { execFileSync } from 'node:child_process';

/** The words of a PDF in reading order, on one line; needs pdftotext. A hash may be broken over two lines. */
export function wordsOf(path: string): string {
  const text = execFileSync('pdftotext', ['-raw', path, '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return text.replace(/\s+/g, ' ').replace(/SHA- 256/g, 'SHA-256').replace(/[0-9a-f]+(?: [0-9a-f]+)+/g, (parts) => (parts.replace(/ /g, '').length === 64 ? parts.replace(/ /g, '') : parts));
}
