import { expect, type Page } from '@playwright/test';
import { claimsIn, ReportSpace, type Claim, type Named, type Run, type Table } from '../../AXI-3013/harness/reports';
import { identityOf } from '../../AXI-3015/harness/signing';

/** AXI-3017: what the passport API answers, as the tests of the epic read it. */
export type Status = 'verified' | 'corroborated' | 'declared' | 'missing';
export interface Check { check: string; outcome: 'confirmed' | 'contradicted' | 'not_shown'; reasons: string[] }
export interface Review {
  state: 'read' | 'not_read' | 'failed'; checks: Check[];
  log: { path: string; sasVersion: string | null; platform: string | null; startedAt: string | null; endedAt: string | null; errorCount: number; warningCount: number; procedures: string[] } | null;
}
export interface Target { kind: string; id: string | null; name: string | null; origin: string; deviationReason: string | null }
export interface Entry {
  status: Status; reason: string | null; recordId: string | null; contentHash: string | null; actor: string | null; facts: Record<string, string>;
  link: { url?: string } | null; evidenceReview?: Review; exportMismatch?: true; recordType: string | null; planTargets?: Target[];
}
export interface Step { key: string; status: Status; redacted: boolean; entries: Entry[]; recordKind?: 'test' }
export interface Passport { steps: Step[]; provenEndToEnd: boolean; frozen: unknown }
export interface Overview {
  coverage: { inScope: number; provenToTable: number; provenEndToEnd: number; declared: number; backedByEvidence: number };
  methodRecords?: { test: number }; steps: Record<string, Record<Status, number>>; frozen: unknown;
}
export interface Checked { space: ReportSpace; document: Named; delivery: Named; run: Run }

export const statuses = ({ steps }: Passport) => Object.fromEntries(steps.map(({ key, status }) => [key, status]));
export const stepOf = ({ steps }: Passport, key: string) => steps.find((step) => step.key === key)!;
export const overviewOf = ({ space, run }: Checked) => space.get<Overview>(`/verification-runs/${run.id}/passport`);
export const refresh = ({ space, run }: Checked) => space.post(`/verification-runs/${run.id}/passport/refresh`);
/** Every certificate of these tests is issued here, with the address and the password of the person who issues it (AXI-3269). */
export const certify = ({ space, run }: Checked, openClaimIds: string[]) => space.post<Named>('/certificates', { runId: run.id, openClaimIds, ...identityOf(space.person) });
/** The first number of the sentence that has a passport: a dose or a week of the text is out of scope, and has none. */
export async function claimOf({ space, document, run }: Checked, sentence: string): Promise<Claim> {
  const claims = await claimsIn(space, document.id, run.id, sentence);
  const found = claims.find(({ status }) => status !== 'out_of_scope');
  expect(found, `a number in scope in “${sentence}”`).toBeTruthy();
  return found!;
}

export async function passportOf(at: Checked, sentence: string, space = at.space): Promise<Passport> {
  return space.get(`/verification-runs/${at.run.id}/claims/${(await claimOf(at, sentence)).id}/passport`);
}

/** The card of a number, opened as a person does. */
export async function openCard(page: Page, at: Checked, number: RegExp): Promise<void> {
  await at.space.open(page, 'scientist', `/proof-map/${at.run.id}`);
  await showCard(page, number);
}

/** The same page again: a signed-in person is sent away from the sign-in page, so it is loaded anew instead. */
export async function openCardAgain(page: Page, number: RegExp): Promise<void> {
  await page.reload();
  await showCard(page, number);
}

async function showCard(page: Page, number: RegExp): Promise<void> {
  await page.getByTestId('proof-document').getByRole('button', { name: number }).first().click();
  await page.getByRole('group', { name: 'What to show about this number' }).getByRole('button', { name: 'Number Passport' }).click();
  await expect(page.getByTestId('passport-card')).toBeVisible();
}

export interface DeliveredFile { id: string; path: string; sha256: string; role: string }
export interface Proposal {
  logFileId: string; proposalHash: string; programId: string; programVersion: string; executedOn: string; environment: string; dataSnapshot: string | null;
  evidence: Array<{ fileId: string; path: string }>; omittedChecksumLists: number; tableIds: string[]; startedAt: string; endedAt: string; errorCount: number; warningCount: number;
}
export interface Proposals { state: Review['state']; proposals: Proposal[]; notProposed: Array<{ path: string; reasons: string[] }>; totals: { proposals: number; notProposed: number }; nextAfter: string | null }
export interface ExternalRun extends Named { programId: string; programVersion: string; executedOn: string; declaredBy: string; tables: Array<{ tableIds: string[] }> }

/** The files of a delivery, the runs its logs show, and the runs a person registered. */
export class Evidence {
  constructor(readonly space: ReportSpace, readonly deliveryId: string) {}

  files = async () => (await this.space.get<{ files: DeliveredFile[] }>(`/deliveries/${this.deliveryId}`)).files;
  fileAt = async (path: string) => (await this.files()).find((file) => file.path === path)!;
  readAgain = () => this.space.post(`/deliveries/${this.deliveryId}/ingest`);
  /** One page of them (EC27). */
  proposals = (after?: string) => this.space.get<Proposals>(`/external-runs/proposals?deliveryId=${this.deliveryId}${after ? `&after=${after}` : ''}`);
  runs = () => this.space.get<ExternalRun[]>('/external-runs');
  tableIdOf = async (file: string) => (await this.space.tables(this.deliveryId)).find((table: Table) => table.sourceFile === file)!.tableId;

  async giveRole(path: string, role: string): Promise<void> {
    const { id } = await this.fileAt(path);
    const answer = await this.space.person.api.patch(this.space.path(`/deliveries/${this.deliveryId}/files/${id}`), { data: { role } });
    expect(answer.ok(), await answer.text()).toBe(true);
  }

  /** The tables first: until they are read, the route of the proposals refuses, and a poll ends at the first refusal. */
  async until(state: Review['state'], timeout = 120_000): Promise<Proposals> {
    const tables = async () => (await this.space.get<{ ingestionStatus: string }>(`/deliveries/${this.deliveryId}`)).ingestionStatus;
    await expect.poll(tables, { timeout, intervals: [2_000], message: 'the tables are read' }).toBe('ingested');
    await expect.poll(async () => (await this.proposals()).state, { timeout, intervals: [2_000] }).toBe(state);
    return this.proposals();
  }

  /** The tables of this delivery that a run made; none takes the statement back. */
  link = (run: Named, tableIds: string[]) => this.space.put(`/external-runs/${run.id}/tables`, { deliveryId: this.deliveryId, tableIds });

  /** A run stated by hand, with its files, for the table it made. */
  async register(program: string, tables: string | string[], paths: string[], executedOn: string, others: string[] = []): Promise<ExternalRun> {
    const files = await this.files();
    const evidenceFileIds = [...paths.map((path) => files.find((file) => file.path === path)!.id), ...others];
    const tableIds = await Promise.all([tables].flat().map(this.tableIdOf));
    const body = { programId: program, programVersion: '1.0', executedOn, environment: 'SAS 9.4 on the study server', dataSnapshot: 'ADaM of 1 December', evidenceFileIds };
    const run = await this.space.post<ExternalRun>('/external-runs', body);
    await this.link(run, tableIds);
    return run;
  }
}
