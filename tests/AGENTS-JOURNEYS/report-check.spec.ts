import { expect, test } from '@playwright/test';
import { NO_STACK, PASSWORD } from '../AXI-3009/harness/agents-local';
import { AtTheDrawer } from '../AXI-3019/harness/drawer';
import { proposals } from '../AXI-3019/harness/play';
import { FILE, ReportSpace } from './harness/report-space';
import { answer, workThrough } from './harness/work';

/** A journey: a report with a wrong number, until it is right. What it touches and how to run it: `tests/AGENTS-JOURNEYS/SCENARIOS.md`. */
const explain = (text: string) => ({ text, mode: 'ask', skill: 'Explain a finding' }) as const;

test.describe('Journey: a report is checked, corrected and checked again', { tag: ['@SI-087', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 600_000 });
  let mine: AtTheDrawer;

  test.beforeEach(async () => { mine = await AtTheDrawer.begin(); });
  test.afterEach(() => mine?.end());

  test('AC2 AC4 (AXI-3014) — a wrong percentage is found, explained by the assistant, corrected by the person, and gone at the next check', async ({ page }) => {
    const { person, study } = mine;
    let space!: ReportSpace;
    let firstRun = '';
    let wrong = '';

    await test.step('She makes a report space and uploads the tables and the first draft', async () => {
      await mine.open(page);
      space = await ReportSpace.create(page, person, study, 'Report of the journey');
      await space.uploadTables(FILE.tables, 1);
      await space.uploadReport(FILE.firstDraft, 1);
    });

    await test.step('She has every number checked against the tables', async () => {
      const { id, counts } = await space.verify(1);
      firstRun = id;
      expect(counts).toMatchObject({ mismatch: 8, unmatched: 1 });
      const found = (await space.claims(id, 'mismatch')).filter(({ text }) => text.includes('88.1'));
      expect(found, 'the wrong percentage is one finding').toHaveLength(1);
      expect(found[0].expectedValues.join()).toContain('87.1');
      wrong = found[0].text;
    });

    await test.step('She opens the finding in the report and reads what the tables give', async () => {
      await space.openProofMap(1);
      await (await space.findNumber(/88\.1.*Mismatch/)).click();
      const pane = page.getByTestId('claim-pane');
      await expect(pane).toContainText('88.1');
      await expect(pane).toContainText('87.1');
    });

    await test.step('She asks the assistant why, and it explains without changing anything', async () => {
      await space.open('verification');
      await workThrough(page, explain('Why were numbers flagged in my report?'));
      await expect(answer(page)).toContainText('found 8 wrong numbers and 1 without a source');
      await expect(answer(page)).toContainText(`“${wrong}” in the report: it does not follow from its own counts. The tables support: 87.1`);
      expect(await proposals(person, await mine.runId()), 'it proposes no change').toEqual([]);
      expect((await space.claims(firstRun, 'mismatch')).map(({ text }) => text), 'the finding stands').toContain(wrong);
    });

    await test.step('She corrects the text in Word, uploads the new version and has it checked again', async () => {
      await space.uploadReport(FILE.correctedDraft, 2);
      const { id, counts } = await space.verify(2);
      expect(id).not.toBe(firstRun);
      expect(counts).toMatchObject({ mismatch: 6, unmatched: 1 });
      const texts = async (status: string) => (await space.claims(id, status)).map(({ text }) => text).join(' | ');
      expect(await texts('mismatch')).not.toContain('88.1');
      expect(await texts('verified')).toContain('87.1');
    });

    await test.step('The number is proven in the report, and the assistant no longer names it', async () => {
      await space.openProofMap(2);
      await expect(await space.findNumber(/87\.1.*Verified/)).toBeVisible();
      await space.open('verification');
      await workThrough(page, explain('Which numbers are still flagged after my correction?'));
      await expect(answer(page)).toContainText('found 6 wrong numbers and 1 without a source');
      await expect(answer(page)).not.toContainText(`“${wrong}”`);
    });

    await test.step('The first check is kept as it was', async () => {
      expect((await space.claims(firstRun, 'mismatch')).map(({ text }) => text)).toContain(wrong);
    });
  });
});
