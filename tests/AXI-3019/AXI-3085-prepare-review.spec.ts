import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, read } from '../AXI-3006/harness/runs';
import { addResult, approveMethod } from './harness/people';
import { answerOf, playUntil, proposals } from './harness/play';
import { METHODS, SCORE } from './harness/planned';
import { callsOf, skillOf } from './harness/skills';
import { armRows, Study } from './harness/study';

/** AXI-3085 (epic AXI-3019). Scenarios and how to run them: `tests/AXI-3019/SCENARIOS.md`. */
test.describe('Prepare the review', { tag: ['@SI-085', '@SI-083'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 175_000 });
  let scientist: Person;
  let study: Study;

  test.beforeEach(async () => {
    test.setTimeout(175_000);
    scientist = await Person.scientist();
    study = await Study.begin(scientist);
  });
  test.afterEach(async () => {
    await study?.remove();
    await scientist.api.dispose();
  });

  const hashOf = async (path: string) => {
    const answer = await scientist.api.get(path);
    expect(answer.ok(), path).toBe(true);
    return createHash('sha256').update(await answer.text()).digest('hex');
  };

  test('AXI-3085: the package lists the results, the evidence and the open points of the study, and changes none of them', async () => {
    for (const method of METHODS) await approveMethod(method);
    const datasetId = await study.addData(armRows(), 'Arms');
    const plan = await study.plan([SCORE]);
    await playUntil(scientist, (await study.ask('run-planned-analyses', 'Run the planned analyses')).id);
    const [{ viewAnalysisId: planned }] = await study.links(plan);
    const at = { projectId: study.id, datasetId };
    const signed = await addResult(scientist, at, 'Signed one', true);
    const open = await addResult(scientist, at, 'Open one', false);
    const comment = { anchorType: 'view_analysis', anchorId: open, commentType: 'qc_concern', content: 'Is one subject missing?' };
    await read(scientist.api.post(`${API}/snapshot-comments`, { data: comment }));
    const sources = [`${study.at}/results/sign-off`, `${study.at}/review/open-items`, `${API}/view-analyses?projectId=${study.id}&limit=100`,
      ...[planned, signed, open].flatMap((id) => [`${study.at}/analyses/${id}/evidence`, `${study.at}/analyses/${id}/runs`, `${study.at}/review/decisions?analysisId=${id}`])];
    const hashes = () => Promise.all(sources.map(hashOf));
    const before = await hashes();
    const { id } = await study.ask('prepare-review', 'Prepare the review');
    expect((await playUntil(scientist, id)).at(-1)!.run.state).toBe('completed');
    const { text } = await answerOf(scientist, id);
    for (const analysis of [planned, signed, open]) expect(text).toContain(analysis);
    const listed = (analysis: string) => text.split('\n- ').find((part) => part.includes(`[analysis ${analysis}]`))!;
    expect(listed(planned)).toMatch(/not signed[\s\S]*\[result GR-[0-9a-f]+\][\s\S]*\[evidence /i);
    expect(listed(signed)).toMatch(/: signed[\s\S]*\[evidence [\s\S]*approved \[interpretation /);
    expect(listed(open)).toMatch(/not signed[\s\S]*not approved \[evidence /);
    expect(text).toMatch(new RegExp(`Still open:[\\s\\S]*a comment \\[view_analysis ${open}\\]`));
    expect(await hashes(), 'the sources, before and after').toEqual(before);
    expect(await proposals(scientist, id)).toEqual([]);
    const { tools } = await skillOf(scientist, 'prepare-review');
    expect(new Set(tools.map(({ tier }) => tier)), 'it can only read').toEqual(new Set(['read']));
    expect(await callsOf(scientist, id)).toEqual(expect.arrayContaining(['results.get', 'evidence.list_for_analysis', 'decisions.list', 'reviews.list_open_items']));
    await addResult(scientist, at, 'One more', false);
    expect(await hashes(), 'the comparison does see a change').not.toEqual(before);
  });
});
