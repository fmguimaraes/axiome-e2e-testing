import { expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { type Claim, claimsIn, fixture, type Named, type ReportSpace, type Run, type Table } from '../../AXI-3013/harness/reports';
import { unzip, zipOf } from '../../AXI-3013/harness/zip';

/** The fixtures of AXI-3013 with one thing planted in a copy. The files themselves stay as they are. */
export const REPORT = 'report-draft-1.docx';
export const TABLES = 'tables-delivery-1.zip';

export const sha256 = (data: Buffer | string): string => createHash('sha256').update(data).digest('hex');

/** EC5 of the ingestion: a package is known by what is in it, so its hash is made of the hashes of its files. The zip can be packed again. */
export const packageHash = (zip: Buffer): string => sha256(Object.values(unzip(zip)).map(sha256).sort().join('\n'));
const DOCUMENT = 'word/document.xml';

export interface Judged extends Claim {
  ambiguous: boolean; reason: string; candidateCellIds: string[]; sectionPath?: string[];
  context: { statistic: string; arm: string | null; population: string | null; timepoint: string | null; unit: string | null; citedTable: string | null };
  decision: (NonNullable<Claim['decision']> & { decidedBy: string; decidedAt: string }) | null;
}
export interface Cell {
  cellId: string; raw: string; rowPath: string[]; columnPath: string[]; footnoteRefs: string[];
  components: Array<{ statistic: string; value: string; unit: string | null }>;
  position: { page: number | null; sourceRow: number; sourceColumn: number };
}
export interface FullTable extends Table { cells: Cell[]; footnotes: string[]; headerRows: string[][]; rowLabelColumns: number[] }

type Change = [before: string, after: string];

function changed(text: string, changes: Change[]): string {
  return changes.reduce((given, [before, after]) => {
    expect(given).toContain(before);
    return given.replaceAll(before, after);
  }, text);
}

export function reportWith(...changes: Change[]): Buffer {
  const files = unzip(fixture(REPORT));
  return zipOf({ ...files, [DOCUMENT]: Buffer.from(changed(files[DOCUMENT].toString(), changes)) });
}

/** The first delivery with a changed copy of one of its files, or with that file itself changed. */
export function tablesWith(file: string, into: string, ...changes: Change[]): Buffer {
  const files = unzip(fixture(TABLES));
  return zipOf({ ...files, [into]: Buffer.from(changed(files[file].toString('latin1'), changes), 'latin1') });
}

/**
 * A table whose second label column holds numbers, so that only a person can tell it from results.
 * The layout is new in each run, because a layout that was saved stays in the project.
 */
export function weeklyTable(mark: string): Buffer {
  const cell = (text: string) => `\\pard\\plain\\intbl\\ql{${text}\\cell}`;
  const row = (texts: string[], isHeader = false) =>
    `\\trowd\\trgaph108${isHeader ? '\\trhdr' : ''}${texts.map((_, at) => `\\cellx${2000 * (at + 1)}`).join('')}${texts.map(cell).join('')}{\\row}`;
  const head = [['Table 14.4.5'], ['Pulse Rate by Week (bpm)'], ['Safety Population'], [mark, 'Week', 'Placebo (N=10)', 'Active (N=20)']];
  const body = [
    ['n', '12', '10', '20'], ['Mean (SD)', '12', '70.1 (8.20)', '72.3 (9.10)'],
    ['n', '24', '9', '18'], ['Mean (SD)', '24', '69.4 (7.90)', '71.8 (8.80)[a]'],
  ];
  const rows = [...head.map((texts) => row(texts, true)), ...body.map((texts) => row(texts))].join('');
  const rtf = `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Courier New;}}${rows}\\pard\\par {[a] Two patients without a value at Week 24.\\par}}`;
  return zipOf({ 't_14_4_5_pulse.rtf': Buffer.from(rtf, 'latin1') });
}

export const tableOf = async (space: ReportSpace, deliveryId: string, number: string): Promise<FullTable> => {
  const found = (await space.tables(deliveryId)).find((table) => table.number === number);
  expect(found, `table ${number}`).toBeTruthy();
  return space.get<FullTable>(`/deliveries/${deliveryId}/tables/${found!.id}`);
};

/** A person corrects the name of one column, so that the delivery is read differently from now on. */
export async function readTablesAgain(space: ReportSpace, deliveryId: string): Promise<void> {
  const table = await tableOf(space, deliveryId, '14.1.3');
  const { headerRows, rowLabelColumns, id } = table;
  const columns = headerRows[0].map((_, column) => ({ column, labelPath: [] as string[], statistics: [] })).filter(({ column }) => !rowLabelColumns.includes(column));
  columns.at(-1)!.labelPath = ['Comparator (N=119)'];
  await space.post(`/deliveries/${deliveryId}/tables/${id}/mapping`, { headerRowCount: headerRows.length, rowLabelColumns, columns });
  const names = async () => (await tableOf(space, deliveryId, '14.1.3')).cells.map(({ columnPath }) => columnPath.at(-1));
  await expect.poll(names, { timeout: 60_000 }).toContain('Comparator (N=119)');
}

type Versioned = Named & { version: number };
export interface Checked { space: ReportSpace; report: Versioned; tables: Versioned; run: Run }

export async function check(space: ReportSpace, report: string | Buffer = REPORT, tables: string | Buffer = TABLES): Promise<Checked> {
  const [document, delivery] = [await space.addReport(report), await space.addTables(tables)];
  return { space, report: document, tables: delivery, run: await space.verify(document.id, delivery.id) };
}

/** The one number with this text in the one sentence that holds these words. */
export async function numberIn({ space, report, run }: Checked, sentence: string, text: string): Promise<Judged> {
  const found = (await claimsIn(space, report.id, run.id, sentence)).filter((claim) => claim.text === text);
  expect(found, `“${text}” in “${sentence}”`).toHaveLength(1);
  return found[0] as Judged;
}

/** Conventions that declare nothing: a space has none at all until somebody saves them. */
export const NO_CONVENTIONS = { roundingMethod: 'half_up', decimals: {}, sectionOverrides: [], decimalSeparator: null as string | null, populations: [] as object[], arms: [], labels: [] };
