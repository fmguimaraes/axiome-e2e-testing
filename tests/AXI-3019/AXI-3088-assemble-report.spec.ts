import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, read } from '../AXI-3006/harness/runs';
import { addResult } from './harness/people';
import { answerOf, playUntil, proposals } from './harness/play';
import { armRows, Study } from './harness/study';

/** AXI-3088 (epic AXI-3019). Scenarios and how to run them: `tests/AXI-3019/SCENARIOS.md`. */
const textOfPdf = (file: Buffer) => execFileSync('pdftotext', ['-', '-'], { input: file, encoding: 'utf8' });
interface Export { id: string; status: string }

test.describe('Assemble the report', { tag: ['@SI-085', '@SI-083'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 175_000 });
  let scientist: Person;
  let study: Study;
  let at: { projectId: string; datasetId: string };

  test.beforeEach(async () => {
    test.setTimeout(175_000);
    scientist = await Person.scientist();
    study = await Study.begin(scientist);
    at = { projectId: study.id, datasetId: await study.addData(armRows(), 'Arms') };
  });
  test.afterEach(async () => {
    await study?.remove();
    await scientist.api.dispose();
  });

  const reports = async () => (await read<{ packages: Export[] }>(scientist.api.get(`${API}/exports/packages?projectId=${study.id}&limit=50`))).packages;

  test('AXI-3088: of two signed results and one that is not, the two are written once approved, and the third is named as left out', async () => {
    const signed = [await addResult(scientist, at, 'First signed', true), await addResult(scientist, at, 'Second signed', true)];
    const open = await addResult(scientist, at, 'Not signed yet', false);
    const { id } = await study.ask('assemble-report', 'Assemble the report');
    const { question } = (await playUntil(scientist, id, 'checkpoint')).at(-1)!;
    expect(question!.summary).toMatch(/First signed[\s\S]*Second signed|Second signed[\s\S]*First signed/);
    expect((await playUntil(scientist, id, 'checkpoint')).length).toBe(1);
    expect(await reports(), 'nothing is written before an approval').toEqual([]);
    await read(scientist.api.post(`${API}/agent-runs/${id}/questions/${question!.id}/answer`, { data: { outcome: 'approved' } }));
    expect((await playUntil(scientist, id)).at(-1)!.run.state).toBe('completed');
    const made = await proposals(scientist, id);
    expect(made.map(({ toolId, status }) => [toolId, status])).toEqual(signed.map(() => ['reports.generate', 'applied']));
    const about = JSON.stringify(await Promise.all(made.map((each) => read(scientist.api.get(`${API}/workspaces/${scientist.place.workspaceId}/agent-proposals/${each.id}`)))));
    for (const analysis of signed) expect(about).toContain(analysis);
    expect(about).not.toContain(open);
    const { text } = await answerOf(scientist, id);
    expect(text).toMatch(/left out[\s\S]*Not signed yet/i);
    await expect.poll(async () => (await reports()).map(({ status }) => status), { timeout: 90_000 }).toEqual(['completed', 'completed']);
    const words = await Promise.all((await reports()).map(async ({ id: report }) => textOfPdf(await (await scientist.api.get(`${API}/exports/packages/${report}/download`)).body())));
    for (const name of ['First signed', 'Second signed']) expect(words.filter((each) => each.includes(name)), `one report of ${name}`).toHaveLength(1);
    for (const each of words) expect(each).not.toContain('Not signed yet');
  });

  test('AXI-3088: with no signed result nothing is proposed, and the ones that wait are named', async () => {
    await addResult(scientist, at, 'Not signed yet', false);
    const { id } = await study.ask('assemble-report', 'Assemble the report');
    await playUntil(scientist, id);
    expect(await proposals(scientist, id)).toEqual([]);
    expect(await reports()).toEqual([]);
    expect((await answerOf(scientist, id)).text).toContain('Not signed yet');
  });
});
