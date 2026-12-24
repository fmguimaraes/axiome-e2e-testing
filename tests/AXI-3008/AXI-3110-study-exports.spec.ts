import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { API, read } from '../AXI-3006/harness/runs';
import { addResult, approveMethod } from '../AXI-3019/harness/people';
import { playUntil, proposals } from '../AXI-3019/harness/play';
import { METHODS, SCORE } from '../AXI-3019/harness/planned';
import { armRows, Study } from '../AXI-3019/harness/study';
import { hasReaders, NO_READERS, packageOf, previewOf, sponsorPdf, textOfPdf, unspaced, versionOf, viewExport } from './harness/exports';
import { administrator, approve, change, proposeText, reject, whoIs } from './harness/proposals';

interface SavedView { id: string; latestSnapshotId: string }

const ORIGINATED = 'assistant-originated';
/** A fault older than AXI-3110: the figure and its provenance are left out of the JSON of every view. See SCENARIOS.md. */
const EMPTY_VIEW = '{"provenance":{},"spec":{}}'.length - 1;
const EDITED = 'assistant-originated, human-edited';

function saveView(person: Person, projectId: string, datasetVersionId: string): Promise<SavedView> {
  const bindings = { y: { column_id: 'col_score' }, group: { column_id: 'col_arm' } };
  const spec = { datasetVersionId, templateId: 'boxplot_v1', templateVersion: '1.0.0', bindings, params: {} };
  return read<SavedView>(person.api.post(`${API}/saved-views`, { data: { name: 'Score by arm', projectId, spec } }));
}

test.describe('AXI-3008 the mark in every export of a study', { tag: ['@SI-018', '@SI-092'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!hasReaders(), NO_READERS);
  test.describe.configure({ timeout: 290_000 });
  let scientist: Person;
  let admin: Person;
  let study: Study;
  let datasetId: string;

  test.beforeEach(async () => {
    [scientist, admin] = [await Person.scientist(), await administrator()];
    study = await Study.begin(scientist);
    datasetId = await study.addData(armRows(), 'Arms');
  });
  test.afterEach(async () => {
    await study?.remove();
    await Promise.all([scientist, admin].map(({ api }) => api.dispose()));
  });

  test('AXI-3110: the export of a view, the package and the publication name the run and the approver, and say when a person edited since', async () => {
    const { name: approver } = await whoIs(admin);
    const versionId = await versionOf(scientist, await addResult(scientist, { projectId: study.id, datasetId }, 'Signed', true));
    const view = await saveView(scientist, study.id, datasetId);
    const outputs = async (): Promise<Array<[string, string]>> => {
      const { manifest, pdf } = await packageOf(scientist, view.latestSnapshotId);
      return Object.entries({
        'view as JSON': await viewExport(scientist, view.latestSnapshotId, false),
        'view as PDF': await viewExport(scientist, view.latestSnapshotId, true),
        'manifest of the package': manifest,
        'report of the package': pdf,
        'publication preview': await previewOf(scientist, versionId, 'publication'),
        'publication PDF': await sponsorPdf(scientist, versionId, 'publication'),
      }).map(([name, text]) => [name, unspaced(text)]);
    };
    try {
      const { run, proposal } = await proposeText(scientist, study.id, 'Written for the exports.');
      for (const [name, text] of await outputs()) {
        expect(text.length, name).toBeGreaterThan(name === 'view as JSON' ? EMPTY_VIEW : 100);
        expect(text, `${name}, before the approval`).not.toContain(run.id);
        expect(text, `${name}, before the approval`).not.toContain(ORIGINATED);
      }
      expect((await approve(admin, proposal.id)).ok()).toBe(true);
      for (const [name, text] of await outputs()) {
        for (const said of [run.id, approver, ORIGINATED]) expect.soft(text, `${name}, approved`).toContain(unspaced(said));
        expect.soft(text, `${name}, approved`).not.toContain(unspaced(EDITED));
      }
      await change(scientist, study.id, { description: 'And then by a person.' });
      for (const [name, text] of await outputs()) {
        for (const said of [run.id, approver, EDITED]) expect.soft(text, `${name}, edited since`).toContain(unspaced(said));
      }
    } finally {
      await scientist.api.delete(`${API}/saved-views/${view.id}`);
    }
  });

  test('AXI-3110: the client report of a run names the run of the assistant that changed the study, and who approved it', async () => {
    for (const method of METHODS) await approveMethod(method);
    const { name: approver } = await whoIs(admin);
    const made = await proposeText(scientist, study.id, 'Written for the client report.');
    expect((await approve(admin, made.proposal.id)).ok()).toBe(true);
    const declined = await proposeText(scientist, study.id, 'Never written.');
    expect((await reject(admin, declined.proposal.id, 'Not this one.')).ok()).toBe(true);
    const plan = await study.plan([SCORE]);
    const { id: runId } = await study.ask('run-planned-analyses', 'Run the planned analyses');
    expect((await playUntil(scientist, runId)).at(-1)!.run.state).toBe('completed');
    expect((await proposals(scientist, runId)).map(({ status }) => status)).toEqual(['applied']);
    const [{ viewAnalysisId }] = await study.links(plan);
    const latest = async () =>
      (await read<{ runs: Array<{ status: string; finished: boolean; waitingForPerson: boolean; reportRunId: string | null }> }>(scientist.api.get(`${study.at}/analyses/${viewAnalysisId}/runs`))).runs.at(-1);
    // The figures are computed; the run then waits for a person to write its interpretation.
    const standsStill = async () => { const run = await latest(); return run?.finished || run?.waitingForPerson; };
    await expect.poll(standsStill, { timeout: 90_000 }).toBe(true);
    const { reportRunId } = (await latest())!;
    expect(reportRunId, JSON.stringify(await latest())).toBeTruthy();
    const report = async (format: string) => {
      const answer = await scientist.api.get(`${API}/projects/${study.id}/rule-runs/${reportRunId}/client-report?format=${format}`);
      expect(answer.status(), format).toBe(200);
      return answer.body();
    };
    // Markdown escapes some signs of a name or an identifier with a backslash.
    const texts = { md: unspaced((await report('md')).toString('utf8').replaceAll('\\', '')), pdf: textOfPdf(await report('pdf')) };
    for (const [format, text] of Object.entries(texts)) {
      expect(text, format).toContain(unspaced(`(${study.id}): ${ORIGINATED}; run ${made.run.id}, approved by ${approver} on`));
      expect(text, `${format}: what was rejected left no mark`).not.toContain(declined.run.id);
      expect(text, format).not.toContain(unspaced('No text in this report is AI-written'));
    }
  });
});
