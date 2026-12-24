import { expect, test } from '@playwright/test';
import { HOME, NO_STACK, openAs, PASSWORD, Person } from '../AXI-3009/harness/agents-local';
import { approve, proposalsOf, reach, start } from '../AXI-3006/harness/runs';
import { eventsOf } from '../AXI-3013/harness/events';
import { API, downloadOf, fixture, isZip, read, ReportSpace, signatory, type Named } from '../AXI-3013/harness/reports';
import { unzip, zipOf } from '../AXI-3013/harness/zip';

/** Epic AXI-3018 (verified drafting), on the demo model: it chooses the section, the platform writes and checks every sentence. */
interface DraftClaim { text: string; source: { cellId: string; number: string } }
interface Sentence { id: string; text: string; type: string; claims: DraftClaim[] }
interface Draft extends Named {
  version: number; status: string; usage: string; contentHash: string; heading: string; omitted: Array<{ patternKey: string; reason: string }>;
  paragraphs: Array<{ subsectionKey: string; sentences: Sentence[] }> | null; lastCheck: Check | null;
}
interface Check { passed: boolean; failures: Array<{ type: string; claimText: string | null }> }
interface Pattern { key: string; text: { en: string } }
interface Template extends Named { version: number; name: string; origin: string; contentHash: string; content: { subsections: Array<{ patterns: Pattern[] }> }; sentenceTypes: string[] }
interface Links { sentences: Array<{ sentenceId: string; status: string; claims: DraftClaim[] }> }

const SYSTEM = 'system:study_patients';
const DOCUMENT = 'word/document.xml';
const sentencesOf = (draft: Draft) => (draft.paragraphs ?? []).flatMap(({ sentences }) => sentences);
const textsOf = (draft: Draft) => draft.paragraphs!.map(({ subsectionKey, sentences }) => ({ subsectionKey, sentences: sentences.map(({ text }) => text) }));

test.describe('Drafting a results section', { tag: ['@SI-089', '@SI-090', '@SI-093'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 240_000 });
  let person: Person;
  let space: ReportSpace;
  let delivery: Named;

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    if (!PASSWORD) return;
    person = await signatory();
    space = await ReportSpace.open(person, 'Drafting');
    delivery = await space.addTables('tables-delivery-1.zip');
  });
  test.afterAll(async () => {
    await person?.api.dispose();
  });

  const draftOf = async (templateId = SYSTEM, language = 'en') => {
    const { id } = await space.post<Named>('/section-drafts', { deliveryId: delivery.id, templateId, language });
    return space.get<Draft>(`/section-drafts/${id}`);
  };
  const templates = `${API}/projects`;
  const template = (id: string, rest = '') => `${templates}/${person.place.projectId}/section-templates/${encodeURIComponent(id)}${rest}`;

  test('AXI-3135 — a copy is edited in versions, the shipped template never changes, and a bad pattern is refused by name', async () => {
    const administrator = await Person.at('platform', HOME);
    const shipped = await read<Template>(administrator.api.get(template(SYSTEM)));
    const name = `Study patients ${Date.now()}`;
    const copy = await read<Template>(administrator.api.post(template('').replace(/\/$/, ''), { data: { sourceTemplateId: SYSTEM, name } }));
    const edited = structuredClone(shipped.content);
    const [pattern] = edited.subsections[0].patterns;
    const save = (content: Template['content'], basedOnVersion = 1) => administrator.api.post(template(copy.id, '/versions'), { data: { basedOnVersion, content } });

    pattern.text.en = pattern.text.en.replace('A total of', 'In all,');
    expect((await read<Template>(save(edited))).version).toBe(2);
    expect((await read<Template>(administrator.api.get(template(copy.id, '?version=1')))).content).toEqual(shipped.content);
    expect((await read<Template>(administrator.api.get(template(SYSTEM)))).contentHash).toBe(shipped.contentHash);

    for (const [wrong, reason] of [['{nothing} patients were randomised.', 'undeclared_field'], [`${pattern.text.en} This proves the treatment effective.`, 'forbidden_term']]) {
      const bad = structuredClone(edited);
      bad.subsections[0].patterns[0].text.en = wrong;
      const refused = await save(bad, 2);
      expect(refused.status()).toBeGreaterThanOrEqual(400);
      const said = await refused.text();
      expect(said).toContain(reason);
      expect(said).toContain(pattern.key);
    }
    const outsider = await Person.outsider();
    expect((await outsider.api.get(template(copy.id))).status(), 'another company').toBe(404);
    await outsider.api.dispose();
    await administrator.api.dispose();
  });

  test('AXI-3137 AXI-3139 — each shipped section is written from table cells, the same each time, and says what it left out', async () => {
    for (const id of [SYSTEM, 'system:efficacy', 'system:safety']) {
      const [first, second] = [await draftOf(id), await draftOf(id)];
      expect(first.status, id).toBe('verified');
      expect(second.contentHash).toBe(first.contentHash);
      expect(textsOf(second)).toEqual(textsOf(first));
      for (const { text, claims } of sentencesOf(first)) {
        const numbers = text.replace(/\(Table [\d.]+\)|Week \d+|\d+ mg|ACR\d+|95% CI|DAS28/g, '').match(/\d+(?:\.\d+)?/g) ?? [];
        const quoted = claims.map((claim) => claim.text).join(' ');
        for (const number of numbers) expect(quoted, text).toContain(number);
        for (const { source } of claims) expect(source.cellId, 'never a listing').not.toMatch(/^l_/);
      }
    }
    // Without its table a sentence is not written, and the list says so.
    const files = unzip(fixture('tables-delivery-1.zip'));
    const fewer = Object.fromEntries(Object.entries(files).filter(([name]) => !name.includes('demographics')));
    const other = await ReportSpace.open(person, 'Without demographics');
    const { id: deliveryId } = await other.addTables(zipOf(fewer));
    const { id } = await other.post<Named>('/section-drafts', { deliveryId, templateId: SYSTEM });
    const partial = await other.get<Draft>(`/section-drafts/${id}`);
    expect(partial.omitted.map(({ reason }) => reason)).toContain('table_not_found');
    expect(partial.paragraphs!.map(({ subsectionKey }) => subsectionKey)).not.toContain('baseline');
  });

  test('AXI-3137 AXI-3141 — a French draft is written, and is never shown because its numbers cannot be checked', async ({ page }) => {
    const french = await draftOf(SYSTEM, 'fr');
    expect(french).toMatchObject({ status: 'blocked', paragraphs: null, lastCheck: { passed: false } });
    await space.open(page, 'scientist', `/drafts/${french.id}`);
    await expect(page.getByText('This draft is blocked')).toBeVisible();
    await expect(page.getByTestId('draft-text')).toHaveCount(0);
    expect((await person.api.get(space.path(`/section-drafts/${french.id}/word?purpose=internal`))).ok()).toBe(false);
  });

  test('AXI-3141 — an altered, dropped, added or foreign sentence fails the check, and is never the text of the draft', async () => {
    const right = await draftOf();
    const check = (id: string, paragraphs: object) => space.post<Check>(`/section-drafts/${id}/checks`, { paragraphs });
    expect((await check(right.id, textsOf(right))).passed).toBe(true);
    const cases: Array<[string, (texts: string[]) => string[], RegExp]> = [
      ['altered', ([first, ...rest]) => [first.replace('244', '245'), ...rest], /claim_altered|sentence_outside_template/],
      ['dropped', ([, ...rest]) => rest, /claim_removed|sentence_missing/],
      ['added', (texts) => [...texts, 'A further 12 patients were screened.'], /claim_added|sentence_outside_template/],
      ['foreign', (texts) => [...texts, 'The treatment was well received.'], /sentence_outside_template/],
    ];
    for (const [name, change, failure] of cases) {
      const draft = await draftOf();
      const [first, ...others] = textsOf(draft);
      const verdict = await check(draft.id, [{ ...first, sentences: change(first.sentences) }, ...others]);
      expect(verdict.passed, name).toBe(false);
      expect(verdict.failures.map(({ type }) => type).join(' '), name).toMatch(failure);
      const after = await space.get<Draft>(`/section-drafts/${draft.id}`);
      expect(after.lastCheck, name).toMatchObject({ passed: false });
      expect(textsOf(after), `${name}: the draft keeps the text that passed`).toEqual(textsOf(draft));
    }
  });

  test('AXI-3144 — a draft is written on its page, and every sentence opens the cells of its numbers', async ({ page }) => {
    const sent = await eventsOf(page);
    await space.open(page, 'scientist', '/drafts/new');
    await expect(page.getByTestId('draft-plan')).toBeVisible();
    await page.getByRole('button', { name: 'Write the draft' }).click();
    const text = page.getByTestId('draft-text');
    await expect(text).toContainText('A total of 244 patients were randomised');
    await text.getByTestId('draft-sentence').first().click();
    await expect(page.getByTestId('sentence-sources').first()).toContainText('244 (100.0)');
    for (const name of ['results_draft_requested', 'draft_sentence_sources_opened']) await expect.poll(() => sent(name), name).toHaveLength(1);
    expect(JSON.stringify([sent('results_draft_requested'), sent('draft_sentence_sources_opened')])).not.toMatch(/244|randomised|Disposition/);
  });

  test('AXI-3142 AXI-3144 — the assistant proposes a checked section, the text can be read before, and only an approval stores it', async ({ page }) => {
    const own = await ReportSpace.open(person, 'Assistant');
    await own.addTables('tables-delivery-1.zip');
    const run = await start(person, 'do_it', 'draft-results-section', 'Draft the study patients section');
    expect((await reach(person, run.id, ['awaiting_approval'])).state).toBe('awaiting_approval');
    await read(person.api.post(`${API}/agent-runs/${run.id}/accept-plan`));
    expect((await reach(person, run.id)).state).toBe('completed');
    const [proposal, ...more] = await proposalsOf(person, run.id);
    expect(more).toHaveLength(0);
    expect(await own.get<Draft[]>('/section-drafts'), 'nothing is stored before a person approves').toHaveLength(0);

    await openAs(page, 'scientist', `/assistant/proposals/${proposal.id}`);
    await page.getByRole('link', { name: 'Read the proposed text' }).first().click();
    const proposed = page.getByTestId('report-draft-proposed-page');
    await expect(proposed.getByTestId('proposed-text')).toContainText('A total of 244 patients were randomised');
    await expect(proposed).toContainText('Assembled by the assistant');
    await expect(proposed).toContainText('Sentences left out');

    await read(approve(person, proposal.id));
    await expect.poll(async () => (await own.get<Draft[]>('/section-drafts')).length).toBe(1);
    const [{ id }] = await own.get<Named[]>('/section-drafts');
    expect(await own.get<Draft>(`/section-drafts/${id}`)).toMatchObject({ status: 'verified', usage: 'internal_use_only' });
  });

  test('AXI-3145 — a person approves the text, Word keeps the link of each sentence, and an edited report shows which still hold', async ({ page }) => {
    const own = await ReportSpace.open(person, 'Word');
    const { id: deliveryId } = await own.addTables('tables-delivery-1.zip');
    const { id } = await own.post<Named>('/section-drafts', { deliveryId, templateId: SYSTEM });
    expect((await person.api.get(own.path(`/section-drafts/${id}/word?purpose=regulatory_submission`))).ok(), 'before the approval').toBe(false);
    const sent = await eventsOf(page);
    await own.open(page, 'scientist', `/drafts/${id}`);
    await page.getByRole('button', { name: 'Approve…' }).click();
    await page.getByRole('button', { name: 'Approve this text' }).click();
    await expect(page.getByTestId('draft-approval')).toContainText(/Approved/);
    const { data } = await downloadOf(page, () => page.getByRole('button', { name: 'Word file for a submission' }).click());
    expect(isZip(data)).toBe(true);
    for (const name of ['results_draft_approved', 'results_draft_exported']) await expect.poll(() => sent(name), name).toHaveLength(1);

    const files = unzip(data);
    const xml = files[DOCUMENT].toString();
    const drafted = sentencesOf(await own.get<Draft>(`/section-drafts/${id}`));
    const controls: string[] = xml.match(/<w:sdt>.*?<\/w:sdt>/gs) ?? [];
    expect(controls.length).toBe(drafted.length);
    expect(Object.values(files).map(String).join(' '), 'origin, approver and date').toMatch(/Sofia Scientist/);

    const links = async (file: Buffer) => {
      const document = await own.addReport(file);
      return (await own.get<Links>(`/documents/${document.id}/draft-links`)).sentences;
    };
    const untouched = await links(data);
    expect(untouched.map(({ status }) => status)).toEqual(drafted.map(() => 'linked'));

    // One number is changed, and the third and fourth sentences lose their controls, as when two sentences are merged.
    const open = (control: string) => control.replace(/^<w:sdt>.*?<w:sdtContent>/s, '').replace(/<\/w:sdtContent><\/w:sdt>$/s, '');
    let changed = xml.replace(controls[0]!, controls[0]!.replace('244', '245'));
    for (const control of controls.slice(2, 4)) changed = changed.replace(control, open(control));
    expect(changed).not.toBe(xml);
    const after = await links(zipOf({ ...files, [DOCUMENT]: Buffer.from(changed) }));
    const count = (status: string) => after.filter((link) => link.status === status).length;
    expect([count('changed'), count('anchor_lost'), count('linked')]).toEqual([1, 2, drafted.length - 3]);
    expect(after.filter(({ status }) => status !== 'linked').every(({ claims }) => claims.length === 0)).toBe(true);
  });
});
