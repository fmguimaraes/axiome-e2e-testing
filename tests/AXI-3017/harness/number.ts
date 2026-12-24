import { Person } from '../../AXI-3009/harness/agents-local';
import { wordFileOf } from '../../AXI-3013/harness/docx';
import { ReportSpace, signatory, type Table } from '../../AXI-3013/harness/reports';
import { Analysis, readAsResult } from './axiome-run';
import { passportOf, type Checked as PassportRun } from './passport';

/** The report of the passport tests: two right numbers and a wrong one, of one table that Axiome made. */
export const STEPS = ['cell', 'run', 'snapshot', 'plan_item', 'method_validation'];
export const RIGHT = 'The mean difference in age between the arms was 0.03.';
export const P_VALUE = 'The p-value for age was 0.853.';
export const WRONG = 'The mean difference in age between the arms at the end was 0.05.';
/** Where a run leaves its frozen passport, for a later run on the same stack with another setting (SCENARIOS.md). */
export const FROZEN_FILE = process.env.PASSPORT_FROZEN_FILE;
export const TEST_RECORD = 'Test record, not a published one';
export interface Checked extends PassportRun { table: Table }

/** A real run in Axiome, its table, and a checked report that quotes it. Each file has its own; nothing here needs a validation record. */
export class Passports {
  private constructor(readonly person: Person, readonly analysis: Analysis, readonly ruleRunId: string, readonly table: Buffer) {}

  static async start(title: string): Promise<Passports> {
    const person = await signatory();
    const analysis = await Analysis.start(title);
    const ruleRunId = await analysis.run();
    return new Passports(person, analysis, ruleRunId, await analysis.tableOf(ruleRunId));
  }

  async checked(title: string, tables: Buffer = this.table): Promise<Checked> {
    const space = await ReportSpace.open(this.person, title);
    const document = await space.addReport(wordFileOf(RIGHT, P_VALUE, WRONG));
    const delivery = await space.addTables(tables);
    const table = await readAsResult(space, delivery.id);
    return { space, document, delivery, table, run: await space.verify(document.id, delivery.id) };
  }

  async close(): Promise<void> {
    await this.analysis.close();
    await this.person.api.dispose();
  }
}

export const numberIn = (at: Checked, sentence = RIGHT, space = at.space) => passportOf(at, sentence, space);
