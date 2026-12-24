import { zipOf } from './zip';

/** One table as text. A row without values is a heading, and the rows after it are indented under it. */
export interface PrintedTable {
  number: string; title: string; population?: string;
  columns: string[];
  rows: Array<[label: string, ...values: string[]]>;
}

const LABEL_WIDTH = 4000;
const VALUE_WIDTH = 1900;
const BORDER = '\\clbrdrt\\brdrs\\brdrw1\\brdrcf1\\cltxlrtb\\clvertalt\\clcbpat2';
const escaped = (text: string) => text.replace(/[\\{}]/g, '\\$&').replace(/[^\x00-\x7f]/g, (char) => `\\u${char.charCodeAt(0)}?`);

function rowOf(cells: string[], isHeader = false): string {
  const edges = cells.map((_, index) => `${BORDER}\\cellx${LABEL_WIDTH + VALUE_WIDTH * index}`);
  const texts = cells.map((cell, index) => `\\pard\\plain\\intbl\\sb10\\sa10\\${index ? 'qc' : 'ql'}\\f0\\fs16\\cf1{${cell}\\cell}`);
  return ['\\trowd\\trkeep', isHeader ? '\\trhdr' : '', '\\trql\\trgaph0\\trleft0', ...edges, ...texts, '{\\row}'].join('\n');
}

/** The table as SAS ODS writes it in RTF: the titles in the page header, one Word table below. */
export function rtfOf({ number, title, population = 'Safety Population', columns, rows }: PrintedTable): Buffer {
  let isUnderHeading = false;
  const body = rows.map(([label, ...values]) => {
    if (!values.length) isUnderHeading = true;
    const text = values.length && isUnderHeading ? `\\li240 ${escaped(label)}` : escaped(label);
    return rowOf([text, ...(values.length ? values : columns.map(() => '')).map(escaped)]);
  });
  const titles = [`Table ${number}`, title, population].map((line) => rowOf([escaped(line)]));
  return Buffer.from([
    '{\\rtf1\\ansi\\ansicpg1252\\uc1\\deff0\\deflang1033', '{\\fonttbl{\\f0\\froman\\fprq2\\fcharset0 Times New Roman;}}',
    '{\\colortbl;\\red0\\green0\\blue0;\\red255\\green255\\blue255;}',
    `\\sectd\\pgwsxn15840\\pghsxn12240\\lndscpsxn{\\header ${titles.join('\n')}\n\\pard\\plain\\qr{Page 1 of 1\\par}}`,
    rowOf(['', ...columns.map(escaped)], true), ...body, '\\pard\\par}',
  ].join('\n'), 'latin1');
}

export const packageOf = (tables: PrintedTable[]): Buffer =>
  zipOf(Object.fromEntries(tables.map((table) => [`t_${table.number.replaceAll('.', '_')}.rtf`, rtfOf(table)])));

/** As many different tables as asked, each a page of preferred terms by arm. */
export function manyTables(count: number, change: (table: PrintedTable, index: number) => PrintedTable = (table) => table): PrintedTable[] {
  const share = (cases: number, base: number) => `${cases} (${((100 * cases) / base).toFixed(1)})`;
  return Array.from({ length: count }, (_, index) => change({
    number: `15.${1 + Math.floor(index / 100)}.${1 + (index % 100)}`,
    title: `Adverse Events by Preferred Term, Part ${index + 1}`,
    columns: ['Low Dose (N=50)', 'High Dose (N=40)'],
    rows: Array.from({ length: 30 }, (__, row) => [`Preferred term ${index + 1}-${row + 1}`, share((index + row) % 9, 50), share((index * row) % 7, 40)]),
  }, index));
}
