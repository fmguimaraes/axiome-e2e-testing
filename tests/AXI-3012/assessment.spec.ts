import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { ELSEWHERE, HOME, inWorkspace, NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { eventsOf } from '../AXI-3013/harness/events';
import { API, downloadOf, isPdf, read, type Named } from '../AXI-3013/harness/reports';
import { unzip, zipOf } from '../AXI-3013/harness/zip';

/** Epic AXI-3012, the part with a page: a customer measures the checker on its own cases, and reads what Axiome measured. */
interface OwnSet extends Named { name: string; version: string; setSha256: string }
interface OwnRun extends Named { setId: string; status: string }

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`files/${name}`, import.meta.url)));
const CHECKER = 'Checking numbers against tables';
const ownSet = (version: string) => {
  const files = unzip(fixture('own-set.zip'));
  const set = JSON.parse(files['set.json'].toString()) as object;
  return zipOf({ ...files, 'set.json': Buffer.from(JSON.stringify({ ...set, version })) });
};

test.describe('Measuring on your own cases', { tag: ['@SI-086', '@SI-090', '@SI-010'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ mode: 'serial', timeout: 240_000 });
  const version = `1.${Date.now()}.0`;
  const next = `1.${Date.now()}.1`;
  let person: Person;
  let runId: string;

  test.beforeAll(async () => { if (PASSWORD) person = await Person.at('platform', HOME); });
  test.afterAll(async () => { await person?.api.dispose(); });

  /** The page belongs to the workspace chosen last, so the study of this workspace is opened first. */
  const openAssessment = async (page: Page, who = 'platform', rest = '') => {
    await openAs(page, who, `/projects/${person.place.projectId}`);
    await expect(page.getByText(HOME.project).first()).toBeVisible();
    // The page works on the workspace that is open, so its address names it: the top bar may not have kept it yet.
    await page.goto(inWorkspace(`/admin/assessment${rest}`));
  };
  const listOf = async <T>(path: string, who = person): Promise<T[]> => {
    const body = await read<T[] | { data: T[] }>(who.api.get(`${API}/assessment/${path}`));
    return Array.isArray(body) ? body : body.data;
  };
  const upload = (page: Page, name: string, buffer: Buffer) => page.getByTestId('assessment-upload').locator('input[type="file"]').setInputFiles({ name, mimeType: 'application/zip', buffer });
  const setOf = async (wanted: string) => (await listOf<OwnSet>('sets')).find((set) => set.version === wanted)!;

  async function measure(page: Page, wanted: string): Promise<string> {
    await upload(page, 'own-set.zip', ownSet(wanted));
    await expect(page.getByRole('status').filter({ hasText: `version ${wanted}, was added` })).toBeVisible();
    const { id } = await setOf(wanted);
    await page.getByTestId(`assessment-set-${id}`).getByRole('button', { name: new RegExp(`^Run ${CHECKER}`) }).click();
    const mine = async () => (await listOf<OwnRun>('runs')).find((run) => run.setId === id);
    await expect.poll(async () => (await mine())?.status, { timeout: 120_000 }).toMatch(/^(completed|succeeded|failed)$/);
    return (await mine())!.id;
  }

  test('AXI-3079 — a set with mistakes is refused case by case, and nothing runs', async ({ page }) => {
    const before = [(await listOf('sets')).length, (await listOf('runs')).length];
    const sent = await eventsOf(page);
    await openAssessment(page);
    await upload(page, 'misspelt-set.zip', fixture('misspelt-set.zip'));
    await expect(page.getByTestId('set-problems')).toContainText('axb-301');
    expect([(await listOf('sets')).length, (await listOf('runs')).length]).toEqual(before);
    await expect.poll(() => sent('assessment_set_rejected')).toHaveLength(1);
  });

  test('AXI-3079 AXI-3083 — a set is uploaded and run, and its scorecard is read and downloaded', async ({ page }) => {
    const sent = await eventsOf(page);
    await openAssessment(page);
    runId = await measure(page, version);
    await page.getByTestId(`assessment-run-${runId}`).getByRole('link', { name: /^Open/ }).click();
    await expect(page.getByTestId('scorecard-verdict')).toBeVisible();
    await expect(page.getByTestId('score-recall')).toBeVisible();
    await expect(page.getByTestId('scorecard-cases')).toContainText('axb-301');
    const pdf = await downloadOf(page, () => page.getByRole('button', { name: 'Download PDF' }).click());
    expect(isPdf(pdf.data)).toBe(true);
    const json = await downloadOf(page, () => page.getByRole('button', { name: 'Download JSON' }).click());
    const { setSha256 } = await setOf(version);
    expect(JSON.parse(json.data.toString())).toMatchObject({ case_set: { sha256: setSha256, version }, suite: { id: 'verifier' } });
    for (const [name, times] of [['assessment_page_opened', 1], ['assessment_set_uploaded', 1], ['assessment_run_started', 1], ['assessment_scorecard_downloaded', 2]] as const) await expect.poll(() => sent(name), name).toHaveLength(times);
    const said = JSON.stringify(['assessment_set_uploaded', 'assessment_run_started', 'assessment_scorecard_downloaded'].flatMap(sent));
    expect(said).toContain('actor_role');
    expect(said).not.toMatch(/axb-301|own-set|\.zip|Harbour|platform@/i);
  });

  test('AXI-3079 — the set, the run and the scorecard stay in the company, and need the right to assess', async ({ page }) => {
    const { id } = await setOf(version);
    const elsewhere = await Person.at('platform', ELSEWHERE);
    expect((await listOf<OwnSet>('sets', elsewhere)).map((set) => set.id)).not.toContain(id);
    for (const path of [`sets/${id}`, `runs/${runId}`, `runs/${runId}/scorecard`, `runs/${runId}/scorecard/download?format=json`]) expect((await elsewhere.api.get(`${API}/assessment/${path}`)).status(), path).toBe(404);
    const outsider = await Person.outsider();
    expect((await outsider.api.get(`${API}/assessment/runs/${runId}`)).status()).toBe(403);
    await Promise.all([elsewhere.api.dispose(), outsider.api.dispose()]);
    await openAssessment(page, 'admin');
    await expect(page.getByTestId('assessment-forbidden')).toBeVisible();
  });

  test('AXI-3054 AXI-3083 — the trend starts again when the case set changes', async ({ page }) => {
    const sent = await eventsOf(page);
    await openAssessment(page);
    await measure(page, next);
    await page.getByTestId('assessment-tab-trend').click();
    const trend = page.getByTestId('trend');
    await expect(trend).toBeVisible();
    const series = trend.getByTestId('trend-series');
    expect(await series.count()).toBeGreaterThan(1);
    await expect(trend.getByTestId('trend-break').first()).toBeAttached();
    await expect.poll(() => sent('scorecard_trend_viewed').length).toBeGreaterThan(0);
  });

  test('AXI-3083 — what Axiome measured on itself is shown for the version in use, and can be downloaded', async ({ page }) => {
    const sent = await eventsOf(page);
    await openAssessment(page, 'platform', '?tab=platform');
    for (const suite of ['verifier', 'ingestion']) await expect(page.getByTestId(`platform-scorecard-${suite}`)).toContainText('Version in use here');
    await page.getByTestId('platform-scorecard-verifier').getByRole('link').click();
    await expect(page.getByTestId('scorecard')).toContainText('None: this assessment calls no model');
    const { data } = await downloadOf(page, () => page.getByRole('button', { name: 'Download PDF' }).click());
    expect(isPdf(data)).toBe(true);
    await expect.poll(() => sent('platform_scorecard_downloaded')).toHaveLength(1);
  });
});
