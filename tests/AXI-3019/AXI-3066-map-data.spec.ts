import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { decide, nextStop, playUntil, prefer, proposalInFull, proposals, type Stop } from './harness/play';
import { callsOf } from './harness/skills';
import { armRows, newLetters, Study, TWO_DICTIONARIES, type Row } from './harness/study';

/** AXI-3066 (epic AXI-3019). Scenarios and how to run them: `tests/AXI-3019/SCENARIOS.md`. */
const READS = ['datasets.list_for_project', 'datasets.get', 'datasets.get_column_statistics', 'projects.list_column_meanings', 'semantic_profiles.list_project_variables'];

/** Known columns, one that shares a word with a variable of the organisation, and the rest to 200. */
function wideRows(painColumn: string): Row[] {
  const [head, ...rows] = armRows();
  const more = Array.from({ length: 200 - head.length - 1 }, (_, i) => `m_${i}`);
  return [[...head, painColumn, ...more], ...rows.map((row, at) => [...row, at % 10, ...more.map((_, i) => (at * i) % 97)])];
}

const twoMeanings = (): Row[] => armRows().map((row, at) => [...row, at === 0 ? 'biomarker' : 'IL6', at === 0 ? 'expression' : at % 9]);

test.describe('Map my data', { tag: ['@SI-085', '@SI-083', '@SI-049'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 170_000 });
  let scientist: Person;
  let study: Study;

  test.beforeEach(async () => { scientist = await Person.scientist(); });
  test.afterEach(async () => {
    await study?.remove();
    await scientist.api.dispose();
  });

  const meaningOf = async (dataset: string, column: string) => (await study.meanings(dataset)).find(({ sourceField }) => sourceField === column)!;

  test('AXI-3066: 200 columns are proposed for in under 30 seconds, as a difference with the dictionary, and written only once approved', async () => {
    const column = `pain_${newLetters()}`;
    study = await Study.begin(scientist);
    await study.useDictionary();
    const dataset = await study.addData(wideRows(column), 'Two hundred columns');
    expect(await study.meanings(dataset)).toHaveLength(200);
    const names = async () => (await study.dictionary()).fields.find(({ field }) => field === 'pain_level')!.aliases;
    const before = await names();
    const asked = Date.now();
    const { id } = await study.ask('map-data', 'Map the columns of my dataset');
    const proposed = (await playUntil(scientist, id, 'proposal')).at(-1)!;
    const seconds = (Date.now() - asked) / 1000;
    expect(proposed.proposal).toMatchObject({ toolId: 'semantic_profiles.change_project_variables', status: 'proposed' });
    expect(seconds).toBeLessThan(30);
    test.info().annotations.push({ type: 'seconds to the proposal', description: seconds.toFixed(1) });
    expect(await names(), 'nothing is written before the approval').toEqual(before);
    const { dryRun } = await proposalInFull(scientist, proposed.proposal!.id);
    expect(JSON.stringify(dryRun.before)).not.toContain(column);
    expect(JSON.stringify(dryRun.after)).toContain(column);
    for (const name of before) expect(JSON.stringify(dryRun.after), 'the names it had stay').toContain(name);
    try {
      expect((await decide(scientist, proposed.proposal!.id, 'approve')).ok()).toBe(true);
      await expect.poll(names).toEqual([...before, column]);
    } finally {
      await study.setAliases('pain_level', before);
    }
  });

  /** Until the run proposes, answering “marker” where it is offered. */
  const proposing = async (dataset: string): Promise<Stop[]> => {
    expect(await meaningOf(dataset, 'biomarker')).toMatchObject({ status: 'ambiguous', canonicalField: null });
    const { id } = await study.ask('map-data', 'Map the columns of my dataset');
    return playUntil(scientist, id, 'proposal', prefer('marker', 'expression_value'));
  };

  test('AXI-3066: a column with two possible meanings is asked about with both, read from the structure only, and has the chosen one after the approval', async () => {
    study = await Study.begin(scientist, TWO_DICTIONARIES);
    const dataset = await study.addData(twoMeanings(), 'Two meanings');
    const stops = await proposing(dataset);
    const { items } = stops.find(({ at }) => at === 'options')!.question!;
    const { candidates } = await meaningOf(dataset, 'biomarker');
    const about = items.find(({ text }) => text.en.includes('biomarker'))!;
    expect(about.options.map(({ value }) => value).sort()).toEqual(candidates!.map(({ field }) => field).sort());
    expect(about.options.length).toBeGreaterThanOrEqual(2);
    expect(about.options.length).toBeLessThanOrEqual(3);
    expect(about.noneAllowed).toBe(true);
    const { run, proposal } = stops.at(-1)!;
    const reads = (await callsOf(scientist, run.id)).filter((name) => /\./.test(name) && !name.endsWith('choose_column_meanings'));
    expect(new Set(reads)).toEqual(new Set(READS));
    expect(await meaningOf(dataset, 'biomarker')).toMatchObject({ status: 'ambiguous', canonicalField: null });
    const { dryRun } = await proposalInFull(scientist, proposal!.id);
    expect(JSON.stringify(dryRun.after)).toContain('"canonicalField":"marker"');
    expect(JSON.stringify(dryRun.before)).toMatch(/"sourceField":"biomarker"[^}]*"canonicalField":null/);
    expect((await decide(scientist, proposal!.id, 'approve')).ok()).toBe(true);
    await expect.poll(() => meaningOf(dataset, 'biomarker')).toMatchObject({ status: 'matched', canonicalField: 'marker' });
    expect(await meaningOf(dataset, 'expression')).toMatchObject({ status: 'matched', canonicalField: 'expression_value' });
  });

  test('AXI-3066: a mapping that is not approved changes nothing', async () => {
    study = await Study.begin(scientist, TWO_DICTIONARIES);
    const dataset = await study.addData(twoMeanings(), 'Two meanings');
    const { proposal, run } = (await proposing(dataset)).at(-1)!;
    const before = await study.meanings(dataset);
    expect((await decide(scientist, proposal!.id, 'reject')).ok()).toBe(true);
    await nextStop(scientist, run.id);
    expect((await proposals(scientist, run.id)).map(({ status }) => status)).toEqual(['rejected']);
    expect(await study.meanings(dataset)).toEqual(before);
  });
});
