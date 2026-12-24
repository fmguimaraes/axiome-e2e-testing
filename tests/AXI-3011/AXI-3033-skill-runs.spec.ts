import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { administrator, API, eventsOf, QUESTION, reach, read, runBody, runOf } from '../AXI-3006/harness/runs';
import { reportIsChecked } from '../AXI-3007/harness/checked-report';
import { callsOf, refusalsOf, servedTools } from '../AXI-3007/harness/tools';
import { done, keepingPacks, PACK, questionsOf, setPack, skillOf, withoutTool, Writer } from './harness/writer';

/** AXI-3033 (epic AXI-3011). Scenarios and how to run them: `tests/AXI-3011/SCENARIOS.md`. */
const GENERAL = 'ask-about-this-project';
interface SkillRun { skillId: string; skillVersion: string; state: string; stateReason: string }

test.describe('Runs with a skill', { tag: ['@SI-081', '@SI-083', '@SI-085'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 120_000 });
  let writer: Writer;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    if (!PASSWORD) return;
    await reportIsChecked();
    writer = await Writer.join();
  });
  test.afterAll(() => writer?.leave());

  const toolsUsed = async (id: string) =>
    [...new Set((await eventsOf(writer.person, id)).filter(({ type }) => type === 'tool_call').map(({ detail }) => String(detail.tool)))].sort();
  const answered = async (skillId: string) => {
    const { id } = await writer.start(skillId, QUESTION);
    expect((await reach(writer.person, id)).state).toBe('completed');
    return id;
  };
  const refusalOf = async (skillId: string, more: Record<string, unknown> = {}) => {
    const answer = await writer.person.api.post(`${API}/agent-runs`, { data: { ...runBody(writer.person.place.projectId, 'ask', skillId), ...more } });
    return { status: answer.status(), details: ((await answer.json()) as { details?: Record<string, unknown> }).details };
  };

  test('AXI-3033: the same question uses the tools of the chosen skill and no other, and the run records the skill and its version', async () => {
    const [narrow, wide] = [await skillOf(writer.person, 'update-this-project'), await skillOf(writer.person, GENERAL)];
    const runs = [await answered(narrow.id), await answered(wide.id), await answered('none')];
    const used = await Promise.all(runs.map(toolsUsed));
    expect(used[0]).toEqual(['projects.get']);
    expect(used[1]).toEqual(expect.arrayContaining(['datasets.list_for_project', 'projects.get', 'studies.list']));
    const allowed = wide.tools.map(({ id }) => id);
    expect(used[1].filter((tool) => !allowed.includes(tool))).toEqual([]);
    for (const [at, { id: skillId, version: skillVersion }] of [narrow, wide, wide].entries()) {
      expect(await read<SkillRun>(writer.person.api.get(`${API}/agent-runs/${runs[at]}`))).toMatchObject({ skillId, skillVersion });
      expect((await eventsOf(writer.person, runs[at]))[0]).toMatchObject({ type: 'run_created', detail: { skill_id: skillId, skill_version: skillVersion } });
    }
  });

  test('AXI-3033: a tool the person may use and her skill does not have is refused when the model asks for it', async () => {
    const skill = await skillOf(writer.person, 'update-this-project');
    const { id } = await writer.start(skill.id, 'Please rehearse a tool outside the skill');
    expect((await reach(writer.person, id)).state).toBe('completed');
    const events = await eventsOf(writer.person, id);
    const [refusal, ...others] = refusalsOf(events);
    expect(others).toEqual([]);
    expect(refusal).toMatchObject({ code: 'tool_not_offered', tool: expect.any(String) });
    expect(skill.tools.map((tool) => tool.id)).not.toContain(refusal.tool);
    expect(callsOf(events), 'nothing reached the platform').toEqual([]);
    const { text } = await read<{ text: string }>(writer.person.api.get(`${API}/agent-runs/${id}/answer`));
    expect(text).toContain('The platform refused it, and nothing was changed.');

    // It is the skill that refuses: the organisation leaves this tool open, and to her role.
    const admin = await administrator();
    const tool = (await servedTools(admin)).tools.find((each) => each.id === refusal.tool)!;
    await admin.api.dispose();
    expect(tool.closedBecause).toBeNull();
    expect(tool.removedFrom.map(({ roleId }) => roleId)).not.toContain(writer.roleId);
  });

  test('AXI-3033: a tool taken from the role closes the skill that needs it, with the reason, and is left out of a run without a skill', async () => {
    const skill = async () => (await writer.skills()).find(({ id }) => id === GENERAL)!;
    expect((await skill()).unavailable).toBeNull();
    await withoutTool('studies.list', writer.roleId, async () => {
      expect((await skill()).unavailable).toMatchObject({ reason: 'skill_tool_removed', tools: [{ id: 'studies.list' }] });
      expect(await refusalOf(GENERAL)).toMatchObject({ status: 409, details: { code: 'skill_unavailable', reason: 'skill_tool_removed' } });
      const used = await toolsUsed(await answered('none'));
      expect(used).toContain('datasets.list_for_project');
      expect(used).not.toContain('studies.list');
    });
    expect((await skill()).unavailable).toBeNull();
    expect(await toolsUsed(await answered(GENERAL))).toContain('studies.list');
  });

  test('AXI-3033: a run stops where its skill wants a person, reads nothing more until she approves, and nobody else can approve', async () => {
    const { person } = writer;
    const { id } = await writer.start('verify-report', 'Verify the report');
    expect(await reach(person, id, ['awaiting_approval'])).toMatchObject({ state: 'awaiting_approval', stateReason: 'checkpoint_reached' });
    const [question] = await questionsOf(person, id);
    expect(question).toMatchObject({ kind: 'checkpoint', stepId: 'choose', answer: null });
    expect(await toolsUsed(id)).not.toContain('report_verifications.list_numbers');
    const approve = ({ api }: Person) => api.post(`${API}/agent-runs/${id}/questions/${question.id}/answer`, { data: { outcome: 'approved' } });
    const scientist = await Person.scientist();
    expect([403, 404]).toContain((await approve(scientist)).status());
    await scientist.api.dispose();
    expect(await runOf(person, id)).toMatchObject({ state: 'awaiting_approval' });
    expect((await questionsOf(person, id))[0].answer).toBeNull();

    await done(approve(person));
    expect(await reach(person, id)).toMatchObject({ state: 'completed', stateReason: 'answered' });
    expect(await toolsUsed(id)).toContain('report_verifications.list_numbers');
  });

  test('AXI-3033: a run that is not approved ends there, without the step that would have followed', async () => {
    const { id } = await writer.start('verify-report', 'Verify the report');
    await reach(writer.person, id, ['awaiting_approval']);
    const [question] = await questionsOf(writer.person, id);
    await done(writer.person.api.post(`${API}/agent-runs/${id}/questions/${question.id}/answer`, { data: { outcome: 'declined' } }));
    await reach(writer.person, id);
    expect(await toolsUsed(id)).not.toContain('report_verifications.list_numbers');
  });

  test('AXI-3033: a skill that works on a page does not start without one, nor with an input it does not have', async () => {
    expect(await refusalOf('verify-report', { projectId: undefined, pageContext: undefined })).toMatchObject({ status: 409, details: { code: 'skill_input_missing', fields: ['open-item'] } });
    expect(await refusalOf('verify-report', { skillInputs: { unheard: 'of' } })).toMatchObject({ status: 400, details: { code: 'invalid_request' } });
    const { id } = await writer.start('verify-report', 'Verify the report');
    expect((await writer.person.api.post(`${API}/agent-runs/${id}/cancel`)).ok()).toBe(true);
  });

  test('AXI-3033: when its pack is turned off, a run in progress finishes and a new one is refused', async () => {
    const { person } = writer;
    const { id } = await writer.start('verify-report', 'Verify the report');
    await reach(person, id, ['awaiting_approval']);
    await keepingPacks(async (admin, before) => {
      await setPack(admin, { ...before.find((pack) => pack.id === PACK)!, enabled: false });
      expect(await refusalOf('verify-report')).toMatchObject({ status: 409, details: { reason: 'skill_pack_disabled' } });
      const [question] = await questionsOf(person, id);
      await done(person.api.post(`${API}/agent-runs/${id}/questions/${question.id}/answer`, { data: { outcome: 'approved' } }));
      expect((await reach(person, id)).state).toBe('completed');
    });
  });
});
