import { zipOf } from '../../AXI-3013/harness/zip';

/** RTF tables that are written here, for what the fixtures of AXI-3013 do not hold. */
export interface Head { text: string; span?: number }
export interface Written { number: string; title: string; header: Head[][]; pages: string[][][]; missingLast?: string }

const cell = (text: string) => `\\pard\\plain\\intbl\\ql{${text}\\cell}`;

/** A cell of the header that spans columns is written as Word merges it: the first cell opens the span, the others join it. */
function row(cells: Head[], isHeader: boolean, missing = 0): string {
  const flags = cells.flatMap(({ span = 1 }) => Array.from({ length: span }, (_, at) => (span === 1 ? '' : at === 0 ? '\\clmgf' : '\\clmrg')));
  const texts = cells.flatMap(({ text, span = 1 }) => [text, ...Array.from({ length: span - 1 }, () => '')]);
  const edges = flags.map((flag, at) => `${flag}\\cellx${2000 * (at + 1)}`).join('');
  return `\\trowd\\trgaph108${isHeader ? '\\trhdr' : ''}${edges}${texts.slice(0, texts.length - missing).map(cell).join('')}{\\row}\n`;
}

/** Each page repeats the title and the header, as a table program prints them. */
export function rtfOf({ number, title, header, pages, missingLast }: Written): Buffer {
  const head = [`Table ${number}`, title, 'Safety Population'].map((text) => `\\pard\\plain{${text}\\par}\n`).join('') + header.map((cells) => row(cells, true)).join('');
  const page = (rows: string[][]) => head + rows.map((texts) => row(texts.map((text) => ({ text })), false, texts[0] === missingLast ? 1 : 0)).join('') + '\\pard\\par\n';
  return Buffer.from(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Courier New;}}${pages.map(page).join('\\page\n')}}`, 'latin1');
}

export const packageOf = (...tables: Written[]): Buffer => zipOf(Object.fromEntries(tables.map((table) => [`t_${table.number.replaceAll('.', '_')}.rtf`, rtfOf(table)])));

const ARMS: Head[][] = [[{ text: '' }, { text: 'Placebo (N=10)' }, { text: 'Active (N=20)' }, { text: 'Total (N=30)' }]];

/** The same three rows each time; `rows` replaces one of them. */
export const counted = (number: string, rows: Record<string, string[]> = {}, missingLast?: string): Written => {
  const right: Record<string, string[]> = { n: ['10', '20', '30'], Female: ['6 (60.0%)', '9 (45.0%)', '15 (50.0%)'], Male: ['4 (40.0%)', '11 (55.0%)', '15 (50.0%)'] };
  return { number, title: `Sex of the patients ${number}`, header: ARMS, pages: [Object.entries({ ...right, ...rows }).map(([label, values]) => [label, ...values])], missingLast };
};
