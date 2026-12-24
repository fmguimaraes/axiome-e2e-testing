import { expect, test, type Page } from '@playwright/test';
import { newWord, NO_STACK, openAs, PASSWORD } from '../AXI-3009/harness/agents-local';
import { reach } from '../AXI-3006/harness/runs';
import { NO_EVENTS, serveWithEvents, trackedOn, WITH_EVENTS } from '../AXI-3019/harness/drawer';
import { givePack, openDrawer, skillOf, takePack, withoutTool, Writer } from './harness/writer';

/** AXI-3034 (epic AXI-3011). Scenarios and how to run them: `tests/AXI-3011/SCENARIOS.md`. */
const GENERAL = 'ask-about-this-project';

const choices = (page: Page) => page.getByTestId('assistant-skill-choice');
const choiceOf = (page: Page, title: string) => choices(page).filter({ has: page.getByText(title, { exact: true }) });

/** The furthest right that anything of the application reaches, fixed or not. */
const reachOfApplication = (page: Page) => page.evaluate(() => {
  const parts = Array.from(document.querySelectorAll('header, nav, main, body *')).filter((element) => {
    const { width, height } = element.getBoundingClientRect();
    return !element.closest('[data-testid="assistant-drawer"]') && width > 0 && height > 0 && (element.matches('header, nav, main') || getComputedStyle(element).position === 'fixed');
  });
  return Math.max(...parts.map((element) => Math.round(element.getBoundingClientRect().right)));
});

test.describe('Skill picker and skill page', { tag: ['@SI-085', '@SI-089'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 90_000 });
  let writer: Writer;

  test.beforeAll(async () => {
    if (PASSWORD) writer = await Writer.join();
  });
  test.beforeEach(() => writer.endRuns());
  test.afterAll(() => writer?.leave());

  test('AXI-3034: the picker lists the skills of the person, each with what it does and needs, and nothing of a pack her role does not have', async ({ page }) => {
    await openDrawer(page, writer);
    await page.getByTestId('assistant-skill').click();
    const titles = async () => {
      const skills = await writer.skills();
      await expect(choices(page)).toHaveCount(skills.length + 1);
      await expect(choices(page).first()).toHaveText('No skill');
      for (const { title, description, inputs, evaluated } of skills) {
        const row = choiceOf(page, title.en);
        await expect(row).toContainText(description.en);
        for (const input of inputs.filter(({ required }) => required)) await expect(row).toContainText(input.title.en);
        await expect(row.getByText('Not evaluated yet. Only a test system offers it.')).toHaveCount(evaluated ? 0 : 1);
      }
      return skills.map(({ title }) => title.en);
    };
    expect(await titles()).not.toContain('Verify a report');
    await givePack(writer.roleId);
    try {
      await page.reload();
      await page.getByTestId('assistant-skill').click();
      expect(await titles()).toContain('Verify a report');
    } finally {
      await takePack(writer.roleId);
    }
  });

  test('AXI-3034: a skill whose tool was taken from her role says so and cannot be chosen, and can again when it is given back', async ({ page }) => {
    const { title } = await skillOf(writer.person, GENERAL);
    await withoutTool('studies.list', writer.roleId, async () => {
      await openDrawer(page, writer);
      await page.getByTestId('assistant-skill').click();
      const row = choiceOf(page, title.en);
      await expect(row).toHaveAttribute('aria-disabled', 'true');
      await expect(row).toContainText('You cannot use it: an administrator has taken tools it needs away from your role');
      await row.click({ force: true });
      await expect(page.getByTestId('assistant-skill')).toHaveText('No skill');
    });
    await page.reload();
    await page.getByTestId('assistant-skill').click();
    await expect(choiceOf(page, title.en)).not.toHaveAttribute('aria-disabled');
    await choiceOf(page, title.en).click();
    await expect(page.getByTestId('assistant-skill')).toHaveText(title.en);
  });

  test('AXI-3034 AXI-3033: the chosen skill runs, the drawer says which version it used, and leads to its page', async ({ page }) => {
    const skill = await skillOf(writer.person, 'update-this-project'); // not the one a request without a skill gets
    await openDrawer(page, writer);
    await page.getByTestId('assistant-skill').click();
    await choiceOf(page, skill.title.en).click();
    await page.getByTestId('assistant-message').fill('Which datasets does this project hold?');
    await page.getByTestId('assistant-send').click();
    await expect(page.getByTestId('assistant-run-state')).toHaveAttribute('data-state', 'completed', { timeout: 60_000 });
    await expect(page.getByTestId('assistant-answer')).not.toBeEmpty();
    const used = page.getByTestId('assistant-run-skill');
    await expect(used).toHaveText(`Skill used: Update this project ${skill.version}`);
    await used.click();
    await expect(page.getByTestId('assistant-skill-page').getByRole('heading', { level: 1 })).toHaveText(skill.title.en);
  });

  test('AXI-3034 AXI-3033: opening the picker, choosing, running and reading a skill are counted once each, without a word of the request', async ({ page }) => {
    test.skip(!WITH_EVENTS, NO_EVENTS);
    await serveWithEvents(page);
    const tracked = trackedOn(page, 'skill_');
    const skill = await skillOf(writer.person, 'update-this-project');
    const count = (await writer.skills()).length;
    const word = newWord();
    await openDrawer(page, writer);
    await page.getByTestId('assistant-skill').click();
    await choiceOf(page, skill.title.en).click();
    await page.getByTestId('assistant-message').fill(`What is ${word}?`);
    await page.getByTestId('assistant-send').click();
    await expect(page.getByTestId('assistant-run-state')).toHaveAttribute('data-state', 'completed', { timeout: 60_000 });
    await page.getByTestId('assistant-run-skill').click();
    await expect(page.getByTestId('assistant-skill-page').getByRole('heading', { level: 1 })).toHaveText(skill.title.en);
    await expect.poll(() => tracked.map(({ event }) => event), { timeout: 30_000 }).toContain('skill_detail_opened');

    const facts = { skill_id: skill.id, skill_version: skill.version, scope: 'system' };
    expect(tracked.map(({ event, actor_role: role, props }) => ({ event, role, props }))).toEqual([
      { event: 'skill_picker_opened', role: 'analyst', props: { skill_count: count } },
      { event: 'skill_selected', role: 'analyst', props: facts },
      { event: 'skill_run_started', role: 'analyst', props: { ...facts, mode: 'ask', input_count: skill.inputs.length } },
      { event: 'skill_detail_opened', role: 'analyst', props: facts },
    ]);
    const sent = JSON.stringify(tracked);
    for (const secret of [word, writer.who, skill.title.en, skill.description.en]) expect(sent).not.toContain(secret);
  });

  test('AXI-3034: the page of a skill gives its inputs, steps, tools, evaluation and versions, and opens an older version', async ({ page }) => {
    const admin = await skillOf(writer.person, GENERAL);
    await openAs(page, 'admin', `/assistant/skills/${GENERAL}`);
    const part = (name: string) => page.getByTestId(`skill-${name}`);
    await expect(part('detail')).toContainText(admin.description.en);
    for (const { title } of admin.inputs) await expect(part('inputs')).toContainText(title.en);
    await expect(part('steps').getByRole('listitem')).toHaveCount(admin.steps.length);
    for (const { title } of admin.steps) await expect(part('steps')).toContainText(title.en);
    await expect(part('tools').getByRole('listitem')).toHaveCount(admin.tools.length);
    await expect(part('scorecard')).toContainText(/No version has been evaluated yet\.|passed its evaluation/);
    await expect(part('version')).toHaveCount(3);
    await part('version').getByRole('link', { name: '1.0.0', exact: true }).click();
    await expect(page.getByTestId('assistant-skill-page')).toContainText('version 1.0.0');
    await expect(part('version').locator('[aria-current="true"]')).toHaveText('1.0.0');
  });

  test('AXI-3034: a past run stays readable, with its skill, when that skill is no longer offered', async ({ page }) => {
    await givePack(writer.roleId);
    const { id } = await writer.start('explain-finding', 'Explain the first finding').finally(() => takePack(writer.roleId));
    expect((await reach(writer.person, id)).state).toBe('completed');
    await openDrawer(page, writer);
    await page.getByTestId('assistant-skill').click();
    await expect(choiceOf(page, (await skillOf(writer.person, GENERAL)).title.en)).toBeVisible();
    await expect(choiceOf(page, 'Explain a finding')).toHaveCount(0);
    await page.getByTestId('assistant-skill').click();
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-history-run').filter({ hasText: 'Explain the first finding' }).first().click();
    await expect(page.getByTestId('assistant-answer')).not.toBeEmpty();
    await page.getByTestId('assistant-run-skill').click();
    await expect(page.getByTestId('assistant-skill-page').getByRole('heading', { level: 1 })).toHaveText('Explain a finding');
  });

  for (const width of [1440, 1024]) {
    test(`AXI-3034: the drawer with its picker open pushes the application left and covers none of it, ${width} pixels wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const drawer = await openDrawer(page, writer);
      await page.getByTestId('assistant-skill').click();
      await expect(page.getByTestId('assistant-skills')).toBeVisible();
      const { x, width: wide } = (await drawer.boundingBox())!;
      expect(Math.round(x + wide)).toBe(width);
      expect(await reachOfApplication(page)).toBe(Math.round(x));
      const inside = (await page.getByTestId('assistant-skills').boundingBox())!;
      expect(inside.x).toBeGreaterThanOrEqual(x);
      await page.getByTestId('assistant-close').click();
      await expect(drawer).toBeHidden();
      expect(await reachOfApplication(page)).toBe(width);
    });
  }
});
