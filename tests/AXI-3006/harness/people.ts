import { expect, type APIRequestContext } from '@playwright/test';
import { HOME, Person } from '../../AXI-3009/harness/agents-local';
import { AGENTS_ROLE, makePerson, platformAt } from '../../AXI-3010/harness/world';
import { API, listOf, read } from './runs';

/** AXI-3006: a person who loses something while a run is on its way. */
export interface Leaver { who: string; id: string; person: Person; loseAgents: () => Promise<void>; suspend: () => Promise<void> }

async function agentsRole(platform: APIRequestContext): Promise<string> {
  const roles = listOf(await read<{ data: Array<{ id: string; name: string }> }>(platform.get(`${API}/roles?includeUnused=true`)));
  const found = roles.find(({ name }) => name === AGENTS_ROLE);
  expect(found, `the stack has no role “${AGENTS_ROLE}”`).toBeTruthy();
  return found!.id;
}

/** The person loses the role in the organisation that holds `agents:use`. */
async function takeAgentsFrom(platform: APIRequestContext, userId: string): Promise<void> {
  const answer = await platform.delete(`${API}/users/${userId}/roles/${await agentsRole(platform)}`);
  expect(answer.ok(), `${answer.status()} ${await answer.text()}`).toBe(true);
}

/** One more person of the workspace, removed at the end with what is left of her runs. */
export async function withLeaver(place: Person['place'], act: (leaver: Leaver) => Promise<void>, workspaceRole?: string): Promise<void> {
  const platform = await platformAt(place);
  const { who, id } = await makePerson(platform, place, AGENTS_ROLE, workspaceRole);
  try {
    const person = await Person.at(who, HOME);
    const suspend = async () => { await read(platform.post(`${API}/users/${id}/suspend`, { data: {} })); };
    await act({ who, id, person, suspend, loseAgents: () => takeAgentsFrom(platform, id) });
    await person.api.dispose();
  } finally {
    await endRunsOf(platform, id);
    await platform.delete(`${API}/users/${id}`);
    await platform.dispose();
  }
}

/** By the administration: the person herself may have lost the right to do it. */
async function endRunsOf(platform: APIRequestContext, userId: string): Promise<void> {
  const answer = await platform.get(`${API}/agent-admin/runs?userId=${userId}&limit=50`);
  if (!answer.ok()) return;
  const { data } = (await answer.json()) as { data: Array<{ id: string; state: string }> };
  const open = data.filter(({ state }) => !['completed', 'failed', 'cancelled'].includes(state));
  for (const { id } of open) await platform.post(`${API}/agent-runs/${id}/cancel`);
}
