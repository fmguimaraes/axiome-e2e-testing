import { expect, test } from '@playwright/test';
import { API } from '../AXI-3006/harness/runs';
import { addEvidence, decideOn } from '../AXI-3019/harness/people';
import { armRows, newLetters, Study } from '../AXI-3019/harness/study';
import { AGENTS_ROLE, makePerson, platformAt, ROLE, type World } from '../AXI-3010/harness/world';
import { HOME, newWord, NO_STACK, PASSWORD, Person, searchOnPage } from './harness/agents-local';
import { addPaper, indexed, noteWith, openMemory, textFile } from './harness/memory';

/** AXI-3106, AXI-3113, AXI-3115 (epic AXI-3009): one search over notes, papers and decisions, and what counts when they disagree. */
const worldOf = (person: Person, project: Study) => ({ who: 'scientist', person, project }) as unknown as World;

test.describe('The search in a project memory', { tag: ['@SI-084', '@SI-089'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 300_000 });

  test('AXI-3113: one word finds the note, the paper and the decision that hold it, and the person narrows it to who wrote', async ({ page }) => {
    const word = newWord();
    const scientist = await Person.scientist();
    const platform = await platformAt(scientist.place);
    const study = await Study.begin(scientist);
    const name = `Nora${newLetters(5)}`;
    const nora = await makePerson(platform, scientist.place, AGENTS_ROLE, ROLE.Admin, name);
    const mine = await Person.at('scientist', { ...HOME, project: study.name });
    const hers = await Person.at(nora.who, { ...HOME, project: study.name });
    try {
      const datasetId = await study.addData(armRows(), 'Arms');
      const { evidence } = await addEvidence(mine, { projectId: study.id, datasetId }, 'Score by arm');
      await decideOn(mine, study.id, evidence, `The higher dose is dropped ${word}`);
      await hers.addNote(`The higher dose made people tired ${word}`);
      const paper = await addPaper(mine, textFile(`${word}.txt`, `The higher dose was tolerated elsewhere, code ${word}.`));
      expect((await indexed(mine, paper)).status).toBe('indexed');

      await openMemory(page, worldOf(mine, study), 'scientist');
      await searchOnPage(page, word);
      const results = page.getByTestId('memory-search-results');
      const hits = page.getByTestId('memory-hit').filter({ hasText: word });
      const said = { note: 'made people tired', paper: 'was tolerated elsewhere', decision: 'The higher dose is dropped' };
      for (const text of Object.values(said)) await expect(hits.filter({ hasText: text })).not.toHaveCount(0);

      await results.getByLabel('Person').selectOption({ label: `${name} Drawer` });
      await expect(hits.filter({ hasText: said.paper })).toHaveCount(0);
      await expect(hits.filter({ hasText: said.decision })).toHaveCount(0);
      await expect(hits).toHaveText([new RegExp(said.note)]);
      await results.getByRole('button', { name: 'Clear filters' }).click();
      await results.getByLabel('Type').selectOption({ label: 'Papers' });
      await expect(hits).toHaveText([new RegExp(said.paper)]);
    } finally {
      await study.remove();
      await platform.delete(`${API}/users/${nora.id}`);
      for (const api of [scientist.api, mine.api, hers.api, platform]) await api.dispose();
    }
  });

  test('AXI-3106 AXI-3115: a later decision about the subject of a note comes before the note, which is marked for review', async ({ page }) => {
    const word = newWord();
    const scientist = await Person.scientist();
    const study = await Study.begin(scientist);
    const mine = await Person.at('scientist', { ...HOME, project: study.name });
    try {
      const datasetId = await study.addData(armRows(), 'Arms');
      const { viewAnalysisId, evidence } = await addEvidence(mine, { projectId: study.id, datasetId }, 'Score by arm');
      const noteId = await mine.addNote(`Keep the outliers ${word}`, { kind: 'viewAnalysis', id: viewAnalysisId });
      await openMemory(page, worldOf(mine, study), 'scientist');
      await expect(noteWith(page, word)).toContainText('About an analysis');
      await expect(noteWith(page, word)).not.toContainText('To review');

      const decided = `Leave the outliers out ${word}`;
      const decisionId = await decideOn(mine, study.id, evidence, decided);
      const found = (await mine.hits(word)).filter(({ id }) => [noteId, decisionId].includes(id));
      expect(found.map(({ layer }) => layer)).toEqual(['decision', 'note']);
      expect(found[1]).toMatchObject({ laterDecision: { id: decisionId, title: decided } });

      await page.reload();
      await expect(noteWith(page, word)).toContainText('To review');
      await expect(noteWith(page, word)).toContainText(`Something was decided about this after the note was written: “${decided}”.`);
      await searchOnPage(page, word);
      const hits = page.getByTestId('memory-hit').filter({ hasText: word });
      await expect(hits).toHaveText([/Leave the outliers out/, /Keep the outliers[\s\S]*The decision counts, not the note\./]);
    } finally {
      await study.remove();
      for (const api of [scientist.api, mine.api]) await api.dispose();
    }
  });

  test('AXI-3106 AXI-3117: in a study of 500 papers, 95 of 100 searches answer within half a second', async () => {
    test.setTimeout(45 * 60_000);
    const scientist = await Person.scientist();
    const study = await Study.begin(scientist);
    const mine = await Person.at('scientist', { ...HOME, project: study.name });
    try {
      const names = Array.from({ length: 500 }, (_, index) => index);
      for (let from = 0; from < names.length; from += 10) {
        await Promise.all(names.slice(from, from + 10).map((index) => addPaper(mine, textFile(`paper-${index}.txt`, paperText(index)))));
      }
      await expect.poll(() => waiting(mine), { timeout: 40 * 60_000, intervals: [5_000] }).toBe(0);

      const times: number[] = [];
      for (let index = 0; index < 100; index += 1) {
        const from = performance.now();
        const answer = await mine.search(`${SUBJECTS[index % 10]} ${EFFECTS[Math.floor(index / 10)]} in arm ${index % 7}`);
        const body = (await answer.json()) as { hits: unknown[] };
        times.push(performance.now() - from);
        expect(body.hits.length).toBeGreaterThan(0);
      }
      const [median, p95] = [50, 95].map((rank) => Math.round(times.sort((a, b) => a - b)[rank - 1]));
      test.info().annotations.push({ type: 'search time', description: `median ${median} ms, 95th percentile ${p95} ms` });
      expect(p95, `95th percentile, median ${median} ms`).toBeLessThan(500);
    } finally {
      await study.remove();
      for (const api of [scientist.api, mine.api]) await api.dispose();
    }
  });
});

const SUBJECTS = ['Headache', 'Fatigue', 'Swelling', 'Appetite', 'Sleep', 'Fever', 'Cough', 'Weight', 'Pain', 'Balance'];
const EFFECTS = ['improved', 'worsened', 'returned', 'persisted', 'vanished', 'fluctuated', 'doubled', 'halved', 'stabilised', 'recurred'];

/** An invented paper: three paragraphs, no two papers with the same words. */
const paperText = (index: number) => Array.from({ length: 3 }, (_, part) => {
  const [subject, effect] = [SUBJECTS[(index + part) % 10], EFFECTS[Math.floor(index / 10 + part) % 10]];
  return `${subject} ${effect} in arm ${index % 7} after week ${index + part}. ${'The dose was kept and the next visit was planned as before. '.repeat(8)}`;
}).join('\n\n');

/** How many papers of the study are not searchable yet. */
async function waiting({ api, place }: Person): Promise<number> {
  const states: string[] = [];
  for (let page = 1; page <= 5; page += 1) {
    const answer = await api.get(`${API}/projects/${place.projectId}/memory/papers?page=${page}&limit=100`);
    const { data } = (await answer.json()) as { data: Array<{ status: string }> };
    states.push(...data.map(({ status }) => status));
  }
  expect(states).toHaveLength(500);
  expect(states.filter((status) => ['failed', 'refused', 'awaiting_review'].includes(status))).toEqual([]);
  return states.filter((status) => status !== 'indexed').length;
}
