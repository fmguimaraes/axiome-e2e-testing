import { zipOf } from '../../AXI-3013/harness/zip';
import { CASES, editedByHand, logOf, logWithRecord, MEANS, nameOf, programOf, recordedRunOf, sha256, tablesOf } from './sas';

/** The edge cases of the evidence, one table each. SYNTHETIC like all SAS output here (`sas.ts`). */
export const EDGES = {
  dataLines: 'agrees',
  sameName: 'errors',
  otherDelivery: 'recorded',
  severalLogs: 'changedTable',
  onlyAMacro: 'otherProgram',
  diverted: 'sqlRead',
  studio: 'cutOff',
  noSource: 'french',
} as const;
export type Edge = keyof typeof EDGES;

export const tableOf = (edge: Edge) => CASES[EDGES[edge]];
const stem = (edge: Edge) => nameOf(EDGES[edge]);
export const programPath = (edge: Edge) => `programs/${stem(edge)}.sas`;
export const logPath = (edge: Edge) => `logs/${stem(edge)}.log`;
/** Two failed tries of the same program: one name sorts before that of the log that counts, one after it. */
export const FAILED_TRIES = ['logs/a_first_try.log', 'logs/z_last_try.log'];
/** Another table under the name of the demographics table (EC15). */
export const NAMESAKE = `old/${tableOf('sameName')}`;

const plain = (edge: Edge, steps?: string) => programOf(stem(edge), tableOf(edge), steps);
const PRINTTO = 'proc printto log="/out/elsewhere.log"; run;';

/** The program holds two lines of data. The log has the code around them, and counts them in its line numbers. */
function withDataLines(): { program: string; log: string } {
  const table = tableOf('dataLines');
  const program = `data work.extra;\n   input x;\n   datalines;\n71\n72\n;\nrun;\n${plain('dataLines')}`;
  const log = logOf(program, { table }).split('\n').filter((line) => !/^\d+\s+7[12]$/.test(line));
  return { program, log: log.join('\n') };
}

/** The program defines a macro that nobody calls. Other code of the same session, not delivered, wrote the table. */
function onlyAMacro(): { program: string; log: string } {
  const table = tableOf('onlyAMacro');
  const program = `%macro nobody_calls_this;\n${MEANS}\n%mend nobody_calls_this;\n`;
  return { program, log: logOf(`${program}${programOf('another_program', table)}`, { table }) };
}

function files(tables: Record<string, Buffer>): Record<string, string> {
  const table = (edge: Edge) => ({ table: tableOf(edge) });
  const [dataLines, macro] = [withDataLines(), onlyAMacro()];
  const [sameName, severalLogs, diverted] = [plain('sameName'), plain('severalLogs'), `${PRINTTO}\n${plain('diverted')}`];
  const fingerprints = [`file sha256=${sha256(tables[CASES.otherDate])} path="${tableOf('sameName')}"`];
  return {
    [programPath('dataLines')]: dataLines.program, [logPath('dataLines')]: dataLines.log,
    [programPath('onlyAMacro')]: macro.program, [logPath('onlyAMacro')]: macro.log,
    [programPath('sameName')]: sameName, [logPath('sameName')]: logWithRecord(sameName, tableOf('sameName'), fingerprints),
    [logPath('otherDelivery')]: logOf(plain('otherDelivery'), table('otherDelivery')),
    [programPath('severalLogs')]: severalLogs, [logPath('severalLogs')]: logOf(severalLogs, table('severalLogs')),
    ...Object.fromEntries(FAILED_TRIES.map((path) => [path, logOf(severalLogs, { ...table('severalLogs'), notes: ['ERROR: Variable AGEGR9 not found.'] })])),
    [programPath('diverted')]: diverted, [logPath('diverted')]: logOf(diverted, { ...table('diverted'), notes: ['NOTE: PROCEDURE PRINTTO used (Total process time):'] }),
    [programPath('studio')]: plain('studio'), [logPath('studio')]: logOf(plain('studio'), { ...table('studio'), header: '', start: '', end: '' }),
    [programPath('noSource')]: plain('noSource'), [logPath('noSource')]: logOf('options nosource;', table('noSource')),
  };
}

export function edgeDelivery(): Buffer {
  const all = tablesOf();
  const tables = Object.fromEntries((Object.keys(EDGES) as Edge[]).map((edge) => [tableOf(edge), all[tableOf(edge)]]));
  const texts = Object.entries(files(all)).map(([path, text]) => [path, Buffer.from(text)]);
  return zipOf({ ...tables, [NAMESAKE]: all[CASES.otherDate], ...Object.fromEntries(texts) });
}

/** The program of `otherDelivery`, which came on its own day with a table of its own (EC18). */
export const lateProgram = (): Buffer =>
  zipOf({ 't_99_1_1_other.rtf': tablesOf()[CASES.agrees], [programPath('otherDelivery')]: Buffer.from(plain('otherDelivery')) });

/**
 * One run and its table; the same table changed afterwards, on its own; and the same log delivered again under another
 * name, beside the changed table: a delivery whose files are all known is not a new one.
 */
export function threeDeliveries(): { original: Buffer; edited: Buffer; again: Buffer } {
  const name = CASES.agrees;
  const table = tablesOf()[name];
  const program = programOf(nameOf('agrees'), name);
  const log = Buffer.from(logOf(program, { table: name }));
  return {
    original: zipOf({ [name]: table, 'programs/run.sas': Buffer.from(program), 'logs/run.log': log }),
    edited: zipOf({ [name]: editedByHand(table) }),
    again: zipOf({ [name]: editedByHand(table), 'programs/run.sas': Buffer.from(program), 'logs/run_copy.log': log }),
  };
}

/** One run with a record of its table and its data, and 241 checksum lists: more files than a run may have (EC26). */
export const LISTS = 241;
export function manyLists(): Buffer {
  const name = CASES.recorded;
  const table = tablesOf()[name];
  const lists = Array.from({ length: LISTS - 1 }, (_, at) => [`sums/${at}/checksums.txt`, Buffer.from(`${sha256(`list ${at}`)}  t_${at}.rtf\n`)]);
  return zipOf({ [name]: table, ...Object.fromEntries(lists), ...recordedRunOf(nameOf('recorded'), name, table) });
}

/** NFR5 at full size: that many logs of about 5,000 lines, each with its program and its RTF table. */
export function largeDelivery(count = 300): Buffer {
  const tables = Object.values(tablesOf());
  const made = Array.from({ length: count }, (_, at) => {
    const name = `t_90_${at + 1}_1_many`;
    const program = `${programOf(name, `${name}.rtf`)}${'x = 1;\n'.repeat(2400)}`;
    const log = logOf(program, { table: `${name}.rtf`, notes: Array<string>(2400).fill('NOTE: A made up line.') });
    return [[`${name}.rtf`, tables[at % tables.length]], [`programs/${name}.sas`, Buffer.from(program)], [`logs/${name}.log`, Buffer.from(log)]] as Array<[string, Buffer]>;
  });
  return zipOf(Object.fromEntries(made.flat()));
}
