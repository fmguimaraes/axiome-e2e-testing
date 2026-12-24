import { expect } from '@playwright/test';
import { unzip } from '../../AXI-3013/harness/zip';

const plain = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');

function cellsOf(row: string): Record<string, string> {
  const cells = [...row.matchAll(/<c r="([A-Z]+)\d+"[^>]*?(?:\/>|>([\s\S]*?)<\/c>)/g)];
  return Object.fromEntries(cells.map(([, column, inside = '']) => [column, plain(inside.replace(/<[^>]*>/g, ''))]));
}

/** The rows of one sheet of an Excel file, by the title of their column. */
export function rowsOf(file: Buffer, sheet: string): Array<Record<string, string>> {
  const files = unzip(file);
  const names = [...files['xl/workbook.xml'].toString().matchAll(/<sheet [^>]*?name="([^"]*)"/g)].map(([, name]) => plain(name));
  expect(names).toContain(sheet);
  const xml = files[`xl/worksheets/sheet${names.indexOf(sheet) + 1}.xml`].toString();
  const rows = [...xml.matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)].map(([, row]) => cellsOf(row));
  const at = rows.findIndex((row) => Object.values(row).includes('No.'));
  expect(at, `the titles of “${sheet}”`).toBeGreaterThanOrEqual(0);
  const titles = Object.entries(rows[at]);
  return rows.slice(at + 1).map((row) => Object.fromEntries(titles.map(([column, title]) => [title, row[column] ?? ''])));
}
