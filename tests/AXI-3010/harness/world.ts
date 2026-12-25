import { expect, type APIRequestContext } from '@playwright/test';
import { HOME, inside, newWord, PASSWORD, Person, signIn } from '../../AXI-3009/harness/agents-local';
import { API, endOpenRuns, listOf, read, type Run } from '../../AXI-3006/harness/runs';

/**
 * AXI-3010: a person and a project made for one file of tests, and removed after it. The drawer opens on the
 * unfinished run of its user, so a person of our own keeps these tests apart from the runs of everybody else.
 */
interface Named { id: string; name: string }
export interface Newcomer { who: string; id: string }
export interface World {
  who: string;
  person: Person;
  project: Named;
  dataset: Named;
  close: () => Promise<void>;
}

export const ROLE = { Admin: '00000000-0000-0000-0000-000000000104', Investigator: '00000000-0000-0000-0000-000000000105' };
export const AGENTS_ROLE = 'Scientist with agents';

export const platformAt = async ({ organizationId, workspaceId }: Person['place']): Promise<APIRequestContext> => {
  return signIn('platform', inside(organizationId, workspaceId));
};

/** One more member of the workspace, with this role in the organisation and this one in the workspace. */
export async function makePerson(platform: APIRequestContext, place: Person['place'], role = AGENTS_ROLE, workspaceRole = ROLE.Admin, firstName = 'Dora'): Promise<Newcomer> {
  const who = `e2e-${newWord().slice(0, 12)}`;
  const { organizationId, workspaceId } = place;
  const data = { email: `${who}@agents.local`, password: PASSWORD, firstName, lastName: 'Drawer', organizationId };
  const { id } = await read<{ id: string }>(platform.post(`${API}/users`, { data }));
  await read(platform.post(`${API}/workspaces/${workspaceId}/members`, { data: { userId: id, organizationId, roleId: workspaceRole } }));
  const roles = listOf(await read<{ data: Named[] }>(platform.get(`${API}/roles?includeUnused=true`)));
  const roleId = roles.find(({ name }) => name === role)?.id;
  expect(roleId, `the stack has no role “${role}”`).toBeTruthy();
  const answer = await platform.post(`${API}/users/${id}/roles`, { data: { roleId, organizationId } });
  expect(answer.ok(), await answer.text()).toBe(true);
  return { who, id };
}

export async function makeProject(person: Person, name: string, datasets: string[] = []): Promise<Named> {
  const data = { name, workspaceId: person.place.workspaceId, description: 'Written before the test', visibility: 'public' };
  const { id } = await read<Named>(person.api.post(`${API}/projects`, { data }));
  await read(person.api.patch(`${API}/projects/${id}/profile`, { data: { profileId: 'immunology' } }));
  for (const datasetId of datasets) await read(person.api.post(`${API}/projects/${id}/datasets`, { data: { datasetId } }));
  return { id, name };
}

/** Deleted when nothing hangs on it any more, archived otherwise. */
export async function removeProject(person: Person, id: string): Promise<void> {
  const links = listOf(await read<{ data: Array<{ datasetId: string }> }>(person.api.get(`${API}/projects/${id}/datasets`)));
  for (const { datasetId } of links) await person.api.delete(`${API}/projects/${id}/datasets/${datasetId}`);
  if (!(await person.api.delete(`${API}/projects/${id}`)).ok()) await person.api.patch(`${API}/projects/${id}/archive`);
}

/** Any project of the stack to start from: not the one the other tests change. */
const START = { ...HOME, project: 'Symptom study at week 12' };

export async function makeWorld(): Promise<World> {
  const scientist = await Person.at('scientist', START);
  const linked = listOf(await read<{ data: Array<{ datasetId: string }> }>(scientist.api.get(`${API}/projects/${scientist.place.projectId}/datasets`)));
  const dataset = await read<{ id: string; displayName: string }>(scientist.api.get(`${API}/workspaces/${scientist.place.workspaceId}/datasets/${linked[0].datasetId}`));
  const platform = await platformAt(scientist.place);
  const { who, id } = await makePerson(platform, scientist.place);
  const newcomer = await Person.at(who, START);
  const project = await makeProject(newcomer, `Drawer ${who}`, [dataset.id]);
  await newcomer.api.dispose();
  const person = await Person.at(who, { ...HOME, project: project.name });
  const close = async () => {
    await endOpenRuns(person);
    await removeProject(person, project.id);
    await platform.delete(`${API}/users/${id}`);
    for (const api of [person.api, scientist.api, platform]) await api.dispose();
  };
  return { who, person, project, dataset: { id: dataset.id, name: dataset.displayName }, close };
}

export interface FullRun extends Run {
  mode: string;
  skillId: string;
  userMessage: string;
  projectId: string | null;
  pageContext: { route: string; scope: { projectId?: string }; entities: Ref[]; selection: Ref[]; mentions: Ref[] };
}
export interface Ref { type: string; id: string }

/** What the server keeps of the person's newest run. */
export async function newestRun(person: Person): Promise<FullRun> {
  const runs = listOf(await read<{ data: FullRun[] }>(person.api.get(`${API}/agent-runs?limit=1`)));
  return read<FullRun>(person.api.get(`${API}/agent-runs/${runs[0].id}`));
}

/** One more workspace of the same organisation, which the person may work in. */
export async function makeWorkspace({ person }: World): Promise<Named & { remove: () => Promise<void> }> {
  const { organizationId } = person.place;
  const platform = await platformAt(person.place);
  const name = `Harbour ${newWord()}`;
  const { id } = await read<Named>(platform.post(`${API}/workspaces`, { data: { name, type: 'internal', ownerOrganizationId: organizationId } }));
  const { id: userId } = await read<{ id: string }>(person.api.get(`${API}/auth/me`));
  await read(platform.post(`${API}/workspaces/${id}/members`, { data: { userId, organizationId, roleId: ROLE.Admin } }));
  const remove = async () => {
    const gone = await platform.delete(`${API}/workspaces/${id}`);
    expect.soft(gone.ok(), `the workspace “${name}” is deleted: ${gone.status()}`).toBe(true);
    await platform.dispose();
  };
  return { id, name, remove };
}
