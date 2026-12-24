import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, read } from '../AXI-3006/harness/runs';
import { agree, answerOf, decide, nextStop, playUntil, proposalInFull, proposals, reply, type Stop } from './harness/play';
import { inWorkspace, projectsNamed, removeProjectOf } from './harness/projects';
import { armRows, newLetters, Study } from './harness/study';

/** AXI-3075 (epic AXI-3019). Scenarios and how to run them: `tests/AXI-3019/SCENARIOS.md`. */
const QUESTIONS = ['Does the score differ between the arms?', 'Does age change the score?'];
const REQUEST = `Set up the study for "${QUESTIONS[0]}" and "${QUESTIONS[1]}"`;
interface Plan { sapId?: string; plan?: { questions?: Array<{ questionId?: string; id?: string; text: string; role: string }> } }

test.describe('Set up a study', { tag: ['@SI-085', '@SI-083'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 150_000 });
  let scientist: Person;
  let study: Study;

  test.beforeEach(async () => {
    test.setTimeout(170_000);
    scientist = await Person.scientist();
    study = await Study.begin(scientist);
    await study.addData(armRows(), 'Arms');
  });
  test.afterEach(async () => {
    await study?.remove();
    await scientist.api.dispose();
  });

  const answered = async <T>(path: string): Promise<T | null> => {
    const answer = await scientist.api.get(`${study.at}/${path}`);
    const text = answer.ok() ? await answer.text() : '';
    return text ? (JSON.parse(text) as T) : null;
  };
  const protocol = async () => (await answered<{ record: null | { title: string; objective: string } }>('study/protocol'))!.record;
  const questions = async () => (await answered<Plan>('sap-draft'))?.plan?.questions ?? [];
  const marks = async (kind: string, ids: string[]) =>
    read<unknown>(scientist.api.get(`${API}/workspaces/${scientist.place.workspaceId}/agent-origin-marks?kind=${kind}&ids=${ids.join(',')}&projectId=${study.id}`));

  test('AXI-3075: the protocol, then the plan and its questions exist only once each was approved, and are marked as the assistant\'s', async () => {
    const { id } = await study.ask('set-up-study', REQUEST);
    const tools: string[] = [];
    let stop: Stop = (await playUntil(scientist, id, 'proposal')).at(-1)!;
    while (stop.at !== 'end') {
      if (stop.at === 'proposal') {
        tools.push(stop.proposal!.toolId);
        const asked = tools.filter((tool) => tool === 'studies.add_question').length;
        expect((await protocol())?.objective, stop.proposal!.toolId).toBe(tools.length > 1 ? QUESTIONS[0] : undefined);
        expect((await questions()).map(({ text }) => text), stop.proposal!.toolId).toEqual(QUESTIONS.slice(0, Math.max(0, asked - 1)));
      }
      await agree(scientist, stop);
      stop = await nextStop(scientist, id);
    }
    expect(stop.run.state).toBe('completed');
    expect(tools).toEqual(['studies.save_protocol', 'studies.start_plan_draft', 'studies.add_question', 'studies.add_question']);
    const made = await questions();
    expect(made.map(({ text }) => text)).toEqual(QUESTIONS);
    const ids = made.map((each) => each.questionId ?? each.id!);
    const byId = JSON.stringify(await marks('study_question', ids));
    for (const each of ids) expect(byId).toContain(each);
    expect(JSON.stringify(await marks('study_plan', [(await answered<Plan>('sap-draft'))!.sapId!]))).toContain('"assistant"');
    const applied = await proposals(scientist, id);
    expect(applied.map(({ status }) => status)).toEqual(tools.map(() => 'applied'));
    const { decisions } = await proposalInFull(scientist, applied[0].id);
    const { kind, id: written } = decisions.find(({ outcome }) => outcome === 'applied')!.entity!;
    expect(kind).toBe('study_protocol');
    expect(JSON.stringify(await marks(kind, [written]))).toContain('"assistant"');
  });

  /** Asks for a project and a variable beside the question, and decides the first two or three proposals so. */
  const askForMore = async (name: string, variable: string) => {
    await study.useDictionary();
    const { id } = await study.ask('set-up-study', `Set up the study for "${QUESTIONS[0]}" in a new project named ${name}, with the variable ${variable}.`);
    return id;
  };
  const hasVariable = async (field: string) => (await study.dictionary()).fields.some((each) => each.field === field);

  test('AXI-3075: a new project and a variable the dictionary lacks are proposed too, exist once approved, and are marked as the assistant\'s', async () => {
    const [name, variable] = [`Study ${newLetters()}`, `mood_${newLetters()}`];
    const id = await askForMore(name, variable);
    const tools: string[] = [];
    let stop: Stop = (await playUntil(scientist, id, 'proposal')).at(-1)!;
    try {
      while (stop.at !== 'end') {
        if (stop.at === 'proposal') {
          tools.push(stop.proposal!.toolId);
          expect(await projectsNamed(scientist, name), stop.proposal!.toolId).toHaveLength(tools.length > 1 ? 1 : 0);
          expect(await hasVariable(variable), stop.proposal!.toolId).toBe(tools.length > 3);
        }
        await agree(scientist, stop);
        stop = await nextStop(scientist, id);
      }
      expect(stop.run.state).toBe('completed');
      expect(tools).toEqual(['projects.create', 'studies.save_protocol', 'semantic_profiles.change_project_variables', 'studies.start_plan_draft', 'studies.add_question']);
      const [made] = await projectsNamed(scientist, name);
      expect(JSON.stringify(await inWorkspace(scientist, 'project', made.id))).toContain('"assistant"');
      const { profileId } = await study.dictionary();
      expect(JSON.stringify(await marks('semantic_profile', [profileId]))).toContain(id);
    } finally {
      await study.withoutVariable(variable);
      for (const each of await projectsNamed(scientist, name)) await removeProjectOf(scientist, each.id);
    }
  });

  test('AXI-3075: a project and a variable that are refused do not exist, and the rest is still offered', async () => {
    const [name, variable] = [`Study ${newLetters()}`, `mood_${newLetters()}`];
    const id = await askForMore(name, variable);
    const refused = ['projects.create', 'semantic_profiles.change_project_variables'];
    const seen: string[] = [];
    let stop: Stop = (await playUntil(scientist, id, 'proposal')).at(-1)!;
    while (stop.at !== 'end') {
      const tool = stop.proposal?.toolId ?? '';
      seen.push(tool);
      if (refused.includes(tool)) expect((await decide(scientist, stop.proposal!.id, 'reject')).ok()).toBe(true);
      else await agree(scientist, stop);
      stop = await nextStop(scientist, id);
    }
    expect(seen).toEqual(expect.arrayContaining([...refused, 'studies.add_question']));
    expect(await projectsNamed(scientist, name)).toEqual([]);
    expect(await hasVariable(variable)).toBe(false);
    expect((await questions()).map(({ text }) => text)).toEqual([QUESTIONS[0]]);
    const { text } = await answerOf(scientist, id);
    for (const said of ['the new project', 'the variable']) expect(text).toContain(said);
  });

  test('AXI-3075: a protocol that is not approved is said to be missing, and leaves the study as it was', async () => {
    const { id } = await study.ask('set-up-study', REQUEST);
    const { proposal } = (await playUntil(scientist, id, 'proposal')).at(-1)!;
    expect(proposal!.toolId).toBe('studies.save_protocol');
    expect((await decide(scientist, proposal!.id, 'reject')).ok()).toBe(true);
    const stop = await nextStop(scientist, id);
    expect(stop.question!.summary).toContain('The protocol was not saved');
    expect(await protocol()).toBeNull();
    expect((await reply(scientist, id, stop.question!.id, { outcome: 'declined' })).ok()).toBe(true);
    expect((await nextStop(scientist, id)).run.state).toBe('cancelled');
    expect(await protocol()).toBeNull();
    expect(await answered('sap-draft')).toBeNull();
    expect((await proposals(scientist, id)).map(({ status }) => status)).toEqual(['rejected']);
  });
});
