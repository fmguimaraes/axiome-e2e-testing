import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { MAY_USE_DOCKER, NO_DOCKER, OwnService, SkillFolder } from './harness/own-service';

/**
 * AXI-3028, AXI-3030, AXI-3031, AXI-3033 (epic AXI-3011): the life of a skill, from its file to a service that starts on it.
 * Everything runs in containers of its own, made from the image of the stack. The stack itself is not used.
 */
const SCORECARDS = readFileSync(new URL('./harness/scorecards.py', import.meta.url), 'utf8');
const NEWER_TOOL = `
from src.tools import load_catalogue
from src.tools.catalogue import CATALOGUE_FILE, Catalogue
now = load_catalogue()
tools = tuple(t.model_copy(update={"version": t.version + 1}) if t.id == "projects.update" else t for t in now.tools)
CATALOGUE_FILE.write_text(Catalogue(gateway_api=now.gateway_api, tools=tools).to_text(), "utf-8")
`;
interface Version { version: string; state: string; evaluated: boolean; scorecard: string | null; reEvaluation: unknown[] }
interface Detail { version: string; state: string; versions: Version[] }
interface Run { id: string; state: string; waitingStep: string | null; skillId: string; skillVersion: string }

test.describe('The life of a skill', { tag: ['@SI-085', '@SI-086', '@SI-081'] }, () => {
  test.skip(!MAY_USE_DOCKER, NO_DOCKER);
  test.describe.configure({ timeout: 170_000 });
  let files: SkillFolder;
  let service: OwnService | null;

  test.beforeEach(() => {
    service = null;
    files = new SkillFolder();
  });
  test.afterEach(() => {
    service?.remove();
    files?.remove();
  });

  const ownService = async (settings?: Record<string, string>) => {
    service = new OwnService(files);
    await service.start(settings);
    return service;
  };
  const evaluated = (skill: string) => {
    files.writeSkill(skill, { evaluation_set: `skill-${skill}` });
    expect(files.script(SCORECARDS, skill, '0.95', 'live').ok).toBe(true);
    expect(files.command('publish', skill, '1.0.0')).toMatchObject({ ok: true });
  };

  test('AXI-3028 AXI-3030: a manifest is refused with what is wrong named: a missing field, a tool unknown or closed to agents, a scope', () => {
    files.writeSkill('ours');
    expect(files.command('check').ok, 'the same file, complete').toBe(true);
    for (const field of ['title', 'steps', 'stop_conditions', 'allowed_tools', 'inputs', 'memory_scope', 'evaluation_set', 'role_packs']) {
      files.writeSkill('ours', { [field]: undefined });
      const { ok, said } = files.command('check');
      expect([ok, said], field).toEqual([false, expect.stringContaining(`ours/1.0.0: ${field}: Field required`)]);
    }
    files.writeSkill('ours', { allowed_tools: ['projects.get', 'projects.update', 'projects.destroy', 'reports.download_client_report'] });
    const tools = files.command('check');
    expect(tools.ok).toBe(false);
    expect(tools.said).toContain('unknown tool: projects.destroy');
    expect(tools.said).toContain('no agent may call this tool: reports.download_client_report');
    files.writeSkill('ours', { scope: 'workspace' });
    expect(files.command('check')).toEqual({ ok: false, said: expect.stringContaining('ours/1.0.0: scope: Extra inputs are not permitted') });
  });

  test('AXI-3028: a published version cannot be changed, nor started on: a change is the next version, a draft nobody sees', async () => {
    evaluated('ours');
    files.writeSkill('ours', { evaluation_set: 'skill-ours', guidance: 'Something else altogether, written over the version that was published.' });
    const changed = files.command('check');
    expect([changed.ok, changed.said]).toEqual([false, expect.stringContaining('ours 1.0.0: it is published and cannot change')]);
    const own = await ownService();
    expect(await own.isUp()).toBe('stopped');
    expect(own.logs()).toContain('it is published and cannot change');

    files.writeSkill('ours', { evaluation_set: 'skill-ours' });
    expect(files.command('revise', 'ours').ok).toBe(true);
    expect(files.manifest('ours', '1.1.0').version).toBe('1.1.0');
    expect(files.manifest('ours').version).toBe('1.0.0');
    await own.start();
    expect(await own.isUp()).toBe('up');
    expect((await own.offered()).map(({ id, version }) => [id, version])).toEqual([['ours', '1.0.0']]);
    expect((await own.ask<Detail>('skills/ours')).body.versions.map(({ version }) => version)).toEqual(['1.0.0']);
    expect((await own.ask('skills/ours/versions/1.1.0')).status).toBe(404);
  });

  test('AXI-3028: a new skill file is offered after a restart, and once retired it is offered to nobody but still read', async () => {
    const own = await ownService();
    expect(await own.offered()).toEqual([]);
    evaluated('ours');
    await own.start();
    expect((await own.offered()).map(({ id }) => id)).toEqual(['ours']);
    const published = (await own.ask<Detail>('skills/ours/versions/1.0.0')).body;
    await own.turnAgentsOn();
    expect(await own.startRun('ours')).toMatchObject({ status: 200, body: { skillId: 'ours', skillVersion: '1.0.0' } });

    expect(files.command('deprecate', 'ours', '1.0.0').ok).toBe(true);
    await own.start();
    expect(await own.offered()).toEqual([]);
    expect(await own.startRun('ours')).toEqual({ status: 409, body: { code: 'skill_unavailable', reason: 'skill_retired' } });
    const retired = await own.ask<Detail>('skills/ours/versions/1.0.0');
    expect(retired.status).toBe(200);
    const { state: before, versions: _, ...kept } = published;
    expect(before).toBe('published');
    expect(retired.body).toMatchObject({ ...kept, state: 'deprecated' });
    const { runs } = (await own.ask<{ runs: Run[] }>('runs')).body;
    expect(runs.map(({ skillId, skillVersion }) => [skillId, skillVersion])).toEqual([['ours', '1.0.0']]);
  });

  test('AXI-3031: a version is published only on a scorecard of its own that passes, from live runs, and is linked to it', async () => {
    files.writeSkill('ours', { evaluation_set: 'skill-ours' });
    const publish = () => files.command('publish', 'ours', '1.0.0');
    const refusal = () => {
      const { ok, said } = publish();
      expect(ok, said).toBe(false);
      expect(files.releases().ours, 'nothing was published').toBeUndefined();
      return said;
    };
    expect(refusal()).toContain('is no suite for this skill');
    files.script(SCORECARDS, 'ours', '0.4', 'live');
    expect(refusal()).toContain('task_completion: 0.4 where at least 0.9 is required');
    files.script(SCORECARDS, 'ours', '1', 'recorded');
    expect(refusal()).toContain('only live runs are evidence');
    const scorecard = files.script(SCORECARDS, 'ours', '0.95', 'live').said.trim();
    expect(scorecard).toMatch(/^sha256:/);
    expect(publish()).toMatchObject({ ok: true });
    expect(files.releases().ours['1.0.0']).toMatchObject({ state: 'published', evaluation: scorecard });
    files.writeSkill('theirs', { evaluation_set: 'skill-ours' });
    expect(files.command('publish', 'theirs', '1.0.0').ok, 'the scorecard of another skill').toBe(false);

    // The skills shipped without an evaluation are closed to users. Only a development service told to do so offers them.
    const own = await ownService();
    expect((await own.offered()).map(({ id, evaluated: passed }) => [id, passed])).toEqual([['ours', true]]);
    expect((await own.ask<Detail>('skills/ours')).body.versions[0]).toMatchObject({ evaluated: true, scorecard });
    expect((await own.startRun('update-this-project')).body).toEqual({ code: 'skill_unavailable', reason: 'skill_not_evaluated' });
    await own.start({ AGENTS_OFFER_UNEVALUATED_SKILLS: 'true' });
    expect((await own.offered()).map(({ id }) => id)).toEqual(expect.arrayContaining(['ours', 'update-this-project']));
    await own.start({ AGENTS_OFFER_UNEVALUATED_SKILLS: 'true', AGENTS_ENVIRONMENT: 'production', AGENTS_LLM_TRANSPORT: 'recorded' });
    expect(await own.isUp()).toBe('stopped');
    expect(own.logs()).toContain('offer_unevaluated_skills is refused in production');
  });

  test('AXI-3028 AXI-3034: staging and production refuse the setting that offers skills nobody evaluated, and offer none without it', async () => {
    test.setTimeout(300_000);
    evaluated('ours');
    const own = await ownService({ AGENTS_OFFER_UNEVALUATED_SKILLS: 'true' });
    expect((await own.offered()).map(({ id }) => id), 'control: a development service set to do so').toContain('update-this-project');
    for (const AGENTS_ENVIRONMENT of ['staging', 'production']) {
      const settings = { AGENTS_ENVIRONMENT, AGENTS_LLM_TRANSPORT: 'recorded' };
      await own.start({ ...settings, AGENTS_OFFER_UNEVALUATED_SKILLS: 'true' });
      expect(await own.isUp(), AGENTS_ENVIRONMENT).toBe('stopped');
      expect(own.logs()).toContain(`offer_unevaluated_skills is refused in ${AGENTS_ENVIRONMENT}`);
      await own.start(settings);
      expect(await own.isUp(), `control: ${AGENTS_ENVIRONMENT} without the setting`).toBe('up');
      expect((await own.offered()).map(({ id }) => id)).toEqual(['ours']);
      expect((await own.startRun('update-this-project')).body).toEqual({ code: 'skill_unavailable', reason: 'skill_not_evaluated' });
    }
  });

  test('AXI-3031: when a tool of a published skill changes, the skill is marked for another evaluation, and still runs', async () => {
    evaluated('ours');
    const own = await ownService();
    const reasons = async () => (await own.ask<Detail>('skills/ours')).body.versions[0].reEvaluation;
    expect(await reasons()).toEqual([]);
    const was = files.releases().ours['1.0.0'].tools['projects.update'];
    expect(files.script(NEWER_TOOL).ok).toBe(true);
    expect(files.command('check').said).toContain(`ours 1.0.0 needs re-evaluation: tool projects.update was ${was}, is ${was + 1}`);
    await own.start();
    expect(await reasons()).toEqual([{ kind: 'tool', name: 'projects.update', evaluated: `${was}`, current: `${was + 1}` }]);
    expect((await own.offered()).map(({ id }) => id)).toEqual(['ours']);
    await own.turnAgentsOn();
    const run = (await own.startRun('ours')).body;
    await expect.poll(async () => (await own.ask<Run>(`runs/${run.id}`)).body.state, { timeout: 30_000 }).toBe('completed');
  });

  test('AXI-3033: a run of an ordinary skill stops after a step to confirm, refuses another step, and goes on once confirmed', async () => {
    const [first, , last] = files.manifest('update-this-project').steps as Array<Record<string, unknown>>;
    files.writeSkill('ours', { steps: [{ ...first, requires_confirmation: true }, last] });
    expect(files.command('publish', 'ours', '1.0.0', '--not-evaluated').ok).toBe(true);
    const own = await ownService({ AGENTS_OFFER_UNEVALUATED_SKILLS: 'true' });
    await own.turnAgentsOn();
    const { id } = (await own.startRun('ours')).body;
    const now = async () => (await own.ask<Run>(`runs/${id}`)).body;
    await expect.poll(async () => (await now()).state, { timeout: 30_000 }).toBe('awaiting_approval');
    expect((await now()).waitingStep).toBe('read');
    const confirm = (stepId: string) => own.ask(`runs/${id}/confirm-step`, { token: 'of-nobody', stepId });
    expect((await confirm('report')).status).toBe(409);
    expect((await now()).state).toBe('awaiting_approval');
    expect((await confirm('read')).status).toBe(200);
    await expect.poll(async () => (await now()).state, { timeout: 30_000 }).toBe('completed');
  });
});
