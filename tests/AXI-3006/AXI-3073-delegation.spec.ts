import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, type Person } from '../AXI-3009/harness/agents-local';
import { startOn, WORKSPACE_APPROVER, withoutRight, withStudy } from '../AXI-3008/harness/proposals';
import { NO_RECORDS, rows } from '../AXI-3008/harness/records';
import { makeWorld, platformAt, ROLE, type World } from '../AXI-3010/harness/world';
import { agree, nextStop, reply } from '../AXI-3019/harness/play';
import { armRows, Study } from '../AXI-3019/harness/study';
import { withLeaver } from './harness/people';
import { adminAt, administrator, API, ask, changesOf, endOpenRuns, eventsOf, MAY_STOP, ofType, reach, read, runOf, steer, thinking, type Run } from './harness/runs';

const LONG = 'Rehearse a long step';
const SHORT_TOKEN = Number(process.env.AGENTS_LOCAL_RUN_ACCESS_SECONDS ?? 0);
const NO_SHORT_TOKEN = 'needs a stack whose runs may act for a few seconds only: set AGENTS_LOCAL_RUN_ACCESS_SECONDS=15 for `agents-local.sh up` and for this test';

const show = (owner: Person, id: string, visibility: 'public' | 'private') =>
  read(owner.api.patch(`${API}/projects/${id}/visibility`, { data: { visibility } }));
const answerOf = async (person: Person, id: string) => (await read<{ text: string }>(person.api.get(`${API}/agent-runs/${id}/answer`))).text;
const projectCall = async (person: Person, id: string) =>
  ofType(await eventsOf(person, id), 'tool_call').map(({ detail }) => detail).find(({ tool }) => tool === 'projects.get');

/** AXI-3073 (epic AXI-3006): a run acts as its person, and no longer than the person may. Scenarios and how to run them: `tests/AXI-3006/SCENARIOS.md`. */
test.describe('Agent runs: acting for a person', { tag: ['@SI-081', '@SI-011'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 240_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  test('AC1 (AXI-3073) — a person who loses the project in the middle of a run: the run reads nothing of it', async () => {
    test.skip(SHORT_TOKEN > 0, 'a long step outlives the short authorization of this stack');
    await withLeaver(world.person.place, ({ person }) => withStudy(world.person, async ({ id: study, name }) => {
      const allowed = await ask(person, study, LONG);
      expect((await reach(person, allowed.id)).state).toBe('completed');
      expect(await projectCall(person, allowed.id), 'control: with the right to read it').toMatchObject({ status: 'ok' });
      expect(await answerOf(person, allowed.id)).toContain('did not refuse it');

      const { id } = await ask(person, study, LONG);
      await thinking(person, id);
      await show(world.person, study, 'private');
      await reach(person, id);
      await show(world.person, study, 'public');
      expect(['refused', 'failed']).toContain((await projectCall(person, id))?.status);
      const answer = await answerOf(person, id);
      expect(answer).toContain('The platform refused it');
      expect(answer).not.toContain(name);
    }), WORKSPACE_APPROVER);
  });

  test('AC1 EC1 (AXI-3073) — a person who loses the right to use agents in the middle of a run: the run fails and says so', async ({ page }) => {
    test.skip(SHORT_TOKEN > 0, 'a long step outlives the short authorization of this stack');
    const admin = await administrator();
    await withLeaver(world.person.place, async ({ person, loseAgents }) => {
      const { id } = await ask(person, world.project.id, LONG);
      await thinking(person, id);
      await loseAgents();
      const now = () => read<Run>(admin.api.get(`${API}/agent-admin/runs/${id}`));
      await expect.poll(async () => (await now()).state, { timeout: 60_000 }).toBe('failed');
      expect((await now()).stateReason).toContain('AGENT_RUN_USER_NOT_PERMITTED');
      await adminAt(page, `/agents/runs/${id}`);
      await expect(page.getByTestId('agent-run-state')).toContainText('Failed');
      await expect(page.getByTestId('agent-run-state')).toContainText('The person no longer has the right to use the assistant');
    });
    await admin.api.dispose();
  });

  test('FR3 EC2 (AXI-3073) — the authorization of a run ends during a long step: it pauses, asks its person, and goes on with a new one', async ({ page }) => {
    test.skip(SHORT_TOKEN === 0, NO_SHORT_TOKEN);
    const { person, project } = world;
    const { id } = await ask(person, project.id, LONG);
    const paused = await reach(person, id, ['paused']);
    expect([paused.state, paused.stateReason]).toEqual(['paused', 'token_expired']);
    await adminAt(page, `/agents/runs/${id}`);
    await expect(page.getByTestId('agent-run-state')).toContainText('The person’s authorization ran out');
    // An administrator has no authorization to give it: only the person has.
    const admin = await administrator();
    const byAdmin = await steer(admin, id, 'resume');
    expect(byAdmin.status()).toBe(409);
    expect(await byAdmin.text()).toContain('run_needs_its_user');
    await admin.api.dispose();
    await read(steer(person, id, 'resume'));
    expect((await reach(person, id)).state).toBe('completed');
    expect((await changesOf(person, id)).map(({ to }) => to)).toEqual(['planning', 'paused', 'planning', 'completed']);
  });

  test('FR3 (AXI-3073) — a run acts with an authorization for its person, for itself and for a time, which is withdrawn at its end', async () => {
    test.skip(!MAY_STOP, NO_RECORDS);
    const { person, project } = world;
    const { id } = await ask(person, project.id, 'Which datasets does this project hold?');
    await reach(person, id);
    const { id: me } = await read<{ id: string }>(person.api.get(`${API}/auth/me`));
    const issued = rows<{ user_id: string; organization_id: string; seconds: number }>(
      `SELECT user_id, organization_id, extract(epoch FROM expires_at - issued_at)::int AS seconds FROM user_svc.agent_run_tokens WHERE run_id = '${id}'`);
    expect(issued).toHaveLength(1);
    expect(issued[0]).toMatchObject({ user_id: me, organization_id: person.place.organizationId });
    expect(Math.abs(issued[0].seconds - (SHORT_TOKEN || 3600)), 'the time it is good for').toBeLessThanOrEqual(5);
    const withdrawn = () => rows<{ reason: string }>(`SELECT reason FROM user_svc.agent_run_revocations WHERE run_id = '${id}'`);
    await expect.poll(withdrawn, { timeout: 60_000 }).toEqual([{ reason: 'completed' }]);
  });

  test.describe('while the run waits for an answer', () => {
    const QUESTION = 'Does the score differ between the three arms?';
    let study: Study;

    test.beforeAll(async () => {
      test.setTimeout(240_000);
      if (!PASSWORD) return;
      study = await Study.begin(world.person);
      await study.addData(armRows(), 'Arms');
    });
    test.afterAll(() => study?.remove());

    test('FR24 EC1 (AXI-3073) — the person loses a right the skill needs: the answer ends the run as refused, and nothing more is done', async ({ page }) => {
      await withLeaver(world.person.place, async ({ person }) => {
        const allowed = await nextStop(person, (await startOn(person, study.id, 'match-question', QUESTION)).id);
        expect(allowed.at).toBe('options');
        await agree(person, allowed);
        const next = await nextStop(person, allowed.run.id);
        expect(next.at, 'control: with the right, the run asks its next question').not.toBe('end');
        await endOpenRuns(person);

        const stop = await nextStop(person, (await startOn(person, study.id, 'match-question', QUESTION)).id);
        const { id } = stop.run;
        const callsBefore = ofType(await eventsOf(person, id), 'tool_call').length;
        await withoutRight('guided_analysis:view', async () => {
          await agree(person, stop);
          const ended = await reach(person, id);
          expect([ended.state, ended.stateReason]).toEqual(['failed', 'permission_refused: skill_tools_missing']);
        });
        expect(ofType(await eventsOf(person, id), 'tool_call')).toHaveLength(callsBefore);
        await adminAt(page, `/agents/runs/${id}`);
        await expect(page.getByTestId('agent-run-state')).toContainText('The person no longer has the right it needed');
      }, WORKSPACE_APPROVER);
    });

    test('EC1 (AXI-3073) — the person becomes an Investigator: the next answer is refused at once, and taken again when they are a member again', async () => {
      const { place } = world.person;
      const platform = await platformAt(place);
      await withLeaver(place, async ({ person, id: userId }) => {
        const become = (roleId: string) =>
          read(platform.patch(`${API}/workspaces/${place.workspaceId}/members/${userId}/role`, { data: { roleId } }));
        // Starting the run made the platform look up who this person is, moments ago.
        const { run, question } = await nextStop(person, (await startOn(person, study.id, 'match-question', QUESTION)).id);
        const choices = question!.items.map(({ id, options }) => ({ itemId: id, optionId: options[0].id }));
        const answer = () => reply(person, run.id, question!.id, { outcome: 'chosen', choices });
        await become(ROLE.Investigator);
        const refused = await answer();
        expect(refused.status()).toBe(403);
        expect(await refused.text()).toContain('mode_not_allowed');
        expect((await runOf(person, run.id)).state).toBe('awaiting_approval');
        await become(WORKSPACE_APPROVER);
        expect((await answer()).ok()).toBe(true);
      }, WORKSPACE_APPROVER);
      await platform.dispose();
    });
  });
});
