import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { reaches, runState, send } from '../AXI-3010/harness/drawer';
import { playUntil, prefer, proposals, questionsOf } from './harness/play';
import { AtTheDrawer, agreeOnScreen } from './harness/drawer';
import { callsOf, OPERATOR, skillOf } from './harness/skills';
import { armRows, newLetters } from './harness/study';

/** AXI-3092 (epic AXI-3019). Scenarios and how to run them: `tests/AXI-3019/SCENARIOS.md`. */
const QUESTION = 'Does the score differ between the three arms?';
const card = (page: Page, name: string) => page.getByTestId(`assistant-${name}`);

test.describe('The operator in the drawer', { tag: ['@SI-089', '@SI-030'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 175_000 });
  let mine: AtTheDrawer;

  test.beforeAll(async () => {
    test.setTimeout(150_000);
    if (PASSWORD) mine = await AtTheDrawer.begin();
  });
  test.afterAll(() => mine?.end());

  test('AXI-3092: a decision is a closed list and a checkpoint a card to approve, and the run waits for each', async ({ page }) => {
    await mine.open(page);
    await send(page, { text: QUESTION, mode: 'do_it', skill: 'Match my question' });
    await expect(card(page, 'options')).toBeVisible({ timeout: 60_000 });
    const id = await mine.runId();
    const [asked] = await questionsOf(mine.person, id);
    const offered = asked.items[0].options.map(({ label }) => label.en);
    const list = card(page, 'options').getByRole('group').first();
    await expect(list.getByRole('radio')).toHaveCount(offered.length + Number(asked.items[0].noneAllowed));
    for (const label of offered) await expect(list.getByText(label, { exact: true })).toBeVisible();
    await expect(card(page, 'options').getByRole('textbox')).toHaveCount(0);
    await card(page, 'question-send').click();
    await expect(card(page, 'options')).toContainText('Choose one.');
    await expect(runState(page)).toHaveAttribute('data-state', 'awaiting_approval');
    expect((await questionsOf(mine.person, id))[0].answer, 'nothing was chosen for the person').toBeNull();
    expect(await agreeOnScreen(page)).toEqual(expect.arrayContaining(['options', 'checkpoint']));
    await reaches(page, 'completed');
    await expect(card(page, 'answer')).toBeVisible();
    const answers = (await questionsOf(mine.person, id)).map(({ kind, answer }) => [kind, answer!.outcome]);
    expect(answers).toEqual(expect.arrayContaining([['options', 'chosen'], ['checkpoint', 'approved']]));
  });

  test('AXI-3092: a checkpoint that is not approved in the drawer ends the request there', async ({ page }) => {
    await mine.open(page);
    await send(page, { text: 'Prepare the review', mode: 'do_it', skill: 'Prepare the review' });
    await expect(card(page, 'checkpoint')).toBeVisible({ timeout: 60_000 });
    await card(page, 'question-decline').click();
    await reaches(page, 'cancelled');
    await expect(card(page, 'run')).toContainText('did not approve the step');
    expect((await questionsOf(mine.person, await mine.runId())).at(-1)!.answer).toMatchObject({ outcome: 'declined' });
  });

  test('AXI-3092: when no analysis fits, the drawer says so, names the closest ones and who can still write one', async ({ page }) => {
    const subject = newLetters();
    const bare = await mine.study.addData([['subject_id', 'note'], ...['a', 'b', 'c'].map((note) => [`${subject}${note}`, note])], 'Remarks');
    const before = await mine.study.analyses();
    await mine.open(page);
    await send(page, { text: `${QUESTION} In the dataset Remarks.`, mode: 'do_it', skill: 'Match my question' });
    await expect(card(page, 'options')).toBeVisible({ timeout: 60_000 });
    const id = await mine.runId();
    await playUntil(mine.person, id, 'end', prefer('compare-groups', bare));
    await reaches(page, 'completed');
    await expect(card(page, 'no-match')).toContainText('no analysis was created');
    for (const said of ['No ready-made analysis fits this data', 'The closest ones', 'write one by hand in the analysis plan']) await expect(card(page, 'answer')).toContainText(said);
    expect(await mine.study.analyses()).toEqual(before);
  });

  test('AXI-3092: options that read the same show their identifiers, and the others do not', async ({ page }) => {
    const twins = [await mine.study.addData(armRows(), 'Twin'), await mine.study.addData(armRows(), 'Twin')];
    await mine.open(page);
    await send(page, { text: `${QUESTION} In the dataset Twin.`, mode: 'do_it', skill: 'Match my question' });
    await expect(card(page, 'options')).toBeVisible({ timeout: 60_000 });
    await expect(card(page, 'options').getByText('Identifier:'), 'the kinds of analysis read differently').toHaveCount(0);
    await card(page, 'options').getByRole('radio').first().check();
    await card(page, 'question-send').click();
    await expect(card(page, 'options')).toContainText('Which dataset do you mean?', { timeout: 60_000 });
    for (const id of twins) await expect(card(page, 'options').getByText(`Identifier: ${id}`)).toBeVisible();
    await page.getByTestId('assistant-run-cancel').click();
    await reaches(page, 'cancelled');
  });

  test('AXI-3092 AXI-3057: each of the six skills can be shown: the person does every step, and nothing is written or proposed', async ({ page }) => {
    await mine.open(page);
    for (const id of OPERATOR) {
      const skill = await skillOf(mine.person, id);
      await send(page, { text: `${QUESTION} (${id})`, mode: 'show_me', skill: skill.title.en });
      await expect(card(page, 'guide-step')).toHaveCount(skill.steps.length);
      for (const { title, showMe } of skill.steps) {
        const now = page.locator('[data-testid="assistant-guide-step"][data-standing="now"]');
        await expect(now).toContainText(title.en);
        await expect(card(page, 'guide-hint')).toHaveText(showMe!.hint.en);
        await card(page, 'guide-confirm').click();
      }
      await expect(card(page, 'guide-finished')).toBeVisible();
      const run = await mine.runId();
      await playUntil(mine.person, run);
      const tierOf = new Map(skill.tools.map((tool) => [tool.id, tool.tier]));
      for (const call of await callsOf(mine.person, run)) expect(tierOf.get(call) ?? 'read', `${id}: ${call}`).toBe('read');
      expect(await proposals(mine.person, run), id).toEqual([]);
      await expect(runState(page)).toHaveAttribute('data-state', /completed|cancelled/, { timeout: 60_000 });
    }
  });

  test('AXI-3092: the drawer highlights on the page the control that a shown step is about', async ({ page }) => {
    await mine.open(page);
    await send(page, { text: 'Set up my study', mode: 'show_me', skill: 'Set up a study' });
    await expect(card(page, 'guide-step').first()).toBeVisible();
    const { showMe } = (await skillOf(mine.person, 'set-up-study')).steps[0];
    const highlighted = page.locator('[data-assistant-spotlight]');
    await expect(highlighted).toBeVisible();
    await expect(highlighted).toHaveAttribute('data-tour', showMe!.target);
    await card(page, 'guide-end').click();
    await expect(highlighted).toHaveCount(0);
    await playUntil(mine.person, await mine.runId());
  });

  test('AXI-3092: the skills, their steps and the cards are in French for a person whose browser is', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'fr-FR' });
    const page = await context.newPage();
    await mine.open(page);
    const { title } = await skillOf(mine.person, 'prepare-review');
    await send(page, { text: 'Prépare la revue', mode: 'do_it', skill: title.fr });
    await expect(card(page, 'checkpoint')).toBeVisible({ timeout: 60_000 });
    await expect(card(page, 'checkpoint')).toContainText('Point de contrôle');
    await expect(card(page, 'question-approve')).toHaveText('Approuver et continuer');
    await card(page, 'question-decline').click();
    await reaches(page, 'cancelled');
    await send(page, { text: QUESTION, mode: 'do_it', skill: (await skillOf(mine.person, 'match-question')).title.fr });
    await expect(card(page, 'options')).toBeVisible({ timeout: 60_000 });
    const [{ items: [{ text, options }] }] = await questionsOf(mine.person, await mine.runId());
    await expect(card(page, 'options')).toContainText(text.fr);
    for (const { label } of options) await expect(card(page, 'options').getByText(label.fr, { exact: true })).toBeVisible();
    await page.getByTestId('assistant-run-cancel').click();
    await reaches(page, 'cancelled');
    await context.close();
  });
});
