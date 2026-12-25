import { expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import type { ReportSpace } from '../../AXI-3013/harness/reports';

/** The text of a PDF cell by cell, without its spaces, because a line can break anywhere. */
export async function wordsOfPdf(space: ReportSpace, rest: string, path: string): Promise<string> {
  const pdf = await space.person.api.get(space.path(rest));
  expect(pdf.status()).toBe(200);
  writeFileSync(path, await pdf.body());
  return execFileSync('pdftotext', ['-raw', path, '-']).toString().replace(/\s+/g, '');
}
