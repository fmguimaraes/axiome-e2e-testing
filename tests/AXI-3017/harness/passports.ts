import type { Person } from '../../AXI-3009/harness/agents-local';
import { claimsIn, ReportSpace, type Claim, type Named, type Run, type Table } from '../../AXI-3013/harness/reports';
import { readAsResult } from './axiome-run';

export type Status = 'verified' | 'declared' | 'missing';
export interface Target { kind: string; id: string | null; name: string | null; origin: string; deviationReason: string | null }
interface Entry {
  status: Status; recordType: string | null; reason: string | null; recordId: string | null; contentHash: string | null; facts: Record<string, string>;
  link: { url?: string } | null; planTargets?: Target[];
}
export interface Step { key: string; status: Status; redacted: boolean; entries: Entry[] }
export interface Passport { steps: Step[]; provenEndToEnd: boolean; frozen: unknown }
export interface Overview {
  coverage: { inScope: number; provenToTable: number; provenEndToEnd: number; declared: number }; steps: Record<string, Record<Status, number>>; frozen: unknown;
}
export interface Plan extends Named { title: string; items: Array<{ itemKey: string; reference: string | null; text: string; state: string; targets: Target[] }> }
export interface Checked { space: ReportSpace; document: Named; delivery: Named; table: Table; run: Run }

export const STEPS = ['cell', 'run', 'snapshot', 'plan_item', 'method_validation'];
export const statuses = ({ steps }: Passport) => Object.fromEntries(steps.map(({ key, status }) => [key, status]));
export const stepOf = ({ steps }: Passport, key: string) => steps.find((step) => step.key === key)!;

/** A report that quotes an Axiome result table, verified against it. */
export async function checkedReport(person: Person, title: string, report: Buffer, tables: Buffer): Promise<Checked> {
  const space = await ReportSpace.open(person, title);
  const document = await space.addReport(report);
  const delivery = await space.addTables(tables);
  const table = await readAsResult(space, delivery.id);
  return { space, document, delivery, table, run: await space.verify(document.id, delivery.id) };
}

export const claimOf = async ({ space, document, run }: Checked, sentence: string): Promise<Claim> => (await claimsIn(space, document.id, run.id, sentence))[0];
export const passportOf = async (at: Checked, sentence: string, space = at.space) =>
  space.get<Passport>(`/verification-runs/${at.run.id}/claims/${(await claimOf(at, sentence)).id}/passport`);
export const overviewOf = ({ space, run }: Checked) => space.get<Overview>(`/verification-runs/${run.id}/passport`);
export const refresh = ({ space, run }: Checked) => space.post(`/verification-runs/${run.id}/passport/refresh`);

/** A run made outside Axiome, declared for every table of the delivery. */
export async function declareRun({ space, delivery, table }: Checked, programId: string): Promise<Named> {
  const run = await space.post<Named>('/external-runs', { programId, programVersion: '1.2', executedOn: '2026-11-30', environment: 'SAS 9.4 on the study server' });
  await space.put(`/external-runs/${run.id}/tables`, { deliveryId: delivery.id, tableIds: [table.tableId] });
  return run;
}
