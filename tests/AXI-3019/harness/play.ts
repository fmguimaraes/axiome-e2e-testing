import { expect } from '@playwright/test';
import { API, ENDED, listOf, read, runOf, type Run } from '../../AXI-3006/harness/runs';
import type { Person } from '../../AXI-3009/harness/agents-local';

/** AXI-3019: a supervised run, seen as the places where it stops for its person. */
export interface Texts { en: string; fr: string }
export interface Option { id: string; value: unknown; label: Texts; reason?: string | null }
export interface Item { id: string; text: Texts; options: Option[]; noneAllowed: boolean }
export interface Question {
  id: string; kind: 'options' | 'checkpoint'; stepId: string; number: number | null; of: number | null; summary: string | null; items: Item[];
  answer: null | { outcome: string; choices: Array<{ itemId: string; optionId: string | null }> };
}
export interface Proposal { id: string; status: string; toolId: string; createdAt: string; madeBy: { skillId: string } }
export interface PlanStep { id: string; title: string; tools: Array<{ id: string; tier?: string }> }
export interface Stop { at: 'options' | 'checkpoint' | 'plan' | 'proposal' | 'end'; run: Run; question?: Question; proposal?: Proposal }
export type Choose = (question: Question) => Array<{ itemId: string; optionId: string | null }>;

export const questionsOf = async (person: Person, runId: string) =>
  (await read<{ questions: Question[] }>(person.api.get(`${API}/agent-runs/${runId}/questions`))).questions;

export const planOf = (person: Person, runId: string) => read<{ steps: PlanStep[] }>(person.api.get(`${API}/agent-runs/${runId}/plan`));

export const answerOf = async (person: Person, runId: string) =>
  read<{ text: string; sources: Array<{ type: string; id: string }> }>(person.api.get(`${API}/agent-runs/${runId}/answer`));

const proposalsAt = (person: Person) => `${API}/workspaces/${person.place.workspaceId}/agent-proposals`;

export const proposals = async (person: Person, runId: string) =>
  listOf(await read<{ data: Proposal[] }>(person.api.get(`${proposalsAt(person)}?runId=${runId}&limit=50`))).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export const proposalInFull = (person: Person, id: string) =>
  read<{ dryRun: { before: unknown; after: unknown }; decisions: Array<{ outcome: string; entity: { kind: string; id: string } | null }> }>(person.api.get(`${proposalsAt(person)}/${id}`));

export const reply = (person: Person, runId: string, questionId: string, data: object) =>
  person.api.post(`${API}/agent-runs/${runId}/questions/${questionId}/answer`, { data });

export const decide = (person: Person, id: string, action: 'approve' | 'reject') =>
  person.api.post(`${proposalsAt(person)}/${id}/decisions`, { data: action === 'approve' ? { action } : { action, reason: 'Declined by the test' } });

async function look(person: Person, id: string): Promise<Stop | null> {
  const run = await runOf(person, id);
  const proposal = (await proposals(person, id)).find(({ status }) => status === 'proposed');
  if (ENDED.includes(run.state)) return proposal ? { at: 'proposal', run, proposal } : { at: 'end', run };
  if (run.state === 'paused' && proposal) return { at: 'proposal', run, proposal };
  if (run.state !== 'awaiting_approval') return null;
  if (run.stateReason === 'plan_submitted') return { at: 'plan', run };
  const question = (await questionsOf(person, id)).find(({ answer }) => !answer);
  return question ? { at: question.kind, run, question } : null;
}

/** The next place where the run waits for its person, or its end. */
export async function nextStop(person: Person, id: string, timeout = 90_000): Promise<Stop> {
  let stop: Stop | null = null;
  await expect.poll(async () => (stop = await look(person, id)) !== null, { timeout, intervals: [300], message: `run ${id} neither stops nor ends` }).toBe(true);
  return stop!;
}

export const firstOption: Choose = ({ items }) => items.map(({ id, options }) => ({ itemId: id, optionId: options[0].id }));

/** Picks the option with this value wherever it is offered, and the first one elsewhere. */
export const prefer = (...values: unknown[]): Choose => ({ items }) =>
  items.map(({ id, options }) => ({ itemId: id, optionId: (options.find(({ value }) => values.includes(value)) ?? options[0]).id }));

/** Goes on from one stop as a person who agrees would. */
export async function agree(person: Person, stop: Stop, choose: Choose = firstOption): Promise<void> {
  const { at, run, question, proposal } = stop;
  if (at === 'plan') await read(person.api.post(`${API}/agent-runs/${run.id}/accept-plan`));
  if (at === 'proposal') await read(decide(person, proposal!.id, 'approve'));
  if (at === 'checkpoint') await read(reply(person, run.id, question!.id, { outcome: 'approved' }));
  if (at === 'options') await read(reply(person, run.id, question!.id, { outcome: 'chosen', choices: choose(question!) }));
}

/** Agrees with everything until this stop, or to the end. What it passed is given back, the last one included. */
export async function playUntil(person: Person, id: string, until: Stop['at'] = 'end', choose: Choose = firstOption): Promise<Stop[]> {
  const passed: Stop[] = [];
  for (;;) {
    const stop = await nextStop(person, id);
    passed.push(stop);
    if (stop.at === until || stop.at === 'end') return passed;
    await agree(person, stop, choose);
  }
}

export const cancel = (person: Person, id: string) => person.api.post(`${API}/agent-runs/${id}/cancel`);
