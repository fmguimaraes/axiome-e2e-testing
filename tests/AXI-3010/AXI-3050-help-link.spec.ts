import { expect, test } from '@playwright/test';
import { inWorkspace, NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { MAY_STOP, startAgents } from '../AXI-3006/harness/runs';
import { withStandIn } from '../AXI-3006/harness/stand-in';
import { SkillFolder } from '../AXI-3011/harness/own-service';
import { openDrawer, Writer } from '../AXI-3011/harness/writer';
import { chip, reaches, send } from './harness/drawer';
import { guideStep, highlighted, note } from './harness/guide';

const SKILL = 'e2e-read-the-rules';
const TITLE = 'Read the rules';
const [WITH_ARTICLE, WITHOUT] = ['Look at the rules', 'Go back to the study'];
const NO_STAND_IN = 'puts its own agent service in the place of that of the stack: set AGENTS_LOCAL_DOCKER=1';

/** Two steps: the one control that has a help article, then one that has none. */
const step = (id: string, title: string, target: string) => ({
  id, title: { en: title, fr: title }, instruction: 'The user does this step alone, on the page.', requires_confirmation: false,
  show_me: { target, hint: { en: `${title}.`, fr: `${title}.` } },
});
const STEPS = [step('rules', WITH_ARTICLE, 'rules.catalog-table'), step('study', WITHOUT, 'project-nav.study-link')];

/**
 * AXI-3050 (epic AXI-3010, FR20). No skill in use points to the control that has an article, so an agent service of our
 * own, with one more skill, takes the place of that of the stack while the test runs.
 */
test.describe('Assistant drawer: the help of a step', { tag: ['@SI-089', '@SI-030'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.skip(!MAY_STOP, NO_STAND_IN);
  test.describe.configure({ timeout: 400_000 });

  test('AXI-3050 AXI-3043: the step of a control with a help article links to it, and leaves its control on a page that declares nothing', async ({ page, context }) => {
    const files = new SkillFolder();
    // The articles are for who may read the help, which the people of the stack may not.
    const reader = await Writer.join(['help:view']);
    try {
      const manifest = { ...files.manifest('ask-about-this-project', '1.2.0'), id: SKILL, version: '1.0.0', title: { en: TITLE, fr: TITLE }, steps: STEPS, evaluation_set: `skill-${SKILL}` };
      files.write(`system/${SKILL}/1.0.0.json`, manifest);
      expect(files.command('publish', SKILL, '1.0.0', '--not-evaluated')).toMatchObject({ ok: true });
      await withStandIn('agents', { mounts: files.mounts }, async () => {
        await startIsSeen(reader);
        await openDrawer(page, reader, inWorkspace('/rules'));
        await send(page, { text: 'Where are the rules?', mode: 'show_me', skill: TITLE });
        await expect(guideStep(page, WITH_ARTICLE)).toHaveAttribute('data-standing', 'now');
        await expect(highlighted(page)).toHaveAttribute('data-tour', 'rules.catalog-table');

        const link = guideStep(page, WITH_ARTICLE).getByRole('link', { name: 'Help for this step' });
        await expect(link).toHaveAttribute('href', '/help/analysis/rule-statuses');
        const opened = context.waitForEvent('page');
        await link.click();
        const article = await opened;
        await expect(article).toHaveURL(/\/help\/analysis\/rule-statuses$/);
        await expect(article.getByRole('heading', { name: /^Rule statuses/ }).first()).toBeVisible();
        await article.close();

        await page.getByTestId('assistant-inbox').click();
        await expect(page.getByTestId('assistant-proposals-page')).toBeVisible();
        await expect(chip(page, 'page')).toBeVisible();
        await expect(note(page)).toHaveText('You will find it here: the list of rules, on the rules page.');
        await expect(highlighted(page)).toHaveCount(0);

        await page.getByTestId('assistant-guide-confirm').click();
        await expect(guideStep(page, WITHOUT)).toHaveAttribute('data-standing', 'now');
        await expect(page.getByTestId('assistant-guide').getByRole('link', { name: 'Help for this step' }), 'a control without an article has no link').toHaveCount(0);
        await reaches(page, 'completed');
      }).finally(() => startAgents(reader.person));
    } finally {
      await reader.leave();
      files.remove();
    }
  });
});

/** The gateway has found the service that took the place of the other. */
const startIsSeen = (reader: Writer) =>
  expect.poll(async () => (await reader.skillIds().catch((): string[] => [])).includes(SKILL), { timeout: 90_000 }).toBe(true);
