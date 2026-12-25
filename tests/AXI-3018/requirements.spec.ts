import { expect, test, type Page } from '@playwright/test';
import { NO_STACK, PASSWORD, Person, HOME } from '../AXI-3009/harness/agents-local';
import { endOpenRuns, proposalsOf } from '../AXI-3006/harness/runs';
import { eventsOf, saidIn } from '../AXI-3013/harness/events';
import { downloadOf, fixture, read, ReportSpace, signatory, type Named } from '../AXI-3013/harness/reports';
import { manyTables, packageOf } from '../AXI-3013/harness/tables';
import { unzip, zipOf } from '../AXI-3013/harness/zip';
import { draftIn, SYSTEM, sentencesOf, templatePath, templatesPath, withNumber, type Draft, type Template } from './harness/drafting';

/** Epic AXI-3018, the criteria the first tests left open. On the demo model: no real model is called. */
const LETTERS = 'ABCDEFGHIJ';
const NO_NUMBERS = /244|108|randomised|Disposition|Axiomab|Placebo/;

/** The first delivery with one of its tables changed. */
function deliveryWith(table: string, change: (rtf: string) => string): Buffer {
  const files = unzip(fixture('tables-delivery-1.zip'));
  const name = Object.keys(files).find((each) => each.includes(table))!;
  const before = files[name].toString('latin1');
  const after = change(before);
  expect(after, `the change of ${name}`).not.toBe(before);
  return zipOf({ ...files, [name]: Buffer.from(after, 'latin1') });
}

test.describe('Verified drafting, the rest of its criteria', { tag: ['@SI-089', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 240_000 });
  let person: Person;

  test.beforeAll(async () => {
    if (PASSWORD) person = await signatory();
  });
  test.afterAll(async () => {
    await person?.api.dispose();
  });

  /** A space with this delivery, and what its section says. */
  const drafted = async (title: string, tables: Buffer, templateId?: string) => {
    const space = await ReportSpace.open(person, title);
    const { id: deliveryId } = await space.addTables(tables);
    return { space, deliveryId, draft: await draftIn(space, deliveryId, templateId) };
  };

  test('AXI-3135 — a copy is worded on its page: conditions are kept with the version, and the events hold ids and counts only', async ({ page }) => {
    const space = await ReportSpace.open(person, 'Templates');
    const sent = await eventsOf(page);
    await space.open(page, 'platform', `/section-templates/${encodeURIComponent(SYSTEM)}`);
    const template = page.getByTestId('section-template-page');
    await expect(template).toContainText('Sentences it may hold');
    await page.getByRole('button', { name: 'Copy to edit' }).click();
    const name = `House wording ${Date.now()}`;
    await page.getByLabel('Name of the copy').fill(name);
    await page.getByRole('button', { name: 'Copy the template' }).click();
    await expect(template).toContainText(name);
    const id = decodeURIComponent(new URL(page.url()).pathname.split('/').pop()!);

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    // The second sentence is written per arm: it no longer asks for an arm with patients.
    const pattern = page.getByRole('region', { name: 'Disposition of patients' }).locator('ol > li').nth(1);
    await pattern.getByText('Table rows and conditions').click();
    const ticks = pattern.getByRole('group', { name: 'Does not apply when' }).getByRole('checkbox');
    const kept = await ticks.evaluateAll((boxes) => boxes.map((box) => (box as HTMLInputElement).checked));
    await ticks.nth(kept.indexOf(true)).uncheck();
    await page.getByRole('button', { name: 'Save as version 2' }).click();
    await expect(template).toContainText('Version 2, shown here');

    const administrator = await Person.at('platform', HOME);
    const version = (number: number) => read<Template>(administrator.api.get(templatePath(person, id, `?version=${number}`)));
    const [first, second] = [await version(1), await version(2)];
    await administrator.api.dispose();
    const conditions = ({ content }: Template) => content.subsections[0].patterns[1].conditions;
    expect(conditions(first)).toEqual([{ kind: 'arm_has_patients' }]);
    expect(conditions(second)).toEqual([]);
    const declared = second.content.subsections.flatMap(({ patterns }) => patterns.map(({ type }) => type));
    expect([...second.sentenceTypes].sort(), 'only the types of its own sentences').toEqual([...new Set(declared)].sort());
    expect(second.sentenceTypes).not.toContain('treatment_comparison');

    for (const event of ['section_template_copied', 'section_template_version_saved']) await expect.poll(() => sent(event), event).toHaveLength(1);
    const said = JSON.stringify([sent('section_template_copied'), sent('section_template_version_saved')]);
    expect(said).toContain(id);
    expect(said).not.toMatch(/House wording|patients were|Randomi/);
  });

  test('AXI-3137 — an arm without patients gives no sentence, and the list says that it does not apply', async ({ page }) => {
    const tables = packageOf([{
      number: '14.1.1', title: 'Patient Disposition', population: 'All Randomised Patients',
      columns: ['Axiomab 10 mg (N=124)', 'Placebo (N=0)', 'Total (N=124)'],
      rows: [
        ['Disposition, n (%)'], ['Randomised', '124 (100.0)', '0', '124 (100.0)'], ['Completed study', '108 (87.1)', '0', '108 (87.1)'],
        ['Discontinued study', '16 (12.9)', '0', '16 (12.9)'],
      ],
    }]);
    const { space, draft } = await drafted('Empty arm', tables);
    expect(draft.status).toBe('verified');
    const texts = sentencesOf(draft).map(({ text }) => text).join('\n');
    expect(texts).toMatch(/108 \(87\.1%\) in the Axiomab 10 mg group/);
    expect(texts).not.toContain('Placebo');
    const leftOut = draft.omitted.filter(({ patternKey, arm }) => patternKey === 'completed' && arm?.includes('Placebo'));
    expect(leftOut).toEqual([expect.objectContaining({ reason: 'condition_not_met' })]);
    await space.open(page, 'scientist', `/drafts/${draft.id}`);
    const list = page.getByTestId('omitted-sentences');
    await expect(list.getByRole('heading', { name: 'Does not apply' })).toBeVisible();
  });

  test('AXI-3137 — a template without French offers English only, on its page, in the form and through the API', async ({ page }) => {
    const administrator = await Person.at('platform', HOME);
    const name = `English only ${Date.now()}`;
    const copy = await read<Template>(administrator.api.post(templatesPath(person), { data: { sourceTemplateId: SYSTEM, name } }));
    const content = JSON.parse(JSON.stringify(copy.content, (key, value) => (key === 'fr' ? undefined : value))) as Template['content'];
    const saved = await read<Template>(administrator.api.post(templatePath(person, copy.id, '/versions'), { data: { basedOnVersion: 1, content } }));
    await administrator.api.dispose();
    expect(copy.languages).toEqual(['en', 'fr']);
    expect(saved.languages).toEqual(['en']);

    const space = await ReportSpace.open(person, 'English only');
    const { id: deliveryId } = await space.addTables('tables-delivery-1.zip');
    const refused = await person.api.post(space.path('/section-drafts'), { data: { deliveryId, templateId: copy.id, language: 'fr' } });
    expect(refused.status()).toBe(400);
    expect(await refused.text()).toContain('REPORT_DRAFT_LANGUAGE_UNAVAILABLE');
    expect((await draftIn(space, deliveryId, copy.id)).status).toBe('verified');

    const languages = async (templateId: string) => {
      await space.open(page, 'scientist', `/drafts/new?template=${encodeURIComponent(templateId)}`);
      await expect(page.getByTestId('draft-plan')).toBeVisible();
      return page.getByLabel('Language').locator('option').allTextContents();
    };
    expect(await languages(SYSTEM)).toHaveLength(2);
    expect(await languages(copy.id)).toEqual(['English']);
  });

  test('AXI-3139 — one cell that cannot be read leaves its sentence out by name, and every other sentence stands', async ({ page }) => {
    const { space, draft } = await drafted('Unread cell', deliveryWith('disposition', (rtf) => rtf.replace('108 (87.1)', '1O8 (87.1)')));
    expect(draft.status).toBe('verified');
    const unread = draft.omitted.filter(({ reason }) => reason === 'cell_unread');
    expect(unread).toEqual([expect.objectContaining({ patternKey: 'completed', field: 'count', tableNumber: '14.1.1', arm: expect.stringContaining('Axiomab') })]);
    const texts = sentencesOf(draft).map(({ text }) => text).join('\n');
    expect(texts, 'nothing is guessed').not.toMatch(/1O8|108/);
    expect(texts, 'the same sentence of the other arm').toMatch(/97 \(80\.8%\) in the Placebo group/);
    await space.open(page, 'scientist', `/drafts/${draft.id}`);
    const group = page.getByTestId('omitted-sentences').locator('details', { hasText: 'The cell could not be read' });
    await group.locator('summary').click();
    await expect(group).toContainText(/Completed: Table 14\.1\.1/);
  });

  test('AXI-3139 AXI-3142 — a section written from forty tables is drafted and checked within five minutes', async () => {
    test.setTimeout(480_000);
    const tables = manyTables(40, (table, index) => ({
      ...table, number: `14.2.${index + 1}`,
      rows: [['Endpoints, n (%)'], ...table.rows.slice(0, 10).map(([, ...values], row): [string, ...string[]] => [`Endpoint ${LETTERS[row]}`, ...values])],
    }));
    const space = await ReportSpace.open(person, 'Forty tables');
    const { id: deliveryId } = await space.addTables(packageOf(tables));
    const start = Date.now();
    const data = { deliveryId, templateId: 'system:efficacy' };
    const { id } = await read<Named>(person.api.post(space.path('/section-drafts'), { data, timeout: 300_000 }));
    const draft = await space.get<Draft>(`/section-drafts/${id}`);
    expect((Date.now() - start) / 1000).toBeLessThan(300);
    expect(draft.status).toBe('verified');
    expect(new Set(sentencesOf(draft).map(({ text }) => /\(Table ([\d.]+)\)/.exec(text)![1])).size).toBe(40);
    expect(sentencesOf(draft)).toHaveLength(40 * 10 * 2);
  });

  /** The person asks for the section in the drawer, and accepts the plan. */
  async function askInDrawer(page: Page): Promise<string> {
    if (!(await page.getByTestId('assistant-drawer').isVisible())) await page.getByTestId('assistant-toggle').click();
    await page.getByTestId('assistant-mode').selectOption('do_it');
    await page.getByTestId('assistant-skill').click();
    await page.getByTestId('assistant-skill-choice').filter({ hasText: 'Draft a results section' }).click();
    await page.getByTestId('assistant-message').fill('Draft the study patients section');
    const started = page.waitForResponse((answer) => /\/agent-runs$/.test(answer.url()) && answer.request().method() === 'POST');
    await page.getByTestId('assistant-send').click();
    const { id } = (await (await started).json()) as Named;
    await page.getByTestId('assistant-plan-start').click({ timeout: 90_000 });
    return id;
  }

  test('AXI-3142 AXI-3144 — a run whose text fails its check is tried once more, then stops: no text, no proposal, and the check is named', async ({ page }) => {
    await endOpenRuns(person);
    // The row says that the weight was reduced, and its values are positive: the number check does not accept the sentence.
    const { space, draft } = await drafted('Blocked', deliveryWith('demographics', (rtf) => rtf.replace('Weight (kg)', 'Weight reduced (kg)')));
    expect(draft, 'by hand the same section is blocked too').toMatchObject({ status: 'blocked', paragraphs: null });
    const before = (await space.get<Draft[]>('/section-drafts')).length;

    const sent = await eventsOf(page);
    await space.open(page, 'scientist');
    const id = await askInDrawer(page);
    const drawer = page.getByTestId('assistant-drawer');
    await expect(drawer.getByTestId('assistant-run-state')).toHaveAttribute('data-state', 'completed', { timeout: 90_000 });
    await expect(drawer.getByTestId('assistant-answer')).toContainText('did not pass its check');
    const earlier = drawer.getByTestId('assistant-steps-earlier');
    if (await earlier.isVisible()) await earlier.click();
    await expect(drawer).toContainText('The draft was blocked: a number of its text does not match the tables.');
    await expect(drawer).not.toContainText(/patients were randomised|Weight reduced/);
    await expect(drawer.getByText('Read the proposed text')).toHaveCount(0);

    expect(await proposalsOf(person, id)).toHaveLength(0);
    expect(await space.get<Draft[]>('/section-drafts'), 'nothing is stored').toHaveLength(before);
    const { events } = await read<{ events: Array<{ type: string; detail: Record<string, unknown> }> }>(person.api.get(`/api/v1/agent-runs/${id}/events?afterSeq=0`));
    const started = events.filter(({ type, detail }) => type === 'tool_call' && JSON.stringify(detail).includes('section_drafts.assemble'));
    expect(started, 'one try and one more').toHaveLength(2);
    await expect.poll(() => sent('results_draft_blocked'), 'the event').toHaveLength(1);
    const said = JSON.stringify(sent('results_draft_blocked'));
    expect(said).toContain('claim_not_verified');
    expect(said).toContain(id);
    expect(saidIn(sent('results_draft_blocked'))).not.toMatch(NO_NUMBERS);
  });

  test('AXI-3145 — the second upload of a drafted report says how many sentences still hold their link', async ({ page }) => {
    const { space, draft } = await drafted('Second upload', fixture('tables-delivery-1.zip'));
    await space.open(page, 'scientist', `/drafts/${draft.id}`);
    await page.getByRole('button', { name: 'Approve…' }).click();
    await page.getByRole('button', { name: 'Approve this text' }).click();
    await expect(page.getByTestId('draft-approval')).toContainText(/Approved/);
    const { data } = await downloadOf(page, () => page.getByRole('button', { name: 'Word file for a submission' }).click());
    await space.addReport(data);

    const files = unzip(data);
    const DOCUMENT = 'word/document.xml';
    const edited = zipOf({ ...files, [DOCUMENT]: Buffer.from(withNumber(files[DOCUMENT].toString(), '244', '245')) });
    const sent = await eventsOf(page);
    await page.goto(new URL(page.url()).pathname.replace(/\/drafts\/.*$/, ''));
    const upload = page.getByTestId('document-upload').locator('input[type="file"]');
    if (!(await upload.count())) await page.getByTestId('report-upload-toggle').first().click();
    await upload.setInputFiles({ name: 'edited.docx', mimeType: 'application/octet-stream', buffer: edited });
    const newest = async () => (await space.get<Array<Named & { version: number; ingestionStatus: string }>>('/documents'))[0];
    await expect.poll(async () => { const { version, ingestionStatus } = await newest(); return [version, ingestionStatus]; }, { timeout: 120_000 }).toEqual([2, 'ingested']);
    const { id } = await newest();
    await expect(page.getByTestId(`document-row-${id}`), 'the page shows the version just uploaded').toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => sent('results_draft_reuploaded'), { timeout: 60_000 }).toHaveLength(1);
    const count = sentencesOf(draft).length;
    const said = JSON.stringify(sent('results_draft_reuploaded'));
    const facts = { space_id: space.id, document_id: id, draft_id: draft.id, section_kind: 'study_patients', sentences: count, linked: count - 1, changed: 1, anchor_lost: 0 };
    for (const [key, value] of Object.entries(facts)) expect(said).toContain(`${JSON.stringify(key)}:${JSON.stringify(value)}`);
    expect(saidIn(sent('results_draft_reuploaded'))).not.toMatch(NO_NUMBERS);
  });
});
