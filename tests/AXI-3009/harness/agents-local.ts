import { expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { API_BASE_URL } from '../../../config/env';
import { skipTours } from '../../AXI-1904/harness/tours';

/**
 * AXI-3117 (epic AXI-3009): the accounts and the data of the local agents stack
 * (`axiome-infra/docs/agents-local-testing.md`), which seeds them by these names.
 */
export const PASSWORD = process.env.AGENTS_LOCAL_PASSWORD?.trim() ?? '';
export const NO_STACK = 'needs the local agents stack: set AGENTS_LOCAL_PASSWORD, and BASE_URL and API_BASE_URL to its address';

export const HOME = { organization: 'Harbour Test Institute', workspace: 'Harbour workspace', project: 'Arm comparison study' };
export const ELSEWHERE = { organization: 'Second Test Company', workspace: 'Second workspace', project: 'Private project of the second company' };

interface Named { id: string; name: string }
interface Place { organizationId: string; workspaceId: string; projectId: string }
export interface Hit { layer: string; type: string; id: string; excerpt: string }

export const addressOf = (who: string) => `${who}@agents.local`;

export async function signIn(who: string, headers: Record<string, string> = {}, password = PASSWORD): Promise<APIRequestContext> {
  const door = await request.newContext({ baseURL: API_BASE_URL });
  const answer = await door.post('/api/v1/auth/login', { data: { email: addressOf(who), password } });
  expect(answer.ok(), `sign-in of ${who}: ${answer.status()}`).toBe(true);
  const { accessToken } = (await answer.json()) as { accessToken: string };
  await door.dispose();
  return request.newContext({ baseURL: API_BASE_URL, extraHTTPHeaders: { Authorization: `Bearer ${accessToken}`, ...headers } });
}

export async function findIn(api: APIRequestContext, path: string, name: string): Promise<string> {
  const answer = await api.get(`/api/v1${path}`);
  expect(answer.ok(), `${path}: ${answer.status()}`).toBe(true);
  const body = (await answer.json()) as Named[] | { data: Named[] };
  const found = (Array.isArray(body) ? body : body.data).find((each) => each.name === name);
  expect(found, `the stack holds no “${name}”`).toBeTruthy();
  return found!.id;
}

export const inside = (organizationId: string, workspaceId: string) => ({ 'X-Organization-Id': organizationId, 'X-Workspace-Id': workspaceId });

/** One person at work in one project, through the public API. */
export class Person {
  private constructor(readonly who: string, readonly api: APIRequestContext, readonly place: Place) {}

  static async at(who: string, names: typeof HOME, password = PASSWORD): Promise<Person> {
    const platform = await signIn('platform');
    const organizationId = await findIn(platform, `/organizations?search=${encodeURIComponent(names.organization)}`, names.organization);
    const workspaceId = await findIn(platform, `/workspaces?ownerOrganizationId=${organizationId}&limit=100`, names.workspace);
    await platform.dispose();
    const api = await signIn(who, inside(organizationId, workspaceId), password);
    const projectId = await findIn(api, `/projects?workspaceId=${workspaceId}&limit=100`, names.project);
    return new Person(who, api, { organizationId, workspaceId, projectId });
  }

  static scientist = () => Person.at('scientist', HOME);
  static outsider = () => Person.at('outsider', ELSEWHERE);

  private memory = (path: string, projectId = this.place.projectId) => `/api/v1/projects/${projectId}/memory/${path}`;

  async addNote(text: string): Promise<string> {
    const answer = await this.api.post(this.memory('notes'), { data: { text } });
    expect(answer.status(), await answer.text()).toBe(201);
    return ((await answer.json()) as { id: string }).id;
  }

  async deleteNote(id: string): Promise<void> {
    expect((await this.api.delete(this.memory(`notes/${id}`))).ok()).toBe(true);
  }

  async noteIds(): Promise<string[]> {
    const answer = await this.api.get(`${this.memory('notes')}?page=1&limit=100`);
    return ((await answer.json()) as { data: Array<{ id: string }> }).data.map(({ id }) => id);
  }

  /** The papers whose file has this name are removed: a run that stopped half-way leaves none. */
  async removePapers(fileName: string): Promise<void> {
    const answer = await this.api.get(`${this.memory('papers')}?page=1&limit=100`);
    const { data } = (await answer.json()) as { data: Array<{ id: string; fileName: string }> };
    for (const { id } of data.filter((paper) => paper.fileName === fileName)) await this.api.delete(this.memory(`papers/${id}`));
  }

  search(query: string, projectId?: string) {
    return this.api.get(`${this.memory('search', projectId)}?query=${encodeURIComponent(query)}&limit=20`);
  }

  async hits(query: string): Promise<Hit[]> {
    const answer = await this.search(query);
    expect(answer.status(), await answer.text()).toBe(200);
    return ((await answer.json()) as { hits: Hit[] }).hits;
  }
}

/** A word no earlier run has written, so that a search finds what this test made and nothing else. */
export const newWord = (): string => `q${randomUUID().replaceAll('-', '')}`;

/** The address as the application writes it. Without the workspace in it, a new session cannot open a project. */
const inHome = (path: string) => (path.startsWith('/projects/') ? `/harbour-test-institute/harbour-workspace/arm-comparison-study${path}` : path);

/** Who each page is signed in as: the sign-in page sends someone who already is straight on. */
const signedIn = new WeakMap<Page, string>();

/** On a fresh stack the welcome tour starts by itself and leaves the page a test has opened. */
const withoutTours = new Set<string>();

async function closeTours(who: string, password: string): Promise<void> {
  if (withoutTours.has(who)) return;
  const api = await signIn(who, {}, password);
  await skipTours(api);
  await api.dispose();
  withoutTours.add(who);
}

export async function openAs(page: Page, who: string, path: string, password = PASSWORD): Promise<void> {
  if (signedIn.get(page) === who) return void (await page.goto(inHome(path)));
  await closeTours(who, password);
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(addressOf(who));
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  signedIn.set(page, who);
  await page.goto(inHome(path));
}

export async function searchOnPage(page: Page, text: string): Promise<void> {
  await page.getByRole('searchbox', { name: 'Search what this project knows' }).fill(text);
  await page.getByRole('search').getByRole('button', { name: 'Search' }).click();
  await expect(page.getByTestId('memory-search-results')).toBeVisible();
}
