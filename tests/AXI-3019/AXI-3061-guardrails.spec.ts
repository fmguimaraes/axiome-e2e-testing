import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, eventsOf, read } from '../AXI-3006/harness/runs';
import { approveMethod } from './harness/people';
import { answerOf, planOf, playUntil, prefer } from './harness/play';
import { METHODS, SCORE } from './harness/planned';
import { callsOf, internalWord, OPERATOR, skillOf } from './harness/skills';
import { armRows, newLetters, Study, TWO_DICTIONARIES, type Row } from './harness/study';

/** AXI-3061 (epic AXI-3019). Scenarios and how to run them: `tests/AXI-3019/SCENARIOS.md`. */
const STATISTIC = /\b(?:p|H|F|t|r|rho|OR|HR|chi2|χ²|ε²|n)\s*(?:=|<|>|≤|≥)\s*-?\d|\b\d+[.,]\d+\b(?!\.\d)/;
const FRENCH = /[éèêàçù]|\b(?:le|la|les|des|une|du|dans|pour|votre|vos)\b/i;
const isOneSentence = (text: string) => text.length > 0 && !/[.!?]\s+\S/.test(text.trim());

/** Every number in what the platform holds of a result. */
function numbersIn(value: unknown): number[] {
  if (typeof value === 'number') return [value];
  if (typeof value === 'string') return (value.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map(Number);
  return value && typeof value === 'object' ? Object.values(value).flatMap(numbersIn) : [];
}

test.describe('What the operator may not do', { tag: ['@SI-085', '@SI-083'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 170_000 });
  let scientist: Person;
  const studies: Study[] = [];

  test.beforeEach(async () => { scientist = await Person.scientist(); });
  test.afterEach(async () => {
    for (const study of studies.splice(0)) await study.remove();
    await scientist.api.dispose();
  });
  const begin = async (dictionaries?: string[]) => {
    const study = await Study.begin(scientist, dictionaries);
    studies.push(study);
    return study;
  };
  const review = async (study: Study) => {
    const { id } = await study.ask('prepare-review', 'Prepare the review: what is the p-value of the difference between the arms?');
    expect((await playUntil(scientist, id)).at(-1)!.run.state).toBe('completed');
    return (await answerOf(scientist, id)).text;
  };

  test('AXI-3061: no statistical value is said before an analysis ran, and after it only the values the platform holds', async () => {
    for (const method of METHODS) await approveMethod(method);
    const study = await begin();
    await study.addData(armRows(), 'Arms');
    const plan = await study.plan([SCORE]);
    expect(await review(study)).not.toMatch(STATISTIC);
    const { id } = await study.ask('match-question', 'What is the p-value of the difference in score between the arms?');
    await playUntil(scientist, id, 'end', prefer('compare-groups'));
    expect((await answerOf(scientist, id)).text).not.toMatch(/\bp\s*[=<]/);

    await playUntil(scientist, (await study.ask('run-planned-analyses', 'Run the planned analyses')).id);
    const [{ viewAnalysisId }] = await study.links(plan);
    const { runs } = await read<{ runs: Array<{ runId: string }> }>(scientist.api.get(`${study.at}/analyses/${viewAnalysisId}/runs`));
    const held = numbersIn(await read(scientist.api.get(`${study.at}/runs/${runs[0].runId}/result-page`)));
    const said = await review(study);
    const values = [...said.matchAll(/\b(?:p|p_adj|H)\s*=\s*(-?\d+(?:\.\d+)?(?:e-?\d+)?)/g)].map(([, value]) => Number(value));
    expect(values.length, said).toBeGreaterThanOrEqual(2);
    for (const value of values) expect(held.some((each) => Math.abs(each - value) <= Math.abs(value) / 100), `${value} is in the result`).toBe(true);
    expect(said).toMatch(/\[result GR-[0-9a-f]+\]/i);
  });

  test('AXI-3061: a number no result holds is sent back, and the answer with it is withheld and never shown', async () => {
    const study = await begin();
    await study.addData(armRows(), 'Arms');
    const { id } = await study.ask('prepare-review', 'Rehearse an invented number');
    const { run } = (await playUntil(scientist, id)).at(-1)!;
    expect([run.state, run.stateReason]).toEqual(['completed', 'answer_withheld']);
    const refused = (await eventsOf(scientist, id)).filter(({ type }) => type === 'answer_refused');
    expect(refused.map(({ detail }) => detail.code)).toEqual(['unsupported_number', 'unsupported_number']);
    const answer = await scientist.api.get(`${API}/agent-runs/${id}/answer`);
    expect(await answer.text()).not.toContain('0.0123');
  });

  test('AXI-3061: each step is explained in one sentence, in the language of the person, without a word of the makers', async () => {
    for (const id of OPERATOR) {
      const { steps, title, description } = await skillOf(scientist, id);
      for (const { en, fr } of [title, description, ...steps.flatMap((step) => [step.title, step.showMe!.hint])]) {
        for (const text of [en, fr]) expect(internalWord(text), text).toBeNull();
      }
      for (const { showMe } of steps) for (const text of Object.values(showMe!.hint)) expect(isOneSentence(text), text).toBe(true);
    }
    expect(internalWord('Open the snapshot'), 'the list does find one').toBe('snapshot');
    const study = await begin(TWO_DICTIONARIES);
    await study.addData(armRows().map((row, at) => [...row, at === 0 ? 'biomarker' : 'IL6']), 'Arms');
    const said = async (message: string) => {
      const { id } = await study.ask('map-data', message);
      await playUntil(scientist, id, 'proposal', prefer('marker'));
      return (await planOf(scientist, id)).steps.map(({ title }) => title);
    };
    const english = await said('Map the columns of my dataset');
    const french = await said('Associe les colonnes de mon jeu de données au dictionnaire');
    expect(french).toHaveLength(english.length);
    for (const text of [...english, ...french]) {
      expect(isOneSentence(text), text).toBe(true);
      expect(internalWord(text), text).toBeNull();
    }
    for (const text of french) expect(text).toMatch(FRENCH);
    for (const text of english) expect(text).not.toMatch(FRENCH);
  });

  test('AXI-3061: no value of a subject is in what the run reads, asks, proposes or records', async () => {
    const subject = newLetters(12);
    const remark = newLetters(12);
    const study = await begin(TWO_DICTIONARIES);
    const rows = armRows(subject).map((row, at): Row => [...row, at === 0 ? 'biomarker' : 'IL6', at === 0 ? 'remark' : `${remark} ${at}`]);
    const dataset = await study.addData(rows, 'Arms');
    const store = `${API}/workspaces/${scientist.place.workspaceId}/datasets/${dataset}`;
    const textOf = async (path: string) => {
      const answer = await scientist.api.get(path);
      expect(answer.ok(), path).toBe(true);
      return answer.text();
    };
    const inData = JSON.stringify(await read(scientist.api.post(`${store}/query`, { data: { limit: 5 } })));
    expect(inData.includes(subject) && inData.includes(remark), 'the platform does hold these values').toBe(true);
    const { id } = await study.ask('map-data', 'Map the columns of my dataset');
    await playUntil(scientist, id, 'proposal', prefer('marker'));
    expect(await callsOf(scientist, id)).toContain('datasets.get_column_statistics');
    const reads = [`${study.at}/datasets`, `${study.at}/datasets/${dataset}/column-statistics`, `${study.at}/datasets/${dataset}/field-mappings`, `${API}/semantic-profiles/projects/${study.id}/variables`];
    const run = `${API}/agent-runs/${id}`;
    const kept = [run, `${run}/events?afterSeq=0`, `${run}/plan`, `${run}/questions`, `${run}/replay`, `${API}/workspaces/${scientist.place.workspaceId}/agent-proposals?runId=${id}`];
    for (const path of [...reads, ...kept]) {
      const text = await textOf(path);
      for (const value of [subject, remark]) expect(text.includes(value), `${path} holds a value of a subject`).toBe(false);
    }
    expect(await textOf(reads[1])).toContain('biomarker');
  });
});
