import { expect, type APIResponse, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOME, openAs, Person } from '../../AXI-3009/harness/agents-local';

/** AXI-3012 to AXI-3018: report spaces on the local agents stack, through the public API and the pages. */
export const API = '/api/v1';
export const FILES = join(dirname(fileURLToPath(import.meta.url)), '..', 'files');
const READING = 120_000;

export interface Named { id: string }
export interface Claim {
  id: string; claimKey: string; text: string; status: string; mismatchType: string | null; sentenceAnchor: string | null;
  expectedValues: string[]; source: { raw: string; number: string | null; tableRowId: string; cellId: string; tableId: string } | null;
  decision: { kind: string; justification: string | null; carriedFromRunId: string | null } | null;
}
export interface Run extends Named {
  status: string; resultHash: string; verifierVersion: string; conventionsHash: string; isStale: boolean;
  counts: Record<string, number>; coverage: { verified: number; inScope: number };
}
export interface Table extends Named {
  tableId: string; number: string | null; status: string; reasons: string[]; sourceKind: string | null; sourceFile: string;
  appliedProfileId: string | null; population: string | null;
}
export interface Sentence { anchor: string; text: string }
export interface Outline {
  sections: Array<{ anchor: string; heading: string; path: string[] }>;
  paragraphs: Array<{ sectionAnchor: string | null; sentences: Sentence[] }>;
  tables: Table[];
}

export async function read<T>(answer: Promise<APIResponse>, status?: number): Promise<T> {
  const response = await answer;
  const body = await response.text();
  const said = `${response.url()}: ${response.status()} ${body.slice(0, 500)}`;
  if (status === undefined) expect(response.ok(), said).toBe(true);
  else expect(response.status(), said).toBe(status);
  // The gateway answers `null`, nothing declared yet for example, with an empty body.
  return (body === '' ? null : JSON.parse(body)) as T;
}

export const signatory = () => Person.at('scientist', HOME);
export const colleague = () => Person.at('member', HOME);
export const platformAdministrator = () => Person.at('platform', HOME);

/** One report space of its own for each spec, so that no test reads what another one left. */
export class ReportSpace {
  private constructor(readonly person: Person, readonly id: string, readonly name: string) {}

  static async open(person: Person, title: string): Promise<ReportSpace> {
    const name = `${title} ${new Date().toISOString().slice(0, 19)}`;
    const at = `${API}/projects/${person.place.projectId}/report-spaces`;
    const { id } = await read<Named>(person.api.post(at, { data: { name, studyRef: 'AXB-301' } }), 201);
    return new ReportSpace(person, id, name);
  }

  as = (person: Person) => new ReportSpace(person, this.id, this.name);
  path = (rest = '') => `${API}/projects/${this.person.place.projectId}/report-spaces/${this.id}${rest}`;
  page = (rest = '') => `/projects/${this.person.place.projectId}/reports/${this.id}${rest}`;
  get = <T>(rest: string, status?: number) => read<T>(this.person.api.get(this.path(rest)), status);
  post = <T>(rest: string, data?: unknown, status?: number) => read<T>(this.person.api.post(this.path(rest), { data }), status);
  put = <T>(rest: string, data: unknown, status?: number) => read<T>(this.person.api.put(this.path(rest), { data }), status);

  send(rest: string, data: Buffer, name: string): Promise<APIResponse> {
    const headers = { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name) };
    return this.person.api.post(this.path(rest), { data, headers, timeout: READING });
  }

  /** The Word report is stored and read. */
  async addReport(file: string | Buffer, name = 'report.docx'): Promise<Named & { version: number }> {
    const isPath = typeof file === 'string';
    const document = await read<Named & { version: number }>(this.send('/documents', isPath ? fixture(file) : file, isPath ? basename(file) : name));
    await this.untilRead(`/documents/${document.id}`);
    return document;
  }

  async addTables(file: string | Buffer, name = 'tables.zip'): Promise<Named & { version: number }> {
    const isPath = typeof file === 'string';
    const answer = await read<{ delivery: Named & { version: number } }>(this.send('/deliveries', isPath ? fixture(file) : file, isPath ? basename(file) : name));
    await this.untilRead(`/deliveries/${answer.delivery.id}`);
    return answer.delivery;
  }

  private async untilRead(rest: string): Promise<void> {
    const state = async () => (await this.get<{ ingestionStatus: string }>(rest)).ingestionStatus;
    await expect.poll(state, { timeout: READING, message: `reading ${rest}` }).toMatch(/^(ingested|failed)$/);
    expect(await state()).toBe('ingested');
  }

  tables = (deliveryId: string) => this.get<Table[]>(`/deliveries/${deliveryId}/tables`);
  outline = (documentId: string) => this.get<Outline>(`/documents/${documentId}/outline`);
  claims = (runId: string, query = '') => this.get<Claim[]>(`/verification-runs/${runId}/claims${query}`);

  async verify(documentId: string, deliveryId: string, limit = READING): Promise<Run> {
    const { id } = await this.post<Named>('/verification-runs', { documentId, deliveryId }, 202);
    return this.untilVerified(id, limit);
  }

  async untilVerified(id: string, limit = READING): Promise<Run> {
    const run = () => this.get<Run>(`/verification-runs/${id}`);
    await expect.poll(async () => (await run()).status, { timeout: limit }).toMatch(/^(completed|failed)$/);
    const ended = await run();
    expect(ended.status).toBe('completed');
    return ended;
  }

  open = (page: Page, who: string, rest = '', password?: string) => openAs(page, who, this.page(rest), password);
}

export const fixture = (name: string): Buffer => readFileSync(join(FILES, name));

export const countOf = (claims: Claim[], status: string) => claims.filter((claim) => claim.status === status).length;

/** The numbers of the one sentence that holds this text. */
export async function claimsIn(space: ReportSpace, documentId: string, runId: string, text: string): Promise<Claim[]> {
  const { paragraphs } = await space.outline(documentId);
  const found = paragraphs.flatMap(({ sentences }) => sentences).filter((sentence) => sentence.text.includes(text));
  expect(found, `sentences with “${text}”`).toHaveLength(1);
  return (await space.claims(runId)).filter(({ sentenceAnchor }) => sentenceAnchor === found[0].anchor);
}

export async function downloadOf(page: Page, act: () => Promise<void>): Promise<{ name: string; data: Buffer }> {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), act()]);
  return { name: download.suggestedFilename(), data: readFileSync(await download.path()) };
}

export const isPdf = (data: Buffer) => data.subarray(0, 5).toString() === '%PDF-';
export const isZip = (data: Buffer) => data.subarray(0, 2).toString() === 'PK';

/**
 * The first number of this name on the report of the Proof Map. Only the rows near the visible part are drawn, so this
 * scrolls from the top, as a person does, until the number is there.
 */
export async function numberOnReport(page: Page, name: RegExp): Promise<Locator> {
  const report = page.getByTestId('proof-document');
  const number = report.getByRole('button', { name }).first();
  await expect(report.getByRole('button').first()).toBeVisible();
  await report.evaluate((box) => box.scrollTo(0, 0));
  await expect(async () => {
    if (!(await number.count())) await report.evaluate((box) => box.scrollBy(0, box.clientHeight / 2));
    await expect(number).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 60_000 });
  return number;
}
