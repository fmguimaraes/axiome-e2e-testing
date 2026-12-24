import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { addResult, approveMethod } from './harness/people';
import { agree, answerOf, nextStop, playUntil, prefer, proposals, type Stop } from './harness/play';
import { AGE, DOSE, METHODS, NOT_APPROVED, SCORE } from './harness/planned';
import { armRows, Study, type Asked } from './harness/study';

/** AXI-3082 (epic AXI-3019). Scenarios and how to run them: `tests/AXI-3019/SCENARIOS.md`. */
const LAUNCH = 'studies.launch_question';

test.describe('Run the planned analyses', { tag: ['@SI-085', '@SI-083', '@SI-071', '@SI-047'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 175_000 });
  let scientist: Person;
  let study: Study;
  let dataset: string;

  test.beforeAll(async () => {
    if (PASSWORD) for (const method of METHODS) await approveMethod(method);
  });
  test.beforeEach(async () => {
    scientist = await Person.scientist();
    study = await Study.begin(scientist);
    dataset = await study.addData(armRows(), 'Arms');
  });
  test.afterEach(async () => {
    await study?.remove();
    await scientist.api.dispose();
  });

  const launched = async (planned: Asked[]) => {
    const plan = await study.plan(planned);
    const { id } = await study.ask('run-planned-analyses', 'Run the planned analyses');
    return { plan, id };
  };
  /** The analyses of the plan that ran, in the order in which each ran first. */
  const history = async (plan: Awaited<ReturnType<Study['plan']>>) => {
    const links = await study.links(plan);
    const all = await Promise.all(links.map(async ({ viewAnalysisId }) => ({ viewAnalysisId, runs: await study.runsOf(viewAnalysisId) })));
    return all.sort((a, b) => a.runs[0].launchedAt.localeCompare(b.runs[0].launchedAt));
  };
  const nameOf = async (id: string) => (await study.analyses()).find((each) => each.id === id)!.name;

  test('AXI-3082: a plan of three questions has exactly its three analyses launched, in the order of the plan, each with its status', async () => {
    const aside = await addResult(scientist, { projectId: study.id, datasetId: dataset }, 'Not in the plan', false);
    const { plan, id } = await launched([SCORE, AGE, DOSE]);
    const stops = await playUntil(scientist, id);
    expect(stops.at(-1)!.run.state).toBe('completed');
    expect((await proposals(scientist, id)).map(({ toolId, status }) => [toolId, status])).toEqual([SCORE, AGE, DOSE].map(() => [LAUNCH, 'applied']));
    const ran = await history(plan);
    expect(ran).toHaveLength(3);
    const names = await Promise.all(ran.map(({ viewAnalysisId }) => nameOf(viewAnalysisId)));
    [SCORE, AGE, DOSE].forEach(({ text }, at) => expect(names[at]).toContain(text.slice(0, 12)));
    for (const { runs } of ran) expect(runs).toHaveLength(1);
    expect(await study.runsOf(aside), 'an analysis outside the plan is left alone').toEqual([]);
    const { text } = await answerOf(scientist, id);
    const at = [SCORE, AGE, DOSE].map((each) => text.indexOf(each.text));
    expect(at.every((each) => each >= 0) && at[0] < at[1] && at[1] < at[2], text).toBe(true);
  });

  const untilFailure = async (id: string): Promise<Stop> => {
    const stop = (await playUntil(scientist, id, 'options')).at(-1)!;
    expect(stop.at).toBe('options');
    expect(stop.question!.items[0].text.en).toContain('failed');
    const said = stop.question!.summary;
    expect(said, 'the step it stopped at, or that there was none').toMatch(/stopped (at the step `[\w.-]+`|before its first step)/);
    expect(said, 'which analysis, where the reason can be read').toMatch(/open it to read why \[analysis [0-9a-f-]{36}\]/);
    expect(stop.question!.items[0].options.map(({ value }) => value).sort()).toEqual(['retry', 'skip', 'stop']);
    return stop;
  };

  test('AXI-3082: an analysis that fails stops the run there, and the next one is proposed only once the person skips it', async () => {
    const { plan, id } = await launched([NOT_APPROVED, SCORE]);
    const failed = await untilFailure(id);
    const [first] = await history(plan);
    expect(first.runs).toMatchObject([{ status: 'failed' }]);
    expect(await proposals(scientist, id), 'the next one is not proposed yet').toHaveLength(1);
    await agree(scientist, failed, prefer('skip'));
    const next = await nextStop(scientist, id);
    expect(next).toMatchObject({ at: 'proposal', proposal: { toolId: LAUNCH } });
    await agree(scientist, next);
    expect((await playUntil(scientist, id)).at(-1)!.run.state).toBe('completed');
    const [, second] = await history(plan);
    expect(second.runs).toHaveLength(1);
    expect(await study.runsOf(first.viewAnalysisId), 'the skipped one was not run again').toHaveLength(1);
  });

  test('AXI-3082: a person who tries a failed analysis again has it proposed and run once more', async () => {
    const { plan, id } = await launched([NOT_APPROVED, SCORE]);
    await agree(scientist, await untilFailure(id), prefer('retry'));
    const again = await nextStop(scientist, id);
    expect(again).toMatchObject({ at: 'proposal', proposal: { toolId: 'studies.relaunch_question' } });
    const [{ viewAnalysisId }] = await history(plan);
    expect(await study.runsOf(viewAnalysisId), 'not before the approval').toHaveLength(1);
    await agree(scientist, again);
    expect((await nextStop(scientist, id)).at).toBe('end');
    expect(await study.runsOf(viewAnalysisId)).toMatchObject([{ status: 'failed' }, { status: 'failed' }]);
  });

  test('AXI-3082: after a failure the person can stop, and the rest of the plan is not launched', async () => {
    const { plan, id } = await launched([NOT_APPROVED, SCORE]);
    await agree(scientist, await untilFailure(id), prefer('stop'));
    expect((await nextStop(scientist, id)).at).toBe('end');
    expect(await proposals(scientist, id)).toHaveLength(1);
    expect(await history(plan)).toHaveLength(1);
    expect((await answerOf(scientist, id)).text).toMatch(/fail/i);
  });
});
