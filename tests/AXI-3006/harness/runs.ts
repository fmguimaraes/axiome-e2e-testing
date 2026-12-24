import { expect, type APIResponse } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { HOME, Person } from '../../AXI-3009/harness/agents-local';

/** AXI-3105 (epic AXI-3006): runs of agents on the local agents stack, through the public API. */
export const API = '/api/v1';
export const QUESTION = 'Which datasets does this project hold?';
export const ENDED = ['completed', 'failed', 'cancelled'];

export interface Run { id: string; state: string; stateReason: string | null; lastSeq: number }
export interface RunEvent { seq: number; type: string; at: string; detail: Record<string, unknown> }
interface Settings { enabled: boolean; runTokenCap: number | null; monthlyTokenCap: number | null }

export const administrator = () => Person.at('admin', HOME);
export const member = () => Person.at('member', HOME);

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

/** Until the run is in one of these states, or has ended. */
export async function reach(person: Person, id: string, states: string[] = [], timeout = 90_000): Promise<Run> {
  let run = await runOf(person, id);
  await expect.poll(async () => {
    run = await runOf(person, id);
    return states.includes(run.state) || ENDED.includes(run.state);
  }, { timeout, intervals: [300], message: `run ${id} is ${run.state}` }).toBe(true);
  return run;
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

/** Changes the settings of the organisation, and puts them back whatever happens. */
export async function withSettings(change: Partial<Settings>, act: () => Promise<void>): Promise<void> {
  const admin = await administrator();
  const { enabled, runTokenCap, monthlyTokenCap } = await read<Settings>(admin.api.get(`${API}/agent-admin/settings`));
  try {
    await read(admin.api.patch(`${API}/agent-admin/settings`, { data: change }));
    await act();
  } finally {
    await read(admin.api.patch(`${API}/agent-admin/settings`, { data: { enabled, runTokenCap, monthlyTokenCap } }));
    await admin.api.dispose();
  }
}

/**
 * The containers of the stack on this machine. Only with AGENTS_LOCAL_DOCKER=1: these tests stop
 * and start the agent service, so nobody else may be using the stack.
 */
export const MAY_STOP = process.env.AGENTS_LOCAL_DOCKER === '1';
export const NO_DOCKER = 'stops the agent service of the stack on this machine: set AGENTS_LOCAL_DOCKER=1';
const PROJECT = process.env.AGENTS_LOCAL_COMPOSE_PROJECT ?? 'axiome-agents-local';

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' });

const containersOf = (service: string): string[] =>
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
