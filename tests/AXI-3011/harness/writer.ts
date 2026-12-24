import { expect, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { HOME, inside, openAs, PASSWORD, Person, signIn } from '../../AXI-3009/harness/agents-local';
import { administrator, API, ENDED, listOf, read, start, type Run } from '../../AXI-3006/harness/runs';

/**
 * AXI-3011: a medical writer made for one spec, with a role of her own. What a spec takes from this role or maps to it
 * changes nothing for the people of the stack, and her requests are not mixed with theirs.
 */
export const WRITER_SKILLS = ['explain-finding', 'prepare-qc-report', 'verify-report'];
export const PACK = 'medical-writer';
const WORKSPACE_ADMIN = '00000000-0000-0000-0000-000000000104';
const MODEL_ROLE = 'Scientist with agents';

interface Role { id: string; name: string; permissions: string[] }
export interface Pack { id: string; enabled: boolean; forEveryone: boolean; roleIds: string[]; skillIds: string[] }
export interface Skill {
  id: string; version: string; title: Record<string, string>; description: Record<string, string>; scope: string; shippedBy: string; readOnly: boolean; evaluated: boolean;
  inputs: Array<{ id: string; title: Record<string, string>; required: boolean }>; unavailable: { reason: string; tools: Array<{ id: string; title: string }> } | null;
}
export interface SkillDetail extends Skill {
  state: string; memoryScope: string; steps: Array<{ id: string; title: Record<string, string>; requiresConfirmation: boolean }>;
  tools: Array<{ id: string; title: string; tier: string }>; versions: Array<{ version: string; state: string; changes: string; digest: string; evaluated: boolean; scorecard: string | null }>;
}
export interface Question { id: string; kind: string; stepId: string; summary: string | null; answer: unknown }

/** A role with the rights of a scientist who uses agents, and these. */
async function makeRole(platform: APIRequestContext, name: string, more: string[] = []): Promise<Role> {
  const model = listOf(await read<Role[]>(platform.get(`${API}/roles?includeUnused=true`))).find((role) => role.name === MODEL_ROLE);
  const { permissions } = await read<Role>(platform.get(`${API}/roles/${model!.id}`));
  return read<Role>(platform.post(`${API}/roles`, { data: { name, description: 'Made by a test.', scope: 'ORGANIZATION', permissions: [...permissions, ...more] } }));
}

/** A role that nobody holds, given to a pack and then deleted. */
export async function deletedRoleInPack(admin: Person, packId = PACK): Promise<void> {
  const { organizationId, workspaceId } = admin.place;
  const platform = await signIn('platform', inside(organizationId, workspaceId));
  const role = await makeRole(platform, `E2E e2e-writer-gone-${randomUUID().slice(0, 8)}`);
  try {
    const pack = (await packsOf(admin)).find(({ id }) => id === packId)!;
    await setPack(admin, { ...pack, roleIds: [...pack.roleIds, role.id] });
  } finally {
    await done(platform.delete(`${API}/roles/${role.id}`));
    await platform.dispose();
  }
}

/** Accepted, by an answer that may have no body. */
export async function done(answer: Promise<APIResponse>): Promise<void> {
  const response = await answer;
  expect(response.ok(), `${response.url()}: ${response.status()} ${await response.text()}`).toBe(true);
}

export class Writer {
  private constructor(readonly person: Person, readonly who: string, readonly roleId: string, readonly roleName: string, private readonly userId: string, private readonly platform: APIRequestContext) {}

  static async join(more: string[] = []): Promise<Writer> {
    const { place, api } = await administrator();
    await api.dispose();
    const platform = await signIn('platform', inside(place.organizationId, place.workspaceId));
    const who = `e2e-writer-${randomUUID().slice(0, 8)}`;
    const roleName = `E2E ${who}`;
    const role = await makeRole(platform, roleName, more);
    const { organizationId, workspaceId } = place;
    const names = { firstName: 'Wanda', lastName: 'Writer', organizationId };
    const user = await read<{ id: string }>(platform.post(`${API}/users`, { data: { email: `${who}@agents.local`, password: PASSWORD, ...names } }));
    await done(platform.post(`${API}/workspaces/${workspaceId}/members`, { data: { userId: user.id, organizationId, roleId: WORKSPACE_ADMIN } }));
    await done(platform.post(`${API}/users/${user.id}/roles`, { data: { roleId: role.id, organizationId } }));
    return new Writer(await Person.at(who, HOME), who, role.id, roleName, user.id, platform);
  }

  /** Nothing of her stays: her requests end, and her place, her account and her role go. */
  async leave(): Promise<void> {
    const { organizationId, workspaceId } = this.person.place;
    await this.endRuns();
    await takePack(this.roleId);
    await this.person.api.dispose();
    for (const path of [`users/${this.userId}/roles/${this.roleId}?organizationId=${organizationId}`, `workspaces/${workspaceId}/members/${this.userId}`, `users/${this.userId}`, `roles/${this.roleId}`]) {
      const gone = await this.platform.delete(`${API}/${path}`);
      expect(gone.ok(), `${path}: ${gone.status()}`).toBe(true);
    }
    await this.platform.dispose();
  }

  async endRuns(): Promise<void> {
    const runs = listOf(await read<{ data: Run[] }>(this.person.api.get(`${API}/agent-runs?limit=50`)));
    for (const { id, state } of runs) if (!ENDED.includes(state)) await this.person.api.post(`${API}/agent-runs/${id}/cancel`);
  }

  skills = () => skillsOf(this.person);
  skillIds = async () => (await this.skills()).map(({ id }) => id).sort();
  start = (skillId: string, message: string) => start(this.person, 'ask', skillId, message);
}

export const skillsOf = (person: Person) => read<Skill[]>(person.api.get(`${API}/agents/skills`));
export const skillOf = (person: Person, id: string) => read<SkillDetail>(person.api.get(`${API}/agents/skills/${id}`));
export const packsOf = (admin: Person) => read<Pack[]>(admin.api.get(`${API}/agents/role-packs`));

export const setPack = (admin: Person, { id, enabled, roleIds }: Pick<Pack, 'id' | 'enabled' | 'roleIds'>) =>
  read<Pack[]>(admin.api.put(`${API}/agents/role-packs/${id}`, { data: { enabled, roleIds } }));

/** The packs of the organisation as they were, whatever the test did to them. */
export async function keepingPacks(act: (admin: Person, before: Pack[]) => Promise<void>): Promise<void> {
  const admin = await administrator();
  const before = await packsOf(admin);
  try {
    await act(admin, before);
  } finally {
    for (const pack of before) await setPack(admin, pack);
    await admin.api.dispose();
  }
}

export async function givePack(roleId: string, packId = PACK): Promise<void> {
  const admin = await administrator();
  const pack = (await packsOf(admin)).find(({ id }) => id === packId)!;
  await setPack(admin, { ...pack, roleIds: [...pack.roleIds, roleId] });
  await admin.api.dispose();
}

export async function takePack(roleId: string, packId = PACK): Promise<void> {
  const admin = await administrator();
  const pack = (await packsOf(admin)).find(({ id }) => id === packId)!;
  await setPack(admin, { ...pack, roleIds: pack.roleIds.filter((id) => id !== roleId) });
  await admin.api.dispose();
}

/** A tool taken from a role by an administrator, and given back whatever happens. */
export async function withoutTool(toolId: string, roleId: string, act: () => Promise<void>): Promise<void> {
  const admin = await administrator();
  const set = (allowed: boolean) => done(admin.api.put(`${API}/agent-tools/${toolId}/roles/${roleId}`, { data: { allowed } }));
  try {
    await set(false);
    await act();
  } finally {
    await set(true);
    await admin.api.dispose();
  }
}

export const questionsOf = async (person: Person, runId: string) =>
  (await read<{ questions: Question[] }>(person.api.get(`${API}/agent-runs/${runId}/questions`))).questions;

/** Her project, with the drawer open. Returns the drawer. */
export async function openDrawer(page: Page, writer: Writer, path = `/projects/${writer.person.place.projectId}`) {
  await openAs(page, writer.who, path);
  const drawer = page.getByTestId('assistant-drawer');
  await page.getByTestId('assistant-toggle').waitFor();
  if (!(await drawer.isVisible())) await page.getByTestId('assistant-toggle').click();
  await expect(page.getByTestId('assistant-skill')).toBeVisible();
  return drawer;
}
