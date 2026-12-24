import { expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Person } from '../../AXI-3009/harness/agents-local';
import { API, listOf, read } from '../../AXI-3006/harness/runs';

/** AXI-3110: what leaves the platform, read back as text. */
export interface Named { id: string; name: string }
export const NO_READERS = 'reads PDF and zip files with pdftotext and unzip, which this machine lacks';

export function hasReaders(): boolean {
  try {
    execFileSync('sh', ['-c', 'command -v pdftotext && command -v unzip'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** The files are read in a folder of their own, which is removed. */
function inFolder<T>(content: Buffer, readIt: (file: string) => T): T {
  const folder = mkdtempSync(join(tmpdir(), 'axi-3110-'));
  try {
    const file = join(folder, 'export');
    writeFileSync(file, content);
    return readIt(file);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

/** Where a line breaks says nothing, so texts are compared without their spaces. */
export const unspaced = (text: string) => text.replace(/\s+/g, '');
export const textOfPdf = (content: Buffer) =>
  unspaced(inFolder(content, (file) => execFileSync('pdftotext', ['-raw', file, '-'], { encoding: 'utf8' })));
export const fromZip = (content: Buffer, name: string) => inFolder(content, (file) => execFileSync('unzip', ['-p', file, name]));
/** The words of one part of a Word document, without its tags. */
export const wordsOf = (document: Buffer, part: string) => unspaced(fromZip(document, part).toString('utf8').replace(/<[^>]+>/g, ''));

/** Asked for at once, and made a little later. */
async function downloaded(person: Person, path: string): Promise<Buffer> {
  const ask = () => person.api.get(`${API}/exports/${path}/download`);
  await expect.poll(async () => (await ask()).status(), { timeout: 90_000, intervals: [1000], message: path }).toBe(200);
  return (await ask()).body();
}

type Mode = 'sponsor' | 'publication';

export const previewOf = async (person: Person, versionId: string, renderMode: Mode = 'sponsor') =>
  (await read<{ html: string }>(person.api.get(`${API}/exports/sponsor/${versionId}/preview?renderMode=${renderMode}`))).html;

export async function sponsorPdf(person: Person, publishedVersionId: string, renderMode: Mode = 'sponsor'): Promise<string> {
  const data = { publishedVersionId, renderMode, skipCache: renderMode === 'publication' };
  const { id } = await read<Named>(person.api.post(`${API}/exports/sponsor`, { data }));
  return textOfPdf(await downloaded(person, `packages/${id}`));
}

/** The export of a saved view: its figure as JSON, or its report as a PDF. */
export async function viewExport(person: Person, snapshotId: string, reportFlag: boolean): Promise<string> {
  const { id } = await read<Named>(person.api.post(`${API}/exports`, { data: { snapshotId, format: 'pdf', reportFlag } }));
  const content = await downloaded(person, id);
  return reportFlag ? textOfPdf(content) : content.toString('utf8');
}

export async function packageOf(person: Person, snapshotId: string): Promise<{ manifest: string; pdf: string }> {
  const data = { snapshotId, packageType: 'full_package', skipCache: true };
  const { id } = await read<Named>(person.api.post(`${API}/exports/packages`, { data }));
  const zip = await downloaded(person, `packages/${id}`);
  return { manifest: fromZip(zip, 'snapshot_manifest.json').toString('utf8'), pdf: textOfPdf(fromZip(zip, 'report.pdf')) };
}

export const versionOf = async (person: Person, analysisId: string) =>
  listOf(await read<Named[]>(person.api.get(`${API}/view-analyses/${analysisId}/published-versions`)))[0].id;

/** The audit report of one piece of evidence: its parts, as text. */
export async function auditReport(person: Person, evidenceId: string): Promise<{ manifest: string; markdown: string; pdf: string }> {
  const answer = await person.api.get(`${API}/view-analyses/evidences/${evidenceId}/versions/1/audit-report?includeSource=false`);
  expect(answer.ok(), String(answer.status())).toBe(true);
  const zip = await answer.body();
  const text = (name: string) => fromZip(zip, name).toString('utf8');
  return { manifest: text('*manifest.json'), markdown: text('*report.md'), pdf: textOfPdf(fromZip(zip, '*report.pdf')) };
}
