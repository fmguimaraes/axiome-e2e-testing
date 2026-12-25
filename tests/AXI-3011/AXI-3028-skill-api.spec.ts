import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { administrator, API, read, runBody } from '../AXI-3006/harness/runs';
import { packsOf, skillOf, skillsOf } from './harness/writer';

/** AXI-3028, AXI-3030 (epic AXI-3011), through the public API. Scenarios and how to run them: `tests/AXI-3011/SCENARIOS.md`. */
const SKILL = 'ask-about-this-project';
const DIGEST = /^sha256:[0-9a-f]{64}$/;
interface Export { skill: string; versions: Array<{ state: string; digest: string; evaluation: string | null; manifest: Record<string, unknown> }> }

test.describe('Skills through the public API', { tag: ['@SI-085', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  let admin: Person;
  let scientist: Person;

  test.beforeAll(async () => {
    if (PASSWORD) [admin, scientist] = await Promise.all([administrator(), Person.scientist()]);
  });
  test.afterAll(async () => {
    for (const person of [admin, scientist]) await person?.api.dispose();
  });

  test('AXI-3028: a skill is read with its version, steps, tools, inputs, memory and state, and one that does not exist is not found', async () => {
    const skill = await skillOf(scientist, 'verify-report');
    const all = (await skillOf(admin, 'verify-report')).versions.map(({ version }) => version);
    const newest = [...all].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)!;
    expect(all, 'an administrator of agents sees its first version beside the newer ones').toEqual(expect.arrayContaining(['1.0.0', '1.1.0']));
    expect(skill.versions.map(({ version }) => version), 'others see no older version that nobody evaluated').toEqual([newest]);
    expect(skill).toMatchObject({ id: 'verify-report', version: newest, state: 'published', scope: 'system', shippedBy: 'Axiome', readOnly: true, memoryScope: 'none' });
    expect(skill.steps.map(({ id, requiresConfirmation }) => [id, requiresConfirmation])).toEqual([['choose', true], ['findings', false]]);
    expect(skill.tools.map(({ id }) => id)).toContain('report_verifications.list_numbers');
    expect(skill.tools.every(({ tier }) => tier === 'read')).toBe(true);
    expect(skill.inputs.filter(({ required }) => required).map(({ id }) => id)).toEqual(['report', 'open-item']);
    expect(skill.versions[0].digest).toMatch(DIGEST);
    expect((await scientist.api.get(`${API}/agents/skills/no-such-skill`)).status()).toBe(404);
  });

  test('AXI-3028: every version of a skill stays readable by its number and is exported with its manifest and its scorecard reference', async () => {
    const skill = await skillOf(admin, SKILL);
    const numbers = skill.versions.map(({ version }) => version);
    expect(numbers).toEqual(expect.arrayContaining(['1.0.0', '1.1.0', '1.2.0']));
    expect(new Set(skill.versions.map(({ digest }) => digest)).size).toBe(numbers.length);
    const old = await read<{ version: string; digest: string }>(admin.api.get(`${API}/agents/skills/${SKILL}/versions/1.0.0`));
    expect(old).toMatchObject({ version: '1.0.0', digest: skill.versions.find(({ version }) => version === '1.0.0')!.digest });
    const file = await read<Export>(admin.api.get(`${API}/agents/skills/${SKILL}/export`));
    expect(file.versions.map(({ manifest }) => manifest.version)).toEqual(numbers);
    for (const { digest, evaluation, manifest } of file.versions) {
      const listed = skill.versions.find(({ version }) => version === manifest.version)!;
      expect({ digest, evaluation }).toEqual({ digest: listed.digest, evaluation: listed.scorecard });
      for (const field of ['id', 'role_packs', 'steps', 'stop_conditions', 'allowed_tools', 'inputs', 'memory_scope', 'evaluation_set']) expect(manifest[field], field).toBeTruthy();
    }
  });

  test('AXI-3028 AXI-3030: not even an administrator of agents can create, change, publish, promote or retire a skill, which stays as it was', async () => {
    const before = await skillOf(admin, SKILL);
    const at = `${API}/agents/skills`;
    const data = { id: 'our-own', scope: 'workspace', title: { en: 'Ours' }, state: 'deprecated' };
    for (const { api } of [admin, scientist]) {
      expect((await api.get(`${at}/${SKILL}`)).status()).toBe(200);
      expect((await api.post(at, { data })).status()).toBe(404);
      for (const act of ['publish', 'promote', 'deprecate']) expect((await api.post(`${at}/${SKILL}/${act}`, { data })).status(), act).toBe(404);
      for (const method of ['PUT', 'PATCH', 'DELETE']) expect((await api.fetch(`${at}/${SKILL}`, { method, data })).status(), method).toBe(404);
      expect((await api.get(`${at}/our-own`)).status()).toBe(404);
    }
    expect(await skillOf(admin, SKILL)).toEqual(before);
  });

  test('AXI-3030: two organisations are offered the same skills, all of the system and shipped by Axiome', async () => {
    const outsider = await Person.outsider();
    const everyone = (await packsOf(admin)).find(({ forEveryone }) => forEveryone)!;
    const [here, there] = await Promise.all([skillsOf(admin), skillsOf(outsider)]);
    expect(here.length).toBeGreaterThan(0);
    const shared = (skills: typeof here) => skills.filter(({ id }) => everyone.skillIds.includes(id)).map(({ id, version }) => `${id} ${version}`);
    expect(shared(there)).toEqual(shared(here));
    expect(shared(here)).toHaveLength(everyone.skillIds.length);
    for (const skill of [...here, ...there, ...(await skillsOf(scientist))]) expect(skill).toMatchObject({ scope: 'system', shippedBy: 'Axiome', readOnly: true });
    await outsider.api.dispose();
  });

  test('AXI-3028: a run with a skill nobody published is refused, and the same request with a published one starts', async () => {
    const ask = (skillId: string) => scientist.api.post(`${API}/agent-runs`, { data: runBody(scientist.place.projectId, 'ask', skillId) });
    const refused = await ask('no-such-skill');
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ details: { code: 'skill_unavailable', reason: 'skill_not_found' } });
    const { id } = await read<{ id: string }>(ask(SKILL));
    expect((await scientist.api.post(`${API}/agent-runs/${id}/cancel`)).ok()).toBe(true);
  });
});
