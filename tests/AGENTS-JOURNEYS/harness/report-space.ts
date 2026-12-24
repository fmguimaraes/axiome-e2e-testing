import { expect, type Locator, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import type { Person } from '../../AXI-3009/harness/agents-local';
import { API, read } from '../../AXI-3006/harness/runs';
import { addressOf, openDrawer } from '../../AXI-3010/harness/drawer';
import type { Study } from '../../AXI-3019/harness/study';

/** The invented report and its tables that the stack is shipped with. What is wrong in them is known: see SCENARIOS.md. */
const FILES = process.env.AGENTS_LOCAL_REPORT_FILES ?? resolve('../axiome-infra/docker/agents-local/report');
export const FILE = {
  firstDraft: resolve(FILES, 'report-draft-1.docx'),
  correctedDraft: resolve(FILES, 'report-draft-2.docx'),
  tables: resolve(FILES, 'tables-delivery-1.zip'),
};

export interface Counts { verified: number; mismatch: number; unmatched: number }
export interface Verification { id: string; status: string; documentVersion: number; counts: Counts | null }
export interface Claim { id: string; text: string; status: string; expectedValues: string[] }

/** The report space of one study, as its person uses it on the screen. The API only says what must be true. */
export class ReportSpace {
  private constructor(private readonly page: Page, private readonly person: Person, private readonly study: Study, readonly id: string) {}

  static async create(page: Page, person: Person, study: Study, name: string): Promise<ReportSpace> {
    await page.goto(addressOf({ project: study }, '/reports'));
    await page.getByTestId('report-space-new').click();
    await page.getByTestId('report-space-create-page').getByLabel('Name').fill(name);
    await page.getByTestId('report-space-create').click();
    await expect(page.getByTestId('report-space-page')).toBeVisible();
    const id = /\/reports\/([0-9a-f-]{36})/.exec(page.url())?.[1];
    expect(id, page.url()).toBeTruthy();
    return new ReportSpace(page, person, study, id!);
  }

  private get at() { return `${API}/projects/${this.study.id}/report-spaces/${this.id}`; }
  readBack = <T>(path: string): Promise<T> => read<T>(this.person.api.get(`${this.at}/${path}`));
  file = (path: string) => this.person.api.get(`${this.at}/${path}`);

  /** Opens the space at this tab, with the drawer beside it. */
  async open(tab: string): Promise<void> {
    await this.page.goto(addressOf({ project: this.study }, `/reports/${this.id}?tab=${tab}`));
    await expect(this.page.getByTestId(`report-tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
    await openDrawer(this.page);
  }

  uploadReport = (file: string, version: number) => this.upload('documents', 'document', file, version);
  uploadTables = (file: string, version: number) => this.upload('deliveries', 'delivery', file, version);

  private async upload(tab: string, kind: string, file: string, version: number): Promise<void> {
    await this.open(tab);
    if (version > 1) await this.page.getByTestId('report-upload-toggle').click();
    await this.page.getByTestId(`${kind}-upload`).locator('input[type="file"]').setInputFiles(file);
    const row = this.page.getByTestId(new RegExp(`^${kind}-row-`)).filter({ hasText: `v${version}` });
    await expect(row.getByTestId('ingestion-status')).toHaveText('Read', { timeout: 180_000 });
  }

  /** Presses Verify, waits for the counts of this report version on the screen, and gives back what the server keeps. */
  async verify(documentVersion: number): Promise<Verification & { counts: Counts }> {
    await this.open('verification');
    await this.page.getByRole('button', { name: 'Verify', exact: true }).click();
    const row = this.row(documentVersion);
    await expect(row.getByRole('link', { name: 'Open Proof Map' })).toBeVisible({ timeout: 180_000 });
    const run = (await this.readBack<Verification[]>('verification-runs')).find((each) => each.documentVersion === documentVersion)!;
    expect(run.status).toBe('completed');
    return { ...run, counts: run.counts! };
  }

  private row = (documentVersion: number): Locator =>
    this.page.getByTestId('verification-run').filter({ hasText: `Report version ${documentVersion}` });

  async openProofMap(documentVersion: number): Promise<void> {
    await this.open('verification');
    await this.row(documentVersion).getByRole('link', { name: 'Open Proof Map' }).click();
    await expect(this.page.getByTestId('proof-document')).toBeVisible();
  }

  /** The number on the report. Only the part of the report that is looked at is drawn, so the person scrolls to it. */
  async findNumber(name: RegExp): Promise<Locator> {
    const report = this.page.getByTestId('proof-document');
    const number = report.getByRole('button', { name });
    await report.hover();
    await expect(async () => {
      if (!(await number.count())) await this.page.mouse.wheel(0, 500);
      await expect(number).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 60_000 });
    return number;
  }

  claims = (runId: string, status: string) => this.readBack<Claim[]>(`verification-runs/${runId}/claims?status=${status}`);
}
