import { expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from '../../AXI-3013/harness/reports';
import { unzip, zipOf } from '../../AXI-3013/harness/zip';

/**
 * SYNTHETIC SAS output. No line comes from a real SAS session: the wording follows the SAS documentation and public posts
 * (ADR-003 in axiome-docs). These tests show how Axiome treats that wording, not that SAS writes it.
 */
export const DAY = '2026-12-17';
/** What a program could print of a patient. It may be stored in the delivered file and nowhere else. */
export const PATIENT = 'SUBJID=AXB-301-0042 INITIALS=QZX';

const HEADER = '1                    The SAS System          14:05 Thursday, December 17, 2026';
const START = `
NOTE: Copyright (c) 2016 by SAS Institute Inc., Cary, NC, USA.
NOTE: SAS (r) Proprietary Software 9.4 (TS1M7)
      Licensed to A MADE UP CRO, Site 1.
NOTE: This session is executing on the X64_10PRO  platform.

NOTE: SAS initialization used:
      real time           0.51 seconds
      cpu time            0.40 seconds
`;
const END = `
NOTE: SAS Institute Inc., SAS Campus Drive, Cary, NC USA 27513-2414
NOTE: The SAS System used:
      real time           1:05.22
      cpu time            0.95 seconds
`;
export const MEANS = 'proc means data=adam.adsl;\n   var age;\nrun;';
const MEANS_USED = 'NOTE: PROCEDURE MEANS used (Total process time):\n      real time           0.03 seconds';
const DATA_READ = 'NOTE: There were 254 observations read from the data set ADAM.ADSL.';

export const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
/** 14:06:03 is inside the run of every log here, which starts at 14:05 and takes 65 seconds. */
const CREATED = '{\\creatim\\yr2026\\mo12\\dy17\\hr14\\min6\\sec3}';
const madeAt = (rtf: Buffer): Buffer => {
  const text = rtf.toString('latin1');
  expect(text, 'the synthetic tables have an info group').toContain('{\\info{');
  return Buffer.from(text.replace('{\\info{', `{\\info${CREATED}{`), 'latin1');
};

/** An ignored group at the end of the RTF: the same numbers, other bytes. */
export function editedByHand(rtf: Buffer): Buffer {
  const edited = Buffer.from(rtf.toString('latin1').replace(/\}\s*$/, '{\\*\\edited by hand}}'), 'latin1');
  expect(edited.equals(rtf), 'the file is another one').toBe(false);
  return edited;
}

export const programOf = (name: string, table: string, steps = MEANS) =>
  `/* ${name}.sas */\n${steps}\n\nods rtf file="/out/${table}";\nproc report data=work.stats; run;\nods rtf close;\n`;
const numbered = (lines: string[], from = 1, mark = ' ') => lines.map((line, at) => `${String(from + at).padEnd(11)}${mark === '+' ? '+' : ''}${line}`);
const linesOf = (program: string) => program.trimEnd().split('\n');

interface LogParts { table: string; notes?: string[]; read?: string[]; header?: string; start?: string; end?: string }

/** The log of a program: every line of it, then what SAS notes. */
export const logOf = (program: string, { table, notes = [], read = [DATA_READ, MEANS_USED], header = HEADER, start = START, end = END }: LogParts): string =>
  [header, start, ...numbered(linesOf(program)), `NOTE: Writing RTF Body file: /out/${table}`, ...read, ...notes, end].join('\n');

/** The macro file itself, from a checkout of axiome-agents. */
const MACRO_FILE = join(process.env.AXIOME_AGENTS_DIR ?? '../axiome-agents', 'sas', 'axiome_evidence.sas');
export const HAS_MACRO = existsSync(MACRO_FILE);
export const NO_MACRO = 'needs sas/axiome_evidence.sas of axiome-agents: set AXIOME_AGENTS_DIR to a checkout';

/** A log saved without the start and the end of the session: only the record of the macro gives them. */
export function logWithRecord(program: string, table: string, records: string[]): string {
  const macro = linesOf(readFileSync(MACRO_FILE, 'utf8'));
  const run = ['%axiome_begin;', ...linesOf(program), `%axiome_file(/out/${table});`, '%axiome_data(ADAM.ADSL);', '%axiome_end;'];
  const record = [`begin ${DAY}T14:05:33`, ...records, `end ${DAY}T14:06:10`].map((line) => `AXIOME-EVIDENCE v=1 ${line}`);
  return [
    '1          %include "/macros/axiome_evidence.sas" / source2;', ...numbered(macro, 2, '+'), ...numbered(run, macro.length + 2),
    `NOTE: Writing RTF Body file: /out/${table}`, DATA_READ, MEANS_USED, ...record,
  ].join('\n');
}

export const tablesOf = () => Object.fromEntries(Object.entries(unzip(fixture('tables-delivery-1.zip'))).filter(([name]) => /^t_.*\.rtf$/.test(name)).map(([name, data]) => [name, madeAt(data)]));

/** One table each. What the log of its run shows is in the name of the case. */
export const CASES = {
  agrees: 't_14_1_1_disposition.rtf',
  recorded: 't_14_2_1_acr.rtf',
  errors: 't_14_1_2_demographics.rtf',
  otherDate: 't_14_1_3_exposure.rtf',
  changedTable: 't_14_2_2_das28.rtf',
  sqlRead: 't_14_3_1_teae_overview.rtf',
  cutOff: 't_14_3_2_teae_by_pt.rtf',
  french: 't_14_3_3_laboratory.rtf',
  otherProgram: 't_14_2_3_haqdi.rtf',
} as const;
export type Case = keyof typeof CASES;
/** A right sentence of the synthetic report for each table. */
export const SENTENCES: Record<Case, string> = {
  agrees: 'In the placebo arm, 97 of 120 patients (80.8%) completed the study (Table 14.1.1).',
  recorded: 'ACR50 response at Week 24 was achieved by 45 patients (36.3%) in the Axiomab 100 mg arm and 19 patients (15.8%) in the placebo arm.',
  errors: 'Overall, 189 of 244 patients (77.5%) were female.',
  otherDate: 'The mean duration of exposure was 22.1 weeks in the Axiomab 100 mg arm and 20.8 weeks in the placebo arm (Table 14.1.3).',
  changedTable: 'The LS mean change from baseline in DAS28-CRP at Week 24 was -2.10 in the Axiomab 100 mg arm and -1.15 in the placebo arm (Table 14.2.2).',
  sqlRead: 'In the placebo arm, 68 of 119 patients (57.1%) had at least one TEAE.',
  cutOff: 'Nasopharyngitis was reported in 17 patients (13.8%) in the Axiomab 100 mg arm and 12 patients (10.1%) in the placebo arm (Table 14.3.2).',
  french: 'Neutropenia was reported in 6 patients (4.9%) in the Axiomab 100 mg arm and 1 patient (0.8%) in the placebo arm (Table 14.3.3).',
  otherProgram: 'HAQ-DI decreased from baseline by an LS mean of 0.58 in the Axiomab 100 mg arm (Table 14.2.3).',
};
export const nameOf = (which: Case) => CASES[which].replace('.rtf', '');

const SQL = 'proc sql;\n   create table work.stats as select * from adam.adae;\nquit;';
/** PROC SQL names no data set in the log. */
const SQL_USED = 'NOTE: PROCEDURE SQL used (Total process time):\n      real time           0.02 seconds';
const DATA_FILE = Buffer.from('synthetic analysis data, not a SAS file');
const TWO_RUNS = (log: string) => `${log}\n${log}`;

/** The log of each case. The tables are needed for the fingerprints the macro would record. */
function logsOf(tables: Record<string, Buffer>): Record<Case, { program: string; log: string }> {
  const made = (which: Case, over: Partial<LogParts> = {}, steps?: string) => {
    const program = programOf(nameOf(which), CASES[which], steps);
    return { program, log: logOf(program, { table: CASES[which], ...over }) };
  };
  const recorded = (which: Case, tableHash: string) => {
    const program = programOf(nameOf(which), CASES[which]);
    const records = [`file sha256=${tableHash} path="${CASES[which]}"`, `data sha256=${sha256(DATA_FILE)} member=ADAM.ADSL`];
    return { program, log: logWithRecord(program, CASES[which], records) };
  };
  const other = made('otherProgram');
  return {
    agrees: made('agrees', { notes: [PATIENT, 'WARNING: A made up warning.'] }),
    recorded: recorded('recorded', sha256(tables[CASES.recorded])),
    errors: made('errors', { notes: ['ERROR: Variable AGEGR9 not found.'] }),
    otherDate: made('otherDate'),
    changedTable: recorded('changedTable', sha256('the table as it was when the run ended')),
    sqlRead: made('sqlRead', { read: [SQL_USED] }, SQL),
    cutOff: made('cutOff', { end: '' }),
    french: made('french', { notes: ["ERREUR : Le fichier ADAM.ADLB.DATA n'existe pas."] }),
    otherProgram: { ...other, program: other.program.replace('var age;', 'var weight;') },
  };
}

/** Logs that belong to no table: each is not proposed, for the reason in its name. */
function lonelyLogs(): Record<string, Buffer> {
  const program = programOf('x', 'x.rtf');
  const whole = logOf(program, { table: 'x.rtf' });
  const printto = 'proc printto log="/out/elsewhere.log"; run;';
  const diverted = logOf(`${printto}\n${program}`, { table: 'x.rtf', notes: ['NOTE: PROCEDURE PRINTTO used (Total process time):'] });
  return {
    'logs/several_runs.log': Buffer.from(TWO_RUNS(whole)),
    'logs/diverted.log': Buffer.from(diverted),
    'logs/long_line.log': Buffer.from(`${whole}\n${' '.repeat(64_000)}x\n`),
    'logs/unreadable.log': Buffer.from([0, 1, 2, 3, 0, 255, 254, 0, 7, 0, 200, 0, 1, 0, 0, 9]),
  };
}

/** One delivery with every case: tables, programs, logs, and a checksum list that names the analysis data. */
export function evidenceDelivery(): Buffer {
  const all = tablesOf();
  const tables = Object.fromEntries(Object.values(CASES).map((name) => [name, all[name]]));
  const runs = Object.entries(logsOf(tables)).flatMap(([which, { program, log }]) => [
    [`programs/${nameOf(which as Case)}.sas`, Buffer.from(program)], [`logs/${nameOf(which as Case)}.log`, Buffer.from(log)],
  ]);
  return zipOf({ ...tables, ...Object.fromEntries(runs), ...lonelyLogs(), 'checksums.txt': Buffer.from(`${sha256(DATA_FILE)}  adsl.sas7bdat\n`) });
}

/** The log, the program and the checksum list of a run that says it wrote this very file, and recorded its content. */
export function recordedRunOf(name: string, table: string, data: Buffer): Record<string, Buffer> {
  const program = programOf(name, table);
  const records = [`file sha256=${sha256(data)} path="${table}"`, `data sha256=${sha256(DATA_FILE)} member=ADAM.ADSL`];
  const log = logWithRecord(program, table, records);
  return { [`programs/${name}.sas`]: Buffer.from(program), [`logs/${name}.log`]: Buffer.from(log), 'checksums.txt': Buffer.from(`${sha256(DATA_FILE)}  adsl.sas7bdat\n`) };
}

/** One table with the log and the program of its run. The log is named so that nothing reads it as one until a person says so. */
export function oneRun(): Buffer {
  const all = tablesOf();
  const { program, log } = logsOf(all).agrees;
  return zipOf({ [CASES.agrees]: all[CASES.agrees], 'programs/t_14_1_1_disposition.sas': Buffer.from(program), 'run.txt': Buffer.from(log) });
}
