import { expect, test, type Page } from '@playwright/test';
import { inHome, NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { read } from '../AXI-3006/harness/runs';
import { addResult, approveMethod } from '../AXI-3019/harness/people';
import { agree, playUntil, prefer, proposals, type Stop } from '../AXI-3019/harness/play';
import { AGE, DOSE, METHODS, SCORE } from '../AXI-3019/harness/planned';
import { armRows, newLetters, Study, TWO_DICTIONARIES, type Row } from '../AXI-3019/harness/study';
import { mark, marksOfKind, saysItsOrigin, withMarksRead } from './harness/marks';
import { whoIs } from './harness/proposals';

/** AXI-3108 (FR9): the pages of what the skills make. The protocol and the study are in `AXI-3108-origin-mark`, a section draft in `AXI-3110-section-draft`. */
interface DraftPlan { sapId: string; revision: number; plan: { questions: Array<{ questionId: string; text: string }> } }

const with2Meanings = (): Row[] => armRows().map((row, at) => [...row, at === 0 ? 'biomarker' : 'IL6', at === 0 ? 'expression' : at % 9]);
const withPain = (column: string): Row[] => armRows().map((row, at) => [...row, at === 0 ? column : at % 10]);

test.describe('AXI-3008 the mark on the pages of what the skills make', { tag: ['@SI-035', '@SI-092', '@SI-085'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 175_000 });
  let scientist: Person;
  let approver: string;
  let study: Study;

  test.beforeAll(async () => {
    if (PASSWORD) await approveMethod(METHODS[0]);
    if (PASSWORD) await approveMethod(METHODS[1]);
  });
  test.beforeEach(async () => {
    scientist = await Person.scientist();
    approver = (await whoIs(scientist)).name;
  });
  test.afterEach(async () => {
    await study?.remove();
    await scientist.api.dispose();
  });

  /** The first proposal of this skill, which waits. */
  const proposed = async (message: string): Promise<{ runId: string; stop: Stop }> => {
    const { id: runId } = await study.ask('map-data', message);
    const stop = (await playUntil(scientist, runId, 'proposal', prefer('marker', 'expression_value'))).at(-1)!;
    expect(stop.at).toBe('proposal');
    return { runId, stop };
  };
  const goTo = (page: Page, path: string) => page.goto(inHome(`/projects/${study.id}/${path}`));

  test('AXI-3108: the page of a dataset carries the mark once the meanings of its columns were approved, and not before', async ({ page }) => {
    study = await Study.begin(scientist, TWO_DICTIONARIES);
    const dataset = await study.addData(with2Meanings(), 'Two meanings');
    const { runId, stop } = await proposed('Map the columns of my dataset');
    expect(stop.proposal!.toolId).toBe('projects.choose_column_meanings');
    await withMarksRead(page, 'dataset', () => openAs(page, 'scientist', `/projects/${study.id}/datasets/${dataset}`));
    await expect(page.getByRole('heading', { name: 'Two meanings' }).first()).toBeVisible();
    await expect(mark(page)).toHaveCount(0);
    await agree(scientist, stop);
    await withMarksRead(page, 'dataset', () => page.reload());
    await expect(mark(page)).toHaveCount(1);
    await saysItsOrigin(page, mark(page), { runId, approver });
  });

  test('AXI-3108: the page of a semantic profile names the run that changed it last, once that was approved', async ({ page }) => {
    const column = `pain_${newLetters()}`;
    study = await Study.begin(scientist);
    await study.useDictionary();
    await study.addData(withPain(column), 'Pain');
    const { profileId, fields } = await study.dictionary();
    const before = fields.find(({ field }) => field === 'pain_level')!.aliases;
    const { runId, stop } = await proposed('Map the columns of my dataset');
    expect(stop.proposal!.toolId).toBe('semantic_profiles.change_project_variables');
    const marked = async () => JSON.stringify(await marksOfKind(scientist, 'semantic_profile', [profileId], study.id));
    expect(await marked(), 'other runs may have marked this shared profile, this one has not yet').not.toContain(runId);
    try {
      await agree(scientist, stop);
      await expect.poll(marked).toContain(runId);
      // The page asks what the person may do in the workspace chosen in the menu.
      await page.addInitScript((id) => localStorage.setItem('axiome-active-workspace', id), scientist.place.workspaceId);
      await openAs(page, 'scientist', `/admin/semantic-profiles/${encodeURIComponent(profileId)}`);
      await expect(page.getByTestId('semantic-profile-detail')).toBeVisible();
      await saysItsOrigin(page, mark(page), { runId, approver });
    } finally {
      await study.setAliases('pain_level', before);
    }
  });

  test('AXI-3108: the plan and each question the assistant wrote carry the mark, on the page of the plan and of its version; a question of a person has none', async ({ page }) => {
    study = await Study.begin(scientist);
    await study.addData(armRows(), 'Arms');
    const { id: runId } = await study.ask('set-up-study', `Set up the study for "${SCORE.text}" and "${AGE.text}"`);
    expect((await playUntil(scientist, runId)).at(-1)!.run.state).toBe('completed');
    const draft = () => read<DraftPlan>(scientist.api.get(`${study.at}/sap-draft`));
    const { sapId, revision } = await draft();
    const byHand = { basedOnRevision: revision, question: { text: DOSE.text, role: 'exploratory' } };
    await read(scientist.api.post(`${study.at}/saps/${sapId}/draft/question-stubs`, { data: byHand }));
    const { questions } = (await draft()).plan;
    expect(questions.map(({ text }) => text)).toEqual([SCORE.text, AGE.text, DOSE.text]);

    await openAs(page, 'scientist', `/projects/${study.id}/sap`);
    const row = (at: number) => page.locator(`[data-question-id="${questions[at].questionId}"]`);
    for (const at of [0, 1]) await saysItsOrigin(page, mark(row(at)), { runId, approver });
    await expect(row(2)).toContainText(DOSE.text);
    await expect(mark(row(2))).toHaveCount(0);
    await expect(mark(page), 'two questions and the plan').toHaveCount(3);
    await saysItsOrigin(page, mark(page).first(), { runId, approver });

    const planned = [SCORE, AGE, DOSE].map((asked, at) => ({ asked, questionId: questions[at].questionId }));
    const { sapVersionId } = await study.finishPlan(sapId, planned);
    await goTo(page, `sap/versions/${sapVersionId}`);
    const line = (text: string) => page.getByTestId('sap-version-detail-spec-questions').getByRole('listitem').filter({ hasText: text });
    for (const { text } of [SCORE, AGE]) await saysItsOrigin(page, mark(line(text)), { runId, approver });
    await expect(line(DOSE.text)).toBeVisible();
    await expect(mark(line(DOSE.text))).toHaveCount(0);
  });

  test('AXI-3108: the page of an analysis that the assistant launched carries the mark, that of an analysis of a person does not', async ({ page }) => {
    study = await Study.begin(scientist);
    const datasetId = await study.addData(armRows(), 'Arms');
    const byHand = await addResult(scientist, { projectId: study.id, datasetId }, 'Of a person', false);
    const plan = await study.plan([SCORE]);
    const { id: runId } = await study.ask('run-planned-analyses', 'Run the planned analyses');
    expect((await playUntil(scientist, runId)).at(-1)!.run.state).toBe('completed');
    expect((await proposals(scientist, runId)).map(({ toolId, status }) => [toolId, status])).toEqual([['studies.launch_question', 'applied']]);
    const [{ viewAnalysisId }] = await study.links(plan);
    await withMarksRead(page, 'analysis', () => openAs(page, 'scientist', `/projects/${study.id}/view-analyses/${viewAnalysisId}`));
    await saysItsOrigin(page, mark(page), { runId, approver });
    await withMarksRead(page, 'analysis', () => goTo(page, `view-analyses/${byHand}`));
    await expect(page.getByText('Of a person').first()).toBeVisible();
    await expect(mark(page)).toHaveCount(0);
  });
});
