import { expect, type APIResponse } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { HOME, newWord, Person, signIn, inside, PASSWORD } from '../../AXI-3009/harness/agents-local';
import { API, listOf, reach, read, runBody, type Run } from '../../AXI-3006/harness/runs';

/** AXI-3008: proposals of agents on the local agents stack, each on a study its test made. */
export interface Decision {
  outcome: string; decidedBy: string | null; reason: string | null; versionId: string | null;
  decidedAt: string; entity: { kind: string; id: string } | null;
}
export interface Version { id: string; author: string; input: { id?: string; projectId?: string; body: Record<string, unknown> }; createdBy: string }
export interface Proposal {
  id: string; status: string; toolId: string; toolVersion: string; runId: string; requestedBy: string; projectId: string;
  expiresAt: string; createdAt: string; dryRun: { before: Record<string, unknown>; after: Record<string, unknown> }; versions: Version[]; decisions: Decision[];
  affectsOtherProjects?: { count: number };
  application: { state: string; reason: string | null } | null;
  madeBy: { skillId: string; modelId: string };
}
export interface Study { id: string; name: string; description: string; version: number }
export interface Proposed { run: Run; proposal: Proposal }

export const BEFORE = 'Before the assistant.';
export const administrator = () => Person.at('admin', HOME);

export const proposalsRoot = (person: Person) => `${API}/workspaces/${person.place.workspaceId}/agent-proposals`;

export const createStudy = (person: Person, visibility = 'public') =>
  read<Study>(person.api.post(`${API}/projects`, {
    data: { name: `E2E ${newWord().slice(0, 12)}`, workspaceId: person.place.workspaceId, description: BEFORE, visibility },
  }));

/** The study is made for the test, and removed whatever happens. */
export async function withStudy(person: Person, act: (study: Study) => Promise<void>, visibility = 'public'): Promise<void> {
  const study = await createStudy(person, visibility);
  try {
    await act(study);
  } finally {
    await person.api.delete(`${API}/projects/${study.id}`);
  }
}

export const studyOf = (person: Person, id: string) => read<Study>(person.api.get(`${API}/projects/${id}`));
export const projectNamed = async (person: Person, name: string) => {
  const all = listOf(await read<Study[]>(person.api.get(`${API}/projects?workspaceId=${person.place.workspaceId}&limit=100`)));
  return all.find((each) => each.name === name)!;
};
export const change = (person: Person, id: string, data: Record<string, unknown>) => read(person.api.patch(`${API}/projects/${id}`, { data }));

export const startOn = (person: Person, projectId: string, skill: string, message: string) =>
  read<Run>(person.api.post(`${API}/agent-runs`, { data: runBody(projectId, 'do_it', skill, message) }));

export const acceptPlan = (person: Person, runId: string) => read(person.api.post(`${API}/agent-runs/${runId}/accept-plan`));

export const listed = async (person: Person, query: string) =>
  listOf(await read<{ data: Proposal[] }>(person.api.get(`${proposalsRoot(person)}?limit=100&${query}`)));

export const proposalOf = (person: Person, id: string) => read<Proposal>(person.api.get(`${proposalsRoot(person)}/${id}`));

/** One proposed change of the description, through a real run that has ended and waits for nobody. */
export async function proposeText(person: Person, projectId: string, text: string): Promise<Proposed> {
  const { id } = await startOn(person, projectId, 'update-this-project', `Change the description to "${text}"`);
  expect((await reach(person, id, ['awaiting_approval'])).state).toBe('awaiting_approval');
  await acceptPlan(person, id);
  const run = await reach(person, id);
  const [found] = await listed(person, `runId=${id}`);
  return { run, proposal: await proposalOf(person, found.id) };
}

interface Question { id: string; kind: string; answer: unknown; items: Array<{ id: string; options: Array<{ id: string }> }>; summary?: string }

export const questionsOf = async (person: Person, runId: string) =>
  (await read<{ questions: Question[] }>(person.api.get(`${API}/agent-runs/${runId}/questions`))).questions;

export const answerTo = ({ kind, items }: Question) =>
  kind === 'checkpoint'
    ? { outcome: 'approved' }
    : { outcome: 'chosen', choices: items.map(({ id, options }) => ({ itemId: id, optionId: options[0].id })) };

/** Answers what the run asks and accepts its plan, until it has proposed something. */
async function stepUntilProposed(person: Person, runId: string): Promise<Proposal | undefined> {
  const open = (await questionsOf(person, runId)).find(({ answer }) => !answer);
  if (open) await person.api.post(`${API}/agent-runs/${runId}/questions/${open.id}/answer`, { data: answerTo(open) });
  else await person.api.post(`${API}/agent-runs/${runId}/accept-plan`);
  return (await listed(person, `runId=${runId}`))[0];
}

/** A run of a longer skill that has proposed one step and waits for the decision. */
export async function proposeWith(person: Person, projectId: string, skill: string, message: string): Promise<{ runId: string; proposal: Proposal }> {
  const { id: runId } = await startOn(person, projectId, skill, message);
  let found: Proposal | undefined;
  await expect.poll(async () => (found = await stepUntilProposed(person, runId)), { timeout: 90_000, intervals: [500] }).toBeTruthy();
  return { runId, proposal: await proposalOf(person, found!.id) };
}

export const proposeProtocol = (person: Person, projectId: string) =>
  proposeWith(person, projectId, 'set-up-study', 'Set up the study for "Does it work?"');

export const decide = (person: Person, id: string, data: Record<string, unknown>): Promise<APIResponse> =>
  person.api.post(`${proposalsRoot(person)}/${id}/decisions`, { data });
export const approve = (person: Person, id: string, editedInput?: unknown) =>
  decide(person, id, editedInput ? { action: 'approve', editedInput } : { action: 'approve' });
export const reject = (person: Person, id: string, reason: string) => decide(person, id, { action: 'reject', reason });
export const applyAgain = (person: Person, id: string) => person.api.post(`${proposalsRoot(person)}/${id}/application`);

export const outcomes = ({ decisions }: Proposal) => decisions.map(({ outcome }) => outcome);

export async function refused(response: APIResponse, status: number, code?: string): Promise<string> {
  const text = await response.text();
  expect(response.status(), text).toBe(status);
  if (code) expect(text).toContain(code);
  return text;
}

export interface Mark { state: string; runId?: string; [key: string]: unknown }
export const marksOf = async (person: Person, projectId: string): Promise<Mark[]> => {
  const path = `${API}/workspaces/${person.place.workspaceId}/agent-origin-marks?kind=project&ids=${projectId}`;
  return listOf(await read<Mark[] | { data: Mark[] }>(person.api.get(path)));
};

export const whoIs = async (person: Person) => {
  const me = await read<{ id: string; firstName: string; lastName: string }>(person.api.get(`${API}/auth/me`));
  return { id: me.id, name: `${me.firstName} ${me.lastName}` };
};

const AGENT_USER = '00000000-0000-0000-0000-000000003087';
export const WORKSPACE_APPROVER = '00000000-0000-0000-0000-000000000103';

/** A second person of the workspace, with the agents and with this workspace role only. Removed at the end. */
export async function withColleague(owner: Person, act: (colleague: Person) => Promise<void>): Promise<void> {
  const { organizationId, workspaceId } = owner.place;
  const platform = await signIn('platform', inside(organizationId, workspaceId));
  const who = `e2e-${randomUUID().slice(0, 8)}`;
  const account = { email: `${who}@agents.local`, password: PASSWORD, firstName: 'Ella', lastName: 'Approver', organizationId };
  const { id: userId } = await read<{ id: string }>(platform.post(`${API}/users`, { data: account }));
  const members = `${API}/workspaces/${workspaceId}/members`;
  try {
    await read(platform.post(members, { data: { userId, organizationId, roleId: WORKSPACE_APPROVER } }));
    expect((await platform.post(`${API}/users/${userId}/roles`, { data: { roleId: AGENT_USER, organizationId } })).ok()).toBe(true);
    await act(await Person.at(who, HOME));
  } finally {
    await platform.delete(`${members}/${userId}`);
    await platform.delete(`${API}/users/${userId}`);
    await platform.dispose();
  }
}

/** The workspace role “Approver” loses this right while the test acts, and has it again afterwards. */
export async function withoutRight(right: string, act: () => Promise<void>): Promise<void> {
  const platform = await signIn('platform');
  const role = `${API}/roles/${WORKSPACE_APPROVER}`;
  const { permissions } = await read<{ permissions: string[] }>(platform.get(role));
  expect(permissions, 'the role holds the right that the test takes away').toContain(right);
  try {
    await read(platform.patch(role, { data: { permissions: permissions.filter((each) => each !== right) } }));
    await act();
  } finally {
    await read(platform.patch(role, { data: { permissions } }));
    await platform.dispose();
  }
}
