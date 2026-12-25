import { expect, type APIResponse, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { HOME, openAs, Person, signIn } from '../../AXI-3009/harness/agents-local';

/** AXI-3105 (epic AXI-3006): runs of agents on the local agents stack, through the public API. */
export const API = '/api/v1';
export const QUESTION = 'Which datasets does this project hold?';
export const ENDED = ['completed', 'failed', 'cancelled'];

export interface Run { id: string; state: string; stateReason: string | null; lastSeq: number }
export interface RunEvent {
  seq: number; type: string; detail: Record<string, unknown>;
  payloadHash: string; actor: { kind: string; id: string }; createdAt: string;
}
export interface Settings {
  enabled: boolean; runTokenCap: number | null; monthlyTokenCap: number | null;
  monthlyCostCapUsd: string | null; alertThresholdPercent: number; retentionMonths: number;
}

export const administrator = () => Person.at('admin', HOME);
export const member = () => Person.at('member', HOME);

/** Opens this address as the administrator, who signs in once for each test. */
export async function adminAt(page: Page, path: string): Promise<void> {
  if (page.url().startsWith('http')) await page.goto(path);
  else await openAs(page, 'admin', path);
}

export const listOf = <T>(answer: T[] | { data: T[] }): T[] => (Array.isArray(answer) ? answer : answer.data);

export async function read<T>(answer: APIResponse | Promise<APIResponse>): Promise<T> {
  const response = await answer;
  expect(response.ok(), `${response.url()}: ${response.status()} ${await response.text()}`).toBe(true);
  return (await response.json()) as T;
}

export function runBody(projectId: string, mode = 'ask', skillId = 'none', userMessage = QUESTION) {
  const pageContext = { version: 1, route: 'projects/detail', scope: { projectId }, entities: [], selection: [], mentions: [], tools: [] };
  return { clientRequestId: randomUUID(), projectId, mode, skillId, userMessage, pageContext };
}

export const start = (person: Person, mode?: string, skillId?: string, message?: string) =>
  read<Run>(person.api.post(`${API}/agent-runs`, { data: runBody(person.place.projectId, mode, skillId, message) }));

export const runOf = (person: Person, id: string) => read<Run>(person.api.get(`${API}/agent-runs/${id}`));

export const eventsOf = async (person: Person, id: string) =>
  (await read<{ events: RunEvent[] }>(person.api.get(`${API}/agent-runs/${id}/events?afterSeq=0`))).events;

const wasCapped = ({ state, stateReason }: Run) => state === 'paused' && !!stateReason?.endsWith('_cap_reached');
const described = ({ id, state, stateReason }: Run) => `run ${id} is ${state}${stateReason ? ` (${stateReason})` : ''}`;

/** Until the run is in one of these states, or has ended. A limit nobody waits for is told at once: no such run goes on by itself. */
export async function reach(person: Person, id: string, states: string[] = [], timeout = 90_000): Promise<Run> {
  const until = Date.now() + timeout;
  for (;;) {
    const run = await runOf(person, id);
    if (states.includes(run.state) || ENDED.includes(run.state)) return run;
    const awaited = [...states, ...ENDED].join(', ');
    if (wasCapped(run)) throw new Error(`${described(run)}: it stopped at a limit, while the test waits for ${awaited}`);
    if (Date.now() > until) throw new Error(`${described(run)} after ${timeout / 1000} s, while the test waits for ${awaited}`);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

/** “Do it”: the plan is accepted, and the run ends with its proposals waiting. */
export async function propose(person: Person, message: string): Promise<Run> {
  const { id } = await start(person, 'do_it', 'update-this-project', message);
  expect((await reach(person, id, ['awaiting_approval'])).state).toBe('awaiting_approval');
  await read(person.api.post(`${API}/agent-runs/${id}/accept-plan`));
  return reach(person, id);
}

export const proposalsOf = async (person: Person, runId: string) =>
  listOf(await read<{ data: Array<{ id: string; status: string }> }>(person.api.get(`${API}/workspaces/${person.place.workspaceId}/agent-proposals?runId=${runId}`)));

export const approve = (person: Person, proposalId: string) =>
  person.api.post(`${API}/workspaces/${person.place.workspaceId}/agent-proposals/${proposalId}/decisions`, { data: { action: 'approve' } });

export const projectOf = (person: Person) =>
  read<{ description: string; version: number }>(person.api.get(`${API}/projects/${person.place.projectId}`));

/** A question about one project, in Ask. */
export const ask = (person: Person, projectId: string, message: string, skillId = 'none') =>
  read<Run>(person.api.post(`${API}/agent-runs`, { data: runBody(projectId, 'ask', skillId, message) }));

export const steer = (person: Person, id: string, act: 'pause' | 'resume' | 'cancel' | 'accept-plan') =>
  person.api.post(`${API}/agent-runs/${id}/${act}`);

export const ofType = (events: RunEvent[], type: string) => events.filter((each) => each.type === type);

/** The states a run went through, with the reason of each change. */
export const changesOf = async (person: Person, id: string) =>
  ofType(await eventsOf(person, id), 'state_changed').map(({ detail }) => ({ to: detail.to, reason: detail.reason ?? null }));

/** Until the model of this run has begun to think. A rehearsal of a long step then lasts 21 seconds. */
export const thinking = (person: Person, id: string) => reach(person, id, ['planning', 'acting'], 30_000);

export const settingsOf = (admin: Person) => read<Settings>(admin.api.get(`${API}/agent-admin/settings`));
export const changeSettings = (admin: Person, data: Partial<Settings>) =>
  read<Settings>(admin.api.patch(`${API}/agent-admin/settings`, { data }));

/** Whatever the test does to the settings of the organisation, they are put back. */
export async function keepingSettings(act: (admin: Person) => Promise<void>): Promise<void> {
  const admin = await administrator();
  const { enabled, runTokenCap, monthlyTokenCap, monthlyCostCapUsd, alertThresholdPercent, retentionMonths } = await settingsOf(admin);
  try {
    await act(admin);
  } finally {
    await changeSettings(admin, { enabled, runTokenCap, monthlyTokenCap, monthlyCostCapUsd, alertThresholdPercent, retentionMonths });
    await admin.api.dispose();
  }
}

export const withSettings = (change: Partial<Settings>, act: () => Promise<void>): Promise<void> =>
  keepingSettings(async (admin) => {
    await changeSettings(admin, change);
    await act();
  });

/** Whatever the test does to the stop of the whole platform, it is released. */
export async function releasingPlatform(act: (stop: (reason: string) => Promise<unknown>) => Promise<void>): Promise<void> {
  const platform = await signIn('platform');
  const put = (stopped: boolean, reason: string) => read(platform.put(`${API}/agent-platform/switch`, { data: { stopped, reason } }));
  try {
    await act((reason) => put(true, reason));
  } finally {
    await put(false, 'End of the test');
    await platform.dispose();
  }
}

/**
 * The containers of the stack on this machine. Only with AGENTS_LOCAL_DOCKER=1: these tests stop
 * and start the agent service, so nobody else may be using the stack.
 */
export const MAY_STOP = process.env.AGENTS_LOCAL_DOCKER === '1';
export const NO_DOCKER = 'stops the agent service of the stack on this machine: set AGENTS_LOCAL_DOCKER=1';
const PROJECT = process.env.AGENTS_LOCAL_COMPOSE_PROJECT ?? 'axiome-agents-local';

export const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' });

export const containersOf = (service: string): string[] =>
  docker('ps', '-aq', '--filter', `label=com.docker.compose.project=${PROJECT}`, '--filter', `label=com.docker.compose.service=${service}`).split('\n').filter(Boolean);

export function container(act: 'stop' | 'start' | 'kill', service: string): void {
  const found = containersOf(service);
  expect(found.length, `no container of ${service} in ${PROJECT}`).toBeGreaterThan(0);
  docker(act, ...found);
}

/** Starts the agent service again, and waits until it answers. */
export async function startAgents(person: Person): Promise<void> {
  container('start', 'agents');
  await expect.poll(async () => (await person.api.get(`${API}/agent-runs?limit=1`)).status(), { timeout: 90_000 }).toBe(200);
}

/** The drawer opens on an unfinished run, and takes no new question before it ends. */
export async function endOpenRuns(person: Person): Promise<void> {
  const runs = listOf(await read<{ data: Run[] }>(person.api.get(`${API}/agent-runs?limit=50`)));
  for (const { id, state } of runs) if (!ENDED.includes(state)) await person.api.post(`${API}/agent-runs/${id}/cancel`);
}
