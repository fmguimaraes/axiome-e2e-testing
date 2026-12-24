import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { read } from '../AXI-3006/harness/runs';
import { answerOf, playUntil, prefer, proposals, questionsOf } from './harness/play';
import { callsOf } from './harness/skills';
import { newLetters, Study, unevenArms } from './harness/study';

/** AXI-3071 (epic AXI-3019). Scenarios and how to run them: `tests/AXI-3019/SCENARIOS.md`. */
const QUESTION = 'Does the score differ between the three arms?';
interface Match { route: string; templates: Array<{ templateId: string; name: string; fits: boolean }> }

test.describe('Match my question', { tag: ['@SI-085', '@SI-083', '@SI-067', '@SI-068'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 150_000 });
  let scientist: Person;
  let study: Study;
  let good: string;
  let bare: string;

  test.beforeAll(async () => {
    test.setTimeout(150_000);
    if (!PASSWORD) return;
    scientist = await Person.scientist();
    study = await Study.begin(scientist);
    good = await study.addData(unevenArms(), 'Arms');
    const subject = newLetters();
    bare = await study.addData([['subject_id', 'note'], ...['a', 'a', 'a', 'b', 'b', 'c'].map((note, at) => [`${subject}${at}`, note])], 'Remarks');
  });
  test.afterAll(async () => {
    await study?.remove();
    await scientist?.api.dispose();
  });

  const matches = (dataset: string) => read<Match>(scientist.api.get(`${study.at}/datasets/${dataset}/template-matches?analysisKind=compare_groups`));

  test('AXI-3071: a question that fits brings the analyses the platform finds, each with its reason, then the settings still open, and creates nothing', async () => {
    const before = await study.analyses();
    const { id } = await study.ask('match-question', `${QUESTION} In the dataset Arms.`);
    const stops = await playUntil(scientist, id, 'end', prefer('compare-groups', good));
    expect(stops.at(-1)!.run.state).toBe('completed');
    const asked = (await questionsOf(scientist, id)).filter(({ kind }) => kind === 'options');
    const analysis = asked.find(({ items }) => items[0].options.some(({ reason }) => reason))!;
    const { route, templates } = await matches(good);
    expect(route).not.toBe('unmatched');
    const fitting = templates.filter(({ fits }) => fits).map(({ templateId }) => templateId);
    const offered = analysis.items[0].options;
    expect(offered.length).toBeGreaterThan(1);
    for (const { value, reason } of offered) {
      expect(fitting, 'only what the platform says fits').toContain(value);
      expect(reason?.trim()).toBeTruthy();
    }
    const { text } = await answerOf(scientist, id);
    expect(text).toContain(offered[0].label.en);
    for (const part of ['Chosen by you', 'Still open', 'Nothing was created']) expect(text).toContain(part);
    expect(text, 'the question names two columns, and the platform found them').toMatch(/Settled by your question: [^\n]*→ (score|arm)/);
    const settings = asked.slice(asked.indexOf(analysis) + 1).flatMap(({ items }) => items);
    expect(settings.length, 'an open setting is asked, with its possible values').toBeGreaterThan(0);
    for (const { text: setting } of settings) expect(text.match(/Settled by your question: (.*)/)![1], 'what is settled is not asked').not.toContain(`${setting.en.match(/“(.+)”/)![1]} →`);
    for (const { options, noneAllowed } of settings) expect(options.length + Number(noneAllowed), 'more than one way to answer').toBeGreaterThan(1);
    expect(await callsOf(scientist, id)).toEqual(expect.arrayContaining(['questions.read', 'templates.match_dataset']));
    expect(await proposals(scientist, id)).toEqual([]);
    expect(await study.analyses()).toEqual(before);
  });

  test('AXI-3071: a question that no analysis fits is told so, with the closest ones and what the data lacks, and leaves no analysis behind', async () => {
    const { route, templates } = await matches(bare);
    expect(route).toBe('unmatched');
    const before = await study.analyses();
    const { id } = await study.ask('match-question', `${QUESTION} In the dataset Remarks.`);
    const stops = await playUntil(scientist, id, 'end', prefer('compare-groups', bare));
    expect(stops.at(-1)!.run.state).toBe('completed');
    const offeredAnalysis = (await questionsOf(scientist, id)).some(({ items }) => items.some(({ options }) => options.some(({ reason }) => reason)));
    expect(offeredAnalysis, 'nothing is offered that does not fit').toBe(false);
    const { text } = await answerOf(scientist, id);
    expect(text).toContain('No ready-made analysis fits this data');
    expect(templates.filter(({ name }) => text.includes(name)).length, 'the closest ones by name').toBeGreaterThan(0);
    expect(text).toContain('I created nothing');
    expect(text, 'who can still do it, and where').toContain('can write one by hand in the analysis plan');
    expect(await proposals(scientist, id)).toEqual([]);
    expect(await study.analyses()).toEqual(before);
  });
});
