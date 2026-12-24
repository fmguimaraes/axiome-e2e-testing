import { expect } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Person } from '../../AXI-3009/harness/agents-local';
import { administrator, API, eventsOf, listOf, reach, read, type Run, type RunEvent } from '../../AXI-3006/harness/runs';

/** AXI-3007: tools as an organisation governs them, and as a run uses them. Public API only. */
export interface ServedTool {
  id: string;
  version: number;
  tier: string;
  title: string;
  description: string;
  closedBecause: string | null;
  permissions: string[];
  permissionsAny: string[];
  skills: Array<{ id: string; title: { en: string } }>;
  removedFrom: Array<{ roleId: string; changedBy: string }>;
}
export interface ServedCatalogue { catalogueVersion: string; tools: ServedTool[] }
export interface Proposal {
  id: string;
  status: string;
  toolId: string;
  dryRun: { available: boolean; note: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> };
}
interface Question {
  id: string;
  kind: 'options' | 'checkpoint';
  answer: unknown;
  items: Array<{ id: string; options: Array<{ id: string; label: { en: string } }> }>;
}

/**
 * The skills as their owners wrote them, in the newest version of each: what the application says of a skill is
 * compared with the files, not with another answer of the application.
 */
const AGENTS = process.env.AXIOME_AGENTS_DIR ?? resolve('../../axiome-agents');
const SKILL_FOLDERS = ['src/skills/system', 'src/drafting/skills'].map((folder) => join(AGENTS, folder));
export const HAS_MANIFESTS = SKILL_FOLDERS.every((folder) => existsSync(folder));
export const NO_MANIFESTS = `reads the skills of axiome-agents: set AXIOME_AGENTS_DIR (${SKILL_FOLDERS.join(', ')})`;
interface SkillManifest { id: string; title: { en: string }; allowed_tools: string[] }

export function skillsWith(toolId: string): SkillManifest[] {
  const newest = (folder: string) => readdirSync(folder).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)!;
  return SKILL_FOLDERS.flatMap((all) => readdirSync(all).map((folder) => join(all, folder)))
    .map((folder) => JSON.parse(readFileSync(join(folder, newest(folder)), 'utf8')) as SkillManifest)
    .filter(({ allowed_tools: tools }) => tools.includes(toolId));
}

/** The role the stack gives to those of its accounts who work with agents. */
export const AGENT_ROLE = 'Scientist with agents';
export const RENAME = 'update-this-project';

export const servedTools = (admin: Person) => read<ServedCatalogue>(admin.api.get(`${API}/agent-tools`));

export async function roleId(admin: Person, name = AGENT_ROLE): Promise<string> {
  const roles = listOf(await read<Array<{ id: string; name: string }>>(admin.api.get(`${API}/roles?limit=100`)));
  const found = roles.find((role) => role.name === name);
  expect(found, `no role “${name}”`).toBeTruthy();
  return found!.id;
}

export const allow = (person: Person, toolId: string, role: string, body: object) =>
  person.api.put(`${API}/agent-tools/${toolId}/roles/${role}`, { data: body });

/** While `act` runs, the organisation has taken the tool away from the role. `take` does it, at the moment `act` chooses. */
export async function takingAway(toolId: string, act: (take: () => Promise<void>) => Promise<void>): Promise<void> {
  const admin = await administrator();
  const role = await roleId(admin);
  try {
    await act(async () => void (await read(allow(admin, toolId, role, { allowed: false }))));
  } finally {
    await read(allow(admin, toolId, role, { allowed: true }));
    await admin.api.dispose();
  }
}

export const callsOf = (events: RunEvent[]) => events.filter(({ type }) => type === 'tool_call').map(({ detail }) => detail);
export const namesOf = (events: RunEvent[]) => callsOf(events).map(({ tool }) => tool);
export const refusalsOf = (events: RunEvent[]) =>
  events.filter(({ type, detail }) => type === 'tool_result' && detail.outcome === 'refused').map(({ detail }) => detail);

/** Waits for an event of the run while it works. Looks often: what follows has to happen before the next step. */
export async function seen(person: Person, runId: string, happened: (events: RunEvent[]) => boolean): Promise<void> {
  await expect.poll(async () => happened(await eventsOf(person, runId)), { timeout: 30_000, intervals: [60] }).toBe(true);
}

/** Answers what a supervised run asks: the option whose label is wanted, else the first; every checkpoint is approved. */
export async function goOn(person: Person, runId: string, wanted: string[] = []): Promise<Run> {
  for (;;) {
    const run = await reach(person, runId, ['awaiting_approval']);
    const { questions } = await read<{ questions: Question[] }>(person.api.get(`${API}/agent-runs/${runId}/questions`));
    const open = questions.find(({ answer }) => answer === null);
    if (run.state !== 'awaiting_approval' || !open) return run;
    await read(person.api.post(`${API}/agent-runs/${runId}/questions/${open.id}/answer`, { data: answerTo(open, wanted) }));
  }
}

function answerTo({ kind, items }: Question, wanted: string[]) {
  if (kind === 'checkpoint') return { outcome: 'approved' };
  const pick = (options: Question['items'][number]['options']) => options.find(({ label }) => wanted.includes(label.en)) ?? options[0];
  return { outcome: 'chosen', choices: items.map(({ id, options }) => ({ itemId: id, optionId: pick(options).id })) };
}

const proposalAt = (person: Person, id: string) => `${API}/workspaces/${person.place.workspaceId}/agent-proposals/${id}`;
export const proposalOf = (person: Person, id: string) => read<Proposal>(person.api.get(proposalAt(person, id)));
export const reject = (person: Person, id: string) =>
  read(person.api.post(`${proposalAt(person, id)}/decisions`, { data: { action: 'reject', reason: 'End of the test' } }));

/** Deletes the project at the end, whatever happens. */
export async function withProject(person: Person, act: (id: string) => Promise<void>): Promise<void> {
  const data = { name: `Tool registry test ${Date.now()}`, workspaceId: person.place.workspaceId };
  const { id } = await read<{ id: string }>(person.api.post(`${API}/projects`, { data }));
  try {
    await act(id);
  } finally {
    await person.api.delete(`${API}/projects/${id}`);
  }
}

/** Empty analyses of a dataset of the workspace, each with a description of 1000 characters. They go with their project. */
export async function addAnalyses(person: Person, projectId: string, names: string[]): Promise<void> {
  const [{ datasetId }] = await read<Array<{ datasetId: string }>>(person.api.get(`${API}/projects/${person.place.projectId}/datasets`));
  const description = 'Written by an automated test. '.repeat(40).slice(0, 1000);
  for (const name of names) await read(person.api.post(`${API}/view-analyses`, { data: { projectId, datasetId, name, description } }));
}
