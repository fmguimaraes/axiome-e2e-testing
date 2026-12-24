import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { audited, auditOfRun } from '../AXI-3006/harness/evidence';
import { API, listOf, read } from '../AXI-3006/harness/runs';
import { auditReport, hasReaders, NO_READERS, textOfPdf, unspaced } from '../AXI-3008/harness/exports';
import { marksOfKind } from '../AXI-3008/harness/marks';
import { whoIs } from '../AXI-3008/harness/proposals';
import { AtTheDrawer } from '../AXI-3019/harness/drawer';
import { approveMethod, interpret, type Evidence } from '../AXI-3019/harness/people';
import { AGE, METHODS, SCORE } from '../AXI-3019/harness/planned';
import { answerOf, proposals } from '../AXI-3019/harness/play';
import { answer, fileFrom, returnTo, workThrough } from './harness/work';

/** A journey: from an empty study to its report. What it touches and how to run it: `tests/AGENTS-JOURNEYS/SCENARIOS.md`. */
interface Plan { sapId: string; plan: { questions: Array<{ questionId: string; text: string }> } }
interface Export { id: string; status: string }

test.describe('Journey: from a question to a signed report', { tag: ['@SI-085', '@SI-083', '@SI-092'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!hasReaders(), NO_READERS);
  test.describe.configure({ timeout: 600_000 });
  let mine: AtTheDrawer;

  test.beforeEach(async () => {
    mine = await AtTheDrawer.begin();
    for (const method of METHODS) await approveMethod(method);
  });
  test.afterEach(() => mine?.end());

  const changesOf = async (runId: string) => (await proposals(mine.person, runId)).map(({ toolId, status }) => [toolId, status]);

  /** The platform writes evidence for a while after the figures are there: read until two readings agree. */
  const evidenceOf = async (analysisId: string): Promise<Evidence[]> => {
    type Listed = { id: string; currentVersionId: string };
    let found: Listed[] = [];
    await expect.poll(async () => {
      const before = found.length;
      found = listOf(await read<{ data: Listed[] }>(mine.person.api.get(`${API}/view-analyses/${analysisId}/evidences?limit=100`)));
      return found.length > 0 && found.length === before;
    }, { timeout: 90_000, intervals: [3000], message: `evidence of analysis ${analysisId}` }).toBe(true);
    return found.map(({ id, currentVersionId }) => ({ id, currentVersion: { id: currentVersionId } }));
  };

  test('AC4 (AXI-3019), AC1 AC4 (AXI-3008) — a person has her study set up, run and assembled by the assistant, signs one result, and only that one is in the report', async ({ page }) => {
    const { person, study } = mine;
    const me = await whoIs(person);
    const [toSign, other] = [SCORE, AGE];
    let setUp = '';
    let launch = '';
    let planned = { sapId: '', sapVersionId: '' };
    let questions: string[] = [];
    const analysis = { signed: '', open: '' };

    await test.step('She asks the assistant to set up the study, and approves the protocol, the plan and each question', async () => {
      await mine.open(page);
      await workThrough(page, { text: `Set up the study for "${toSign.text}" and "${other.text}"`, mode: 'do_it', skill: 'Set up a study' });
      setUp = await mine.runId();
      expect(await changesOf(setUp)).toEqual(['studies.save_protocol', 'studies.start_plan_draft', 'studies.add_question', 'studies.add_question'].map((tool) => [tool, 'applied']));
      const { record } = await read<{ record: { objective: string } }>(person.api.get(`${study.at}/study/protocol`));
      expect(record.objective).toBe(toSign.text);
      const { sapId, plan } = await read<Plan>(person.api.get(`${study.at}/sap-draft`));
      expect(plan.questions.map(({ text }) => text)).toEqual([toSign.text, other.text]);
      questions = plan.questions.map(({ questionId }) => questionId);
      const marks = await marksOfKind(person, 'study_question', questions, study.id);
      expect(marks.map(({ id }) => id).sort()).toEqual([...questions].sort());
      for (const { origins } of marks) expect(origins).toEqual([expect.objectContaining({ runId: setUp, approvedBy: me.id })]);
      // The assistant leaves the method and the variables of each question to a person. This is preparation: by the API.
      planned = await study.finishPlan(sapId, [toSign, other].map((asked, at) => ({ questionId: questions[at], asked })));
    });

    await test.step('She has the planned analyses run, and approves each one', async () => {
      await returnTo(page, study);
      await workThrough(page, { text: 'Run the planned analyses', mode: 'do_it', skill: 'Run the planned analyses' });
      launch = await mine.runId();
      expect(await changesOf(launch)).toEqual([1, 2].map(() => ['studies.launch_question', 'applied']));
      const links = await study.links(planned);
      [analysis.signed, analysis.open] = questions.map((id) => links.find(({ questionId }) => questionId === id)!.viewAnalysisId);
      for (const id of Object.values(analysis)) {
        const last = async () => (await study.runsOf(id)).at(-1) as { status: string; finished: boolean; waitingForPerson?: boolean } | undefined;
        await expect.poll(async () => { const run = await last(); return Boolean(run?.finished || run?.waitingForPerson); }, { timeout: 120_000, message: `analysis ${id} is computed` }).toBe(true);
        expect((await last())!.status).not.toBe('failed');
      }
    });

    const evidence = await evidenceOf(analysis.signed);
    // Written by her and approved by a colleague: the work of two people, not of the assistant. By the API.
    for (const each of evidence) await interpret(person, study.id, each);

    await test.step('She has the review prepared, and opens the result from the drawer', async () => {
      await workThrough(page, { text: 'Prepare the review', mode: 'do_it', skill: 'Prepare the review' });
      const { text } = await answerOf(person, await mine.runId());
      const about = text.split('\n- ').find((part) => part.includes(`[analysis ${analysis.signed}]`)) ?? '';
      const result = /\[result (GR-[0-9a-f]+)\]/.exec(about)?.[1];
      expect(result, text).toBeTruthy();
      await page.getByTestId('assistant-sources').getByRole('link').and(page.locator(`[href*="${result}"]`)).click();
      await expect(page).toHaveURL(new RegExp(`/runs/${result}`));
      await expect(page.locator('[data-testid="rp-header"][data-assistant-spotlight]'), 'the drawer points at the result').toBeVisible({ timeout: 20_000 });
    });

    await test.step('She signs the result on its page', async () => {
      const signed = async () => listOf(await read<{ data: Array<{ publishedBy: string }> }>(person.api.get(`${API}/view-analyses/${analysis.signed}/published-versions`)));
      expect(await signed(), 'the assistant signed nothing').toEqual([]);
      await page.getByTestId('rp-sign-button').click();
      await expect(page.getByTestId('rp-signed-note')).toContainText(`Published by ${me.name}`, { timeout: 30_000 });
      expect((await signed()).map(({ publishedBy }) => publishedBy)).toEqual([me.id]);
    });

    await test.step('She has the report assembled, and approves it', async () => {
      await returnTo(page, study);
      await workThrough(page, { text: 'Assemble the report', mode: 'do_it', skill: 'Assemble the report' });
      const run = await mine.runId();
      expect(await changesOf(run), 'one report, of the one signed result').toEqual([['reports.generate', 'applied']]);
      const { text } = await answerOf(person, run);
      expect(text).toMatch(new RegExp(`Left out[\\s\\S]*\\[analysis ${analysis.open}\\]`));
      expect(text.slice(text.indexOf('Left out')), 'the signed one is not among those left out').not.toContain(analysis.signed);
      await expect(answer(page)).toContainText('Left out');
    });

    await test.step('She opens the reports from the drawer and downloads hers: the signed result, who approved what, and the runs of the assistant', async () => {
      const reports = async () => (await read<{ packages: Export[] }>(person.api.get(`${API}/exports/packages?projectId=${study.id}&limit=50`))).packages;
      await expect.poll(async () => (await reports()).map(({ status }) => status), { timeout: 120_000 }).toEqual(['completed']);
      await page.getByTestId('proposal-place').click();
      await expect(page).toHaveURL(/\/sponsor-review\/exports/);
      const words = textOfPdf(await fileFrom(page, page.getByRole('button', { name: 'Download', exact: true })));
      expect(words).toContain(analysis.signed);
      expect(words).not.toContain(analysis.open);
      for (const run of [setUp, launch]) expect(words, 'the runs whose changes the report rests on').toContain(run);
      expect(words).toContain(unspaced(`approved by ${me.name}`));
      expect(words).toContain('assistant-originated');
    });

    await test.step('The audit report of the evidence says the same, and the trail holds the run', async () => {
      const parts = await auditReport(person, evidence[0].id);
      for (const [name, text] of Object.entries(parts)) {
        expect(text, name).toContain(launch);
        expect(unspaced(text), name).toContain(unspaced(me.name));
      }
      const ended = await audited(() => auditOfRun(person, launch), ({ action }) => action === 'agent_run.completed');
      expect(ended).toMatchObject({ resourceId: launch, workspaceId: person.place.workspaceId });
    });
  });
});
