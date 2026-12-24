import type { Person } from '../../AXI-3009/harness/agents-local';
import { ReportSpace, type Named, type Table } from '../../AXI-3013/harness/reports';
import { readAsResult } from './axiome-run';
import type { Checked as Read, Target } from './passport';

/** What requirements.spec.ts needs besides passport.ts. */
export { overviewOf, passportOf, refresh, statuses, stepOf } from './passport';
export interface Plan extends Named { title: string; items: Array<{ itemKey: string; reference: string | null; text: string; state: string; targets: Target[] }> }
export interface Checked extends Read { table: Table }

export const STEPS = ['cell', 'run', 'snapshot', 'plan_item', 'method_validation'];

/** A report that quotes an Axiome result table, verified against it. */
export async function checkedReport(person: Person, title: string, report: Buffer, tables: Buffer): Promise<Checked> {
  const space = await ReportSpace.open(person, title);
  const document = await space.addReport(report);
  const delivery = await space.addTables(tables);
  const table = await readAsResult(space, delivery.id);
  return { space, document, delivery, table, run: await space.verify(document.id, delivery.id) };
}

/** A run made outside Axiome, declared for every table of the delivery. */
export async function declareRun({ space, delivery, table }: Checked, programId: string): Promise<Named> {
  const run = await space.post<Named>('/external-runs', { programId, programVersion: '1.2', executedOn: '2026-11-30', environment: 'SAS 9.4 on the study server' });
  await space.put(`/external-runs/${run.id}/tables`, { deliveryId: delivery.id, tableIds: [table.tableId] });
  return run;
}
