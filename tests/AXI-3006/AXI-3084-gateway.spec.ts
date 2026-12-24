import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { inside, NO_STACK, PASSWORD, signIn, type Person } from '../AXI-3009/harness/agents-local';
import { answerTo, questionsOf, refused, startOn, whoIs, WORKSPACE_APPROVER, withStudy } from '../AXI-3008/harness/proposals';
import { makeWorkspace, makeWorld, type World } from '../AXI-3010/harness/world';
import { auditOfRun, audited } from './harness/evidence';
import { withLeaver } from './harness/people';
import { adminAt, API, ask, endOpenRuns, eventsOf, ofType, QUESTION, reach, read, runBody, runOf, steer, type Run } from './harness/runs';
import { closingOf, eventsHeardBy, followAs } from './harness/stream';

const OUTPUTS = ['plan', 'answer', 'confirmation', 'questions', 'proposals'];
const outputOf = (person: Person, id: string, output: string) => person.api.get(`${API}/agent-runs/${id}/${output}`);
const confirm = (person: Person, id: string) => person.api.post(`${API}/agent-runs/${id}/confirm-step`, { data: { stepId: 'any' } });
const answerQuestion = (person: Person, id: string, question: string, data: unknown = { outcome: 'approved' }) =>
  person.api.post(`${API}/agent-runs/${id}/questions/${question}/answer`, { data });

/** AXI-3084 (epic AXI-3006): runs through the gateway. Scenarios and how to run them: `tests/AXI-3006/SCENARIOS.md`. */
test.describe('Agent runs: the gateway', { tag: ['@SI-010', '@SI-012'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 240_000 });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  /** A run that has written its plan, and waits for its person. */
  async function waiting(person = world.person, projectId = world.project.id, words = 'Never applied'): Promise<string> {
    const { id } = await startOn(person, projectId, 'update-this-project', `Change the description to "${words}"`);
    expect((await reach(person, id, ['awaiting_approval'])).state).toBe('awaiting_approval');
    return id;
  }

  test('AC2 FR2 (AXI-3084) — each act of a person on a run is in the audit trail of the platform, with who and when', async () => {
    const { person } = world;
    const { id: me } = await whoIs(person);
    const id = await waiting();
    await read(steer(person, id, 'pause'));
    await read(steer(person, id, 'resume'));
    await read(steer(person, id, 'accept-plan'));
    expect((await reach(person, id)).state).toBe('completed');
    const stopped = await waiting();
    await read(steer(person, stopped, 'cancel'));
    const trail = (run: string) => () => auditOfRun(person, run);
    const acts: Array<[string, string, string]> = [[id, 'created', 'user'], [id, 'paused', 'user'], [id, 'resumed', 'user'], [id, 'plan_accepted', 'user'], [id, 'completed', 'agent'], [stopped, 'cancelled', 'user']];
    for (const [run, act, by] of acts) {
      const entry = await audited(trail(run), ({ action }) => action === `agent_run.${act}`);
      expect(entry, act).toMatchObject({ resourceId: run, userId: me, workspaceId: person.place.workspaceId });
      if (by === 'user') expect(entry.changes.actorKind, act).toBe('user');
      const { createdAt } = (await eventsOf(person, run)).find(({ seq }) => seq === entry.changes.seq)!;
      expect(Date.parse(String(entry.changes.occurredAt)), act).toBe(Date.parse(createdAt));
    }
    expect((await auditOfRun(person, id)).some(({ action }) => action === 'agent_run.cancelled'), 'control: the first one was not cancelled').toBe(false);
  });

  test('FR2 EC4 (AXI-3084) — two cancels at the same moment: both are answered, and the run is cancelled once', async () => {
    const { person } = world;
    const id = await waiting();
    const answers = await Promise.all([steer(person, id, 'cancel'), steer(person, id, 'cancel')]);
    for (const answer of answers) expect((await read<Run>(Promise.resolve(answer))).state).toBe('cancelled');
    expect((await read<Run>(steer(person, id, 'cancel'))).state, 'and a third, later').toBe('cancelled');
    const events = await eventsOf(person, id);
    expect(ofType(events, 'state_changed').filter(({ detail }) => detail.to === 'cancelled')).toHaveLength(1);
    expect(ofType(events, 'transition_refused')).toEqual([]);
    await audited(() => auditOfRun(person, id), ({ action }) => action === 'agent_run.cancelled');
    const cancels = (await auditOfRun(person, id)).filter(({ action }) => action === 'agent_run.cancelled');
    expect(new Set(cancels.map(({ changes }) => changes.seq)).size).toBe(1);
  });

  test('AC10 FR20 FR21 (AXI-3084) — from another workspace its own person can neither move a run on nor read what it wrote', async () => {
    const { person, project, who } = world;
    const other = await makeWorkspace(world);
    const elsewhere = { api: await signIn(who, inside(person.place.organizationId, other.id)), place: { ...person.place, workspaceId: other.id } } as Person;
    const no = async (answer: Promise<Parameters<typeof refused>[0]>) => { await refused(await answer, 409, 'run_workspace_mismatch'); };
    try {
      const id = await waiting();
      await no(steer(elsewhere, id, 'accept-plan'));
      await no(confirm(elsewhere, id));
      for (const output of OUTPUTS) await no(outputOf(elsewhere, id, output));
      await read(steer(person, id, 'pause'));
      await no(steer(elsewhere, id, 'resume'));
      expect((await runOf(person, id)).state, 'nothing moved it').toBe('paused');
      // Control: at home the same calls are judged by the state of the run.
      for (const output of ['plan', 'questions', 'proposals']) await read(outputOf(person, id, output));
      await read(steer(person, id, 'resume'));
      expect(await (await confirm(person, id)).text()).not.toContain('run_workspace_mismatch');
      await read(steer(person, id, 'accept-plan'));
      expect((await reach(person, id)).state).toBe('completed');

      const asking = await startOn(person, project.id, 'set-up-study', 'Set up the study for "Does it work?"');
      await expect.poll(async () => (await questionsOf(person, asking.id)).length, { timeout: 90_000 }).toBeGreaterThan(0);
      const [question] = await questionsOf(person, asking.id);
      await no(answerQuestion(elsewhere, asking.id, question.id, answerTo(question)));
      expect((await questionsOf(person, asking.id))[0].answer, 'it is still open').toBeNull();
      await read(answerQuestion(person, asking.id, question.id, answerTo(question)));
    } finally {
      await elsewhere.api.dispose();
      await endOpenRuns(person);
      await other.remove();
    }
  });

  test('AC11 FR21 (AXI-3084) — after losing the project its person sees the state of a run and none of its content, and can only stop it', async ({ page }) => {
    const words = `Told ${randomUUID()}`;
    await withLeaver(world.person.place, ({ person }) => withStudy(world.person, async ({ id: study }) => {
      const id = await waiting(person, study, words);
      const shown = () => read<Record<string, unknown>>(person.api.get(`${API}/agent-runs/${id}`));
      expect(JSON.stringify(await shown()), 'control: before').toContain(words);
      await read(outputOf(person, id, 'plan'));
      await read(world.person.api.patch(`${API}/projects/${study}/visibility`, { data: { visibility: 'private' } }));

      expect(await shown()).toMatchObject({ id, state: 'awaiting_approval', userMessage: null, pageContext: null, skillInputs: null });
      expect(await (await person.api.get(`${API}/agent-runs?limit=50`)).text()).not.toContain(words);
      for (const output of OUTPUTS) await refused(await outputOf(person, id, output), 404, 'project_unavailable');
      await refused(await steer(person, id, 'accept-plan'), 404, 'project_unavailable');
      await refused(await confirm(person, id), 404, 'project_unavailable');
      await refused(await answerQuestion(person, id, randomUUID()), 404, 'project_unavailable');
      await read(steer(person, id, 'pause'));
      await refused(await steer(person, id, 'resume'), 404, 'project_unavailable');
      await adminAt(page, `/agents/runs/${id}`);
      await expect(page.getByTestId('agent-run-state')).toContainText('Paused');
      await expect(page.getByText(words)).toHaveCount(0);
      expect((await read<Run>(steer(person, id, 'cancel'))).state).toBe('cancelled');
    }), WORKSPACE_APPROVER);
  });

  test('AC11 FR22 (AXI-3084) — an open stream closes within about a minute after its person lost the agents or the account', async ({ page }) => {
    const { person, project, who } = world;
    await withLeaver(person.place, (first) => withLeaver(person.place, async (second) => {
      const staying = await waiting();
      await followAs(page, 'staying', who, person, staying);
      for (const [name, leaver] of [['without agents', first], ['suspended', second]] as const) {
        await followAs(page, name, leaver.who, leaver.person, await waiting(leaver.person, project.id));
        await expect.poll(async () => (await eventsHeardBy(page, name)).length, { message: `${name} hears the run` }).toBeGreaterThan(0);
      }
      await first.loseAgents();
      await second.suspend();
      for (const name of ['without agents', 'suspended']) await expect.poll(() => closingOf(page, name), { timeout: 90_000, message: name }).not.toBeNull();
      expect(await closingOf(page, 'without agents')).toBe('refused');
      // Control: who kept her rights still hears her run, though as much time went by.
      expect(await closingOf(page, 'staying')).toBeNull();
      const heard = (await eventsHeardBy(page, 'staying')).length;
      await read(steer(person, staying, 'pause'));
      await expect.poll(async () => (await eventsHeardBy(page, 'staying')).length, { timeout: 15_000 }).toBeGreaterThan(heard);
    }));
  });

  test('FR2 (AXI-3084) — the stream brings every event of a run once and in order, and closes when the run is over', async ({ page }) => {
    const { person, project, who } = world;
    const { id } = await ask(person, project.id, QUESTION);
    await followAs(page, 'all', who, person, id);
    await expect.poll(() => closingOf(page, 'all'), { timeout: 60_000 }).toBe('ended');
    expect(await eventsHeardBy(page, 'all')).toEqual((await eventsOf(person, id)).map(({ seq }) => seq));
  });

  test('FR2 (AXI-3084) — a run is created once for one request, listed, read, and its plan and answer are for its owner alone', async () => {
    const { person } = world;
    const request = { data: runBody(world.project.id) };
    const run = await read<Run>(person.api.post(`${API}/agent-runs`, request));
    expect((await read<Run>(person.api.post(`${API}/agent-runs`, request))).id, 'the same request again').toBe(run.id);
    await reach(person, run.id);
    const listedRuns = await (await person.api.get(`${API}/agent-runs?limit=50`)).text();
    expect(listedRuns).toContain(run.id);
    expect((await read<{ text: string }>(outputOf(person, run.id, 'answer'))).text).not.toBe('');
    await withLeaver(person.place, async ({ person: colleague }) => {
      for (const output of OUTPUTS) expect([403, 404], output).toContain((await outputOf(colleague, run.id, output)).status());
    });
    const admin = await signIn('admin', inside(person.place.organizationId, person.place.workspaceId));
    expect([403, 404], 'an administrator').toContain((await admin.get(`${API}/agent-runs/${run.id}/answer`)).status());
    await admin.dispose();
  });
});
