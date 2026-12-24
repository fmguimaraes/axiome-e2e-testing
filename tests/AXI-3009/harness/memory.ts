import { expect, type Locator, type Page } from '@playwright/test';
import { API, read } from '../../AXI-3006/harness/runs';
import { addressOf, enter } from '../../AXI-3010/harness/drawer';
import type { World } from '../../AXI-3010/harness/world';
import type { Person } from './agents-local';

/** AXI-3009: what one project of a test remembers, on the page and through the public API. */
type Tab = 'decisions' | 'papers' | 'notes';
export interface PaperFile { name: string; mimeType: string; buffer: Buffer }
interface Paper { id: string; fileName: string; status: string; reason: string | null; pageCount: number | null }

export const memoryOf = (projectId: string, path: string) => `${API}/projects/${projectId}/memory/${path}`;

export async function openMemory(page: Page, world: World, who = world.who, tab: Tab = 'notes'): Promise<void> {
  await enter(page, { who });
  await page.goto(addressOf(world, `/knowledge?tab=${tab}`));
  await expect(page.getByRole('searchbox', { name: 'Search what this project knows' })).toBeVisible();
}

export const noteWith = (page: Page, words: string): Locator => page.getByTestId('memory-note').filter({ hasText: words });

/** Sent as the page sends it: the file as it is, with the answer to the question about patient listings. */
export async function addPaper({ api, place }: Person, { name, buffer }: PaperFile): Promise<string> {
  const headers = { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name) };
  const answer = await api.post(`${memoryOf(place.projectId, 'papers')}?containsPatientListings=false`, { data: buffer, headers });
  expect(answer.status(), await answer.text()).toBe(201);
  return ((await answer.json()) as { paper: Paper }).paper.id;
}

/** The same on the open page of papers, by hand. */
export async function addOnPage(page: Page, file: PaperFile): Promise<Locator> {
  await page.getByRole('button', { name: 'Add a paper' }).click();
  await page.getByTestId('memory-paper-file').setInputFiles(file);
  await page.getByRole('radio', { name: 'No, it does not' }).check();
  await page.getByRole('button', { name: 'Add the paper' }).click();
  return paperNamed(page, file.name);
}

export const paperNamed = (page: Page, name: string): Locator => page.getByTestId('memory-paper').filter({ hasText: name });

/** Removes it on the page, and answers the question that comes first. */
export async function removeOnPage(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: `Remove ${name}` }).click();
  await page.getByRole('button', { name: 'Remove the paper' }).click();
  await expect(paperNamed(page, name)).toHaveCount(0, { timeout: 30_000 });
}

export const textFile = (name: string, text: string): PaperFile => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

const WAITS = ['uploading', 'queued', 'indexing'];

/** Until it is searchable, or the platform has said why not. */
export async function indexed({ api, place }: Person, id: string, timeout = 150_000): Promise<Paper> {
  let paper: Paper | undefined;
  await expect.poll(async () => {
    paper = await read<Paper>(api.get(memoryOf(place.projectId, `papers/${id}`)));
    return WAITS.includes(paper.status);
  }, { timeout, intervals: [1_000] }).toBe(false);
  return paper!;
}
