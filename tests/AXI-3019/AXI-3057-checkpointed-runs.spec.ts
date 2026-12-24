import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { administrator, API, eventsOf, read, runBody, runOf, type Run } from '../AXI-3006/harness/runs';
import { givePack, takePack, withoutTool, Writer } from '../AXI-3011/harness/writer';
import { agree, answerOf, firstOption, nextStop, playUntil, prefer, proposals, questionsOf, reply, type Stop } from './harness/play';
import { callsOf, idsOf, OPERATOR, skillOf, skillsOf } from './harness/skills';
import { armRows, Study } from './harness/study';

/** AXI-3057 (epic AXI-3019). Scenarios and how to run them: `tests/AXI-3019/SCENARIOS.md`. */
const TWO_QUESTIONS = 'Set up the study for "Does the score differ between the arms?" and "Does age change the score?"';
const QUESTION = 'Does the score differ between the three arms?';
const comparing = prefer('compare-groups');

test.describe('Runs of the operator', { tag: ['@SI-085', '@SI-083'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 150_000 });
  let scientist: Person;
  let study: Study;

  test.beforeAll(async () => {
    test.setTimeout(150_000);
    if (!PASSWORD) return;
    scientist = await Person.scientist();
    study = await Study.begin(scientist);
    await study.addData(armRows(), 'Arms');
  });
  test.afterAll(async () => {
    await study?.remove();
    await scientist?.api.dispose();
  });

  const answer = (stop: Stop, data: object) => reply(scientist, stop.run.id, stop.question!.id, data);
  const refused = async (stop: Stop, data: object) => {
    const response = await answer(stop, data);
    expect(response.ok()).toBe(false);
    return (await response.json()) as { details?: { code?: string } };
  };

  test('AXI-3057: the six skills are offered in English and French, each step can be shown, and no tool of theirs is closed to agents', async () => {
    const offered = await skillsOf(scientist);
    expect(offered.map(({ id }) => id).sort()).toEqual(OPERATOR);
    const admin = await administrator();
    const { tools } = await read<{ tools: Array<{ id: string; tier: string }> }>(admin.api.get(`${API}/agent-tools`));
    await admin.api.dispose();
    const tierOf = new Map(tools.map(({ id, tier }) => [id, tier]));
    expect([...tierOf.values()], 'the catalogue does hold tools closed to agents').toContain('forbidden');
    for (const { id } of offered) {
      const skill = await skillOf(scientist, id);
      const hints = skill.steps.map(({ showMe }) => showMe!.hint);
      for (const text of [skill.title, skill.description, ...skill.steps.map(({ title }) => title), ...hints]) {
        expect(text.en.trim() && text.fr.trim() && text.en !== text.fr, `${id}: ${JSON.stringify(text)}`).toBe(true);
      }
      for (const tool of skill.tools) expect(['read', 'propose', 'write'], `${id}: ${tool.id}`).toContain(tierOf.get(tool.id));
      const allowed = skill.tools.map((tool) => tool.id);
      for (const { tools: used } of skill.steps) expect(allowed).toEqual(expect.arrayContaining(used));
    }
  });

  test('AXI-3057: a run with two checkpoints stops at each until it is approved, and nothing else moves it', async () => {
    const { id } = await study.ask('set-up-study', TWO_QUESTIONS);
    const first = (await playUntil(scientist, id, 'checkpoint')).at(-1)!;
    expect(first).toMatchObject({ run: { state: 'awaiting_approval', stateReason: 'checkpoint_reached' }, question: { number: 1, of: 2 } });
    expect(await proposals(scientist, id), 'nothing is proposed before the first approval').toEqual([]);
    for (const act of ['accept-plan', 'resume', 'confirm-step']) {
      const moved = await scientist.api.post(`${API}/agent-runs/${id}/${act}`, { data: act === 'confirm-step' ? { stepId: first.question!.stepId } : undefined });
      expect(moved.ok(), act).toBe(false);
    }
    await refused(first, { outcome: 'chosen', choices: [] });
    expect((await runOf(scientist, id)).state).toBe('awaiting_approval');
    const since = (await eventsOf(scientist, id)).filter(({ seq }) => seq > first.run.lastSeq).map(({ type }) => type);
    expect(new Set(since), 'the log keeps only that it was refused').toEqual(new Set(['transition_refused']));

    await agree(scientist, first);
    const second = (await playUntil(scientist, id, 'checkpoint')).at(-1)!;
    expect(second).toMatchObject({ run: { state: 'awaiting_approval' }, question: { number: 2, of: 2 } });
    const approvals = async () => (await questionsOf(scientist, id)).filter(({ kind, answer: given }) => kind === 'checkpoint' && given?.outcome === 'approved').length;
    expect(await approvals()).toBe(1);
    const before = (await proposals(scientist, id)).length;
    await agree(scientist, second);
    expect((await nextStop(scientist, id)).at).toBe('proposal');
    expect(await approvals()).toBe(2);
    expect((await proposals(scientist, id)).length).toBeGreaterThan(before);
  });

  test('AXI-3057: a checkpoint that is not approved ends the run, with nothing proposed', async () => {
    const { id } = await study.ask('set-up-study', TWO_QUESTIONS);
    const checkpoint = (await playUntil(scientist, id, 'checkpoint')).at(-1)!;
    expect((await answer(checkpoint, { outcome: 'declined' })).ok()).toBe(true);
    const end = await nextStop(scientist, id);
    expect(end).toMatchObject({ at: 'end', run: { state: 'cancelled' } });
    expect(await proposals(scientist, id)).toEqual([]);
    expect((await questionsOf(scientist, id)).at(-1)!.answer).toMatchObject({ outcome: 'declined' });
  });

  test('AXI-3057: a decision takes only an option that was offered, and the run waits until there is one', async () => {
    const { id } = await study.ask('match-question', QUESTION);
    const stop = await nextStop(scientist, id);
    expect(stop).toMatchObject({ at: 'options', run: { stateReason: 'options_offered' } });
    const [item] = stop.question!.items;
    expect(item.options.length).toBeGreaterThan(1);
    const choose = (optionId: string | null) => ({ outcome: 'chosen', choices: [{ itemId: item.id, optionId }] });
    expect(await refused(stop, choose('of-nobody'))).toMatchObject({ details: { code: 'answer_not_offered' } });
    await refused(stop, { outcome: 'chosen', choices: [] });
    await refused(stop, { outcome: 'approved' });
    await refused(stop, { ...choose(null), text: 'Use whatever you think is best' });
    expect(await runOf(scientist, id)).toMatchObject({ state: 'awaiting_approval', lastSeq: stop.run.lastSeq });
    expect((await questionsOf(scientist, id)).at(-1)!.answer).toBeNull();
    expect((await answer(stop, choose(item.options[0].id))).ok()).toBe(true);
    expect((await nextStop(scientist, id)).question?.id).not.toBe(stop.question!.id);
  });

  test('AXI-3057: the record of a completed run holds the analyses and settings proposed, and the ones the person chose', async () => {
    const { id } = await study.ask('match-question', QUESTION);
    // Not the first one offered, so that a choice made for the person would show.
    const lastOffered = (stop: Stop['question']) => comparing(stop!).map((choice, index) => {
      const { options } = stop!.items[index];
      return options.some(({ reason }) => reason) ? { ...choice, optionId: options.at(-1)!.id } : choice;
    });
    const stops = await playUntil(scientist, id, 'end', lastOffered);
    expect(stops.at(-1)!.run.state).toBe('completed');
    const asked = (await questionsOf(scientist, id)).filter(({ kind }) => kind === 'options');
    const analysis = asked.find(({ items }) => items[0].options.some(({ reason }) => reason))!;
    const settings = asked.slice(asked.indexOf(analysis) + 1);
    expect(settings.length, 'settings were asked too').toBeGreaterThan(0);
    expect(analysis.items[0].options.length).toBeGreaterThan(1);
    const chosen = analysis.items[0].options.at(-1)!;
    expect(analysis.answer!.choices).toEqual([{ itemId: analysis.items[0].id, optionId: chosen.id }]);
    for (const { items, answer: given } of settings) expect(given!.choices.map(({ itemId }) => itemId)).toEqual(items.map(({ id: item }) => item));
    const events = await eventsOf(scientist, id);
    expect(events.filter(({ type }) => type === 'question_asked')).toHaveLength(stops.length - 1);
    const recorded = events.filter(({ type }) => type === 'question_answered').map(({ detail }) => JSON.stringify(detail));
    expect(recorded.some((detail) => detail.includes(chosen.id)), 'the log names the choice').toBe(true);
    expect((await answerOf(scientist, id)).text).toContain(chosen.label.en);
    const { tools } = await skillOf(scientist, 'match-question');
    const allowed = tools.map((tool) => tool.id);
    for (const call of await callsOf(scientist, id)) expect(allowed.concat('ask_user', 'reach_checkpoint'), call).toContain(call);
  });

  test('AXI-3057: another question asked in the middle of a run cancels it and begins a new one', async () => {
    const old = await nextStop(scientist, (await study.ask('match-question', QUESTION)).id);
    expect(old.run.state).toBe('awaiting_approval');
    const body = { ...runBody(study.id, 'do_it', 'match-question', 'Does the score change with age?'), replacesRunId: old.run.id };
    const { id } = await read<Run>(scientist.api.post(`${API}/agent-runs`, { data: body }));
    expect(id).not.toBe(old.run.id);
    await expect.poll(() => runOf(scientist, old.run.id)).toMatchObject({ state: 'cancelled', stateReason: 'question_changed' });
    expect((await answer(old, { outcome: 'chosen', choices: firstOption(old.question!) })).ok(), 'the old question takes no answer any more').toBe(false);
    const stop = await nextStop(scientist, id);
    expect(stop.at).toBe('options');
    await scientist.api.post(`${API}/agent-runs/${id}/cancel`);
  });

  test('AXI-3057: a person whose role lacks a tool that a skill needs is not offered the skill, and cannot start it', async () => {
    const person = await Writer.join();
    try {
      await givePack(person.roleId, 'operator');
      expect(await idsOf(person.person)).toEqual(OPERATOR);
      const begin = () => person.person.api.post(`${API}/agent-runs`, { data: runBody(person.person.place.projectId, 'do_it', 'set-up-study', TWO_QUESTIONS) });
      await withoutTool('studies.save_protocol', person.roleId, async () => {
        expect(await idsOf(person.person)).toEqual(OPERATOR.filter((id) => id !== 'set-up-study'));
        expect((await begin()).ok()).toBe(false);
      });
      expect(await idsOf(person.person)).toEqual(OPERATOR);
      expect((await begin()).status()).toBe(201);
    } finally {
      await takePack(person.roleId, 'operator');
      await person.leave();
    }
  });
});
