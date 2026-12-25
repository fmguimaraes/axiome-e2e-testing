import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { ReportSpace } from '../AXI-3013/harness/reports';
import { REPORT, TABLES } from '../AXI-3223/harness/planted';
import { givePack, openDrawer, skillOf, takePack, Writer, WRITER_SKILLS } from './harness/writer';

/** AXI-3037 (epic AXI-3011). Scenarios and how to run them: `tests/AXI-3011/SCENARIOS.md`. */
interface Check { id: string; status: string; completedAt: string | null; counts: Record<string, number> }

const choose = async (page: Page, title: string) => {
  await page.getByTestId('assistant-skill').click();
  await page.getByTestId('assistant-skill-choice').filter({ has: page.getByText(title, { exact: true }) }).click();
  await expect(page.getByTestId('assistant-skill')).toHaveText(title);
};

const ask = async (page: Page, message: string) => {
  await page.getByTestId('assistant-message').fill(message);
  await page.getByTestId('assistant-send').click();
};

/** The skills take the newest checked report of the project, and other tests leave many: here it is one with known errors. */
async function newestCheckedReport(): Promise<ReportSpace> {
  const space = await ReportSpace.open(await Person.scientist(), 'For the medical writer');
  await space.verify((await space.addReport(REPORT)).id, (await space.addTables(TABLES)).id);
  return space;
}

const stateOf = (page: Page) => page.getByTestId('assistant-run-state');

test.describe('The skills of a medical writer', { tag: ['@SI-085', '@SI-089'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 120_000 });
  let writer: Writer;
  let space: ReportSpace;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    if (!PASSWORD) return;
    space = await newestCheckedReport();
    writer = await Writer.join();
    await givePack(writer.roleId);
  });
  test.beforeEach(() => writer.endRuns());
  test.afterAll(async () => {
    if (!writer) return;
    await takePack(writer.roleId);
    await writer.leave();
    await space.person.api.dispose();
  });

  const verification = async (): Promise<Check> => {
    const [check] = await space.as(writer.person).get<Check[]>('/verification-runs');
    return check;
  };

  const saysTheFindings = async (page: Page) => {
    const { id, counts } = await verification();
    const answer = page.getByTestId('assistant-answer');
    await expect(answer).toContainText(`${counts.mismatch} wrong numbers`);
    await expect(answer).toContainText(`${counts.unmatched} without a source`);
    return { id, answer };
  };

  test('AXI-3037: “Verify a report” asks before it uses a verification, and then gives the counts of that verification', async ({ page }) => {
    await openDrawer(page, writer);
    await choose(page, 'Verify a report');
    await ask(page, 'Verify the report of this project');
    await expect(stateOf(page)).toHaveAttribute('data-state', 'awaiting_approval', { timeout: 60_000 });
    await expect(page.getByTestId('assistant-answer')).toHaveCount(0);
    await page.getByTestId('assistant-question-approve').click();
    await expect(stateOf(page)).toHaveAttribute('data-state', 'completed', { timeout: 60_000 });
    await saysTheFindings(page);
    await expect(page.getByTestId('assistant-sources')).toBeVisible();
  });

  test('AXI-3037: “Explain a finding” answers from the verification, and changes nothing in it', async ({ page }) => {
    const before = await verification();
    await openDrawer(page, writer);
    await choose(page, 'Explain a finding');
    await ask(page, 'Explain why the first number was flagged');
    await expect(stateOf(page)).toHaveAttribute('data-state', 'completed', { timeout: 60_000 });
    await saysTheFindings(page);
    expect(await verification()).toEqual(before);
  });

  test('AXI-3037: “Prepare the QC report” asks before it uses a verification, and then gives its findings', async ({ page }) => {
    await openDrawer(page, writer);
    await choose(page, 'Prepare the QC report');
    await ask(page, 'Prepare the quality control of the report');
    await expect(stateOf(page)).toHaveAttribute('data-state', 'awaiting_approval', { timeout: 60_000 });
    await page.getByTestId('assistant-question-approve').click();
    await expect(stateOf(page)).toHaveAttribute('data-state', 'completed', { timeout: 60_000 });
    await saysTheFindings(page);
  });

  for (const [locale, language] of [['en-GB', 'en'], ['fr-FR', 'fr']]) {
    test(`AXI-3037 AXI-3034: the three skills are read in the picker and on their pages in the language of the browser, ${language}`, async ({ browser }) => {
      const context = await browser.newContext({ locale });
      const page = await context.newPage();
      await openDrawer(page, writer);
      const skills = await Promise.all(WRITER_SKILLS.map((id) => skillOf(writer.person, id)));
      await page.getByTestId('assistant-skill').click();
      for (const { title, description } of skills) {
        expect(title.fr).not.toBe(title.en);
        const row = page.getByTestId('assistant-skill-choice').filter({ has: page.getByText(title[language], { exact: true }) });
        await expect(row).toContainText(description[language]);
      }
      for (const { id, title, steps } of skills) {
        await page.goto(`/assistant/skills/${id}`);
        await expect(page.getByTestId('assistant-skill-page').getByRole('heading', { level: 1 })).toHaveText(title[language]);
        for (const step of steps) await expect(page.getByTestId('skill-steps')).toContainText(step.title[language]);
      }
      await context.close();
    });
  }

  test('AXI-3037 AXI-3034: in French, the drawer names the skill a request used in French', async ({ browser }) => {
    const { title, version } = await skillOf(writer.person, 'explain-finding');
    const context = await browser.newContext({ locale: 'fr-FR' });
    const page = await context.newPage();
    await openDrawer(page, writer);
    await choose(page, title.fr);
    await ask(page, 'Pourquoi ce nombre est-il signalé ?');
    await expect(stateOf(page)).toHaveAttribute('data-state', 'completed', { timeout: 60_000 });
    await expect(page.getByTestId('assistant-run-skill')).toHaveText(`Compétence utilisée : ${title.fr} ${version}`);
    await context.close();
  });
});
