import { expect, test, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { apiUrl, API_BASE_URL, BASE_URL } from '../../config/env';
import { connectHandoverClient, type HandoverClient } from '../AXI-2598/harness/http';
import { silenceTours } from '../AXI-1904/harness/tours';

/**
 * AXI-2659 (epic AXI-2630 — the MAG4 "plan to four images" walk; FR58-FR60, AC37, AC38; SI-042).
 * The LAST story of the AXI-2630/AXI-2631 effort: new project -> protocol -> four v2 questions
 * (Q1 T2, Q2 T2, Q3 T1, Q4 T5, the exact table of
 * `fixtures/handover/mag4-new-model-preset.json` §5) -> variable declaration -> each question
 * PLANNED THROUGH THE REAL "Plan a question" UI (workflow card, data chips, estimand, Save) ->
 * finalise -> upload + link both reference files -> launch all four -> wait for all four to
 * finish -> open each result page (a real chart renders) -> the Investigator study home shows
 * all four images, each opening its own result -> reload, same four images still show.
 *
 * PRODUCT-SCOPE GAP, confirmed live, not fixed here (filed separately — see the story report for
 * the Jira key): the generic "Plan a question" UI has NO stratification control. T2's "groups"
 * choice is `options: []` (AXI-2659/AXI-2674 fixed the resulting permanent Save-block, but the
 * choice itself is still never offered as a UI slot or input), and there is no `stratifyBy` slot
 * anywhere on this page. Image 1's reference section 20 is a Dunn run over EXACTLY 3 strata
 * (ENT059 / CER229 / CER215+234) crossing EXACTLY 3 groups (HD / IgG4-RD / SD) — a browser-planned
 * Q1 can only bind `group`/`pct` and compares EVERY level the data carries (AL, HD, IL, IgG4-RD,
 * SD — 5 groups, unstratified). This spec plans Q1 that way, deliberately, and asserts only what
 * the UI can actually produce today (the T2/Kruskal-Wallis-shaped analysis launches, finishes,
 * and renders a chart with real statistics) — never the exact section-20 Dunn values, and never
 * an API-level shortcut to fabricate the 3-stratum subset. Images 2-4 (plain slot-only templates,
 * no stratification in the reference either) are unaffected by this gap.
 *
 * AXI-2659.3b (a second, SEPARATE real-UI step, not an API shortcut): `organ_involvement` and
 * `phenotype_cluster` land from "Add from standard fields" with no declared levels at all
 * (`levels: []`) — only `disease_group` ships pre-baked levels in this profile — so the Variables
 * table's own inline editors (AXI-2818: the disclosed "Add a custom variable, or edit a field by
 * hand" editor this used to drive was removed when that table went always-visible and fully
 * inline-editable, owner ad-hoc 2026-11-23) are used to declare their real levels (read from the
 * two reference CSVs) before Q2/Q3 are planned; without it the Plan-a-question page offers no
 * `groupingColumn` candidate for either field at all.
 *
 * Reviewer-required coverage (AXI-2674): Q1 and Q2 (both template T2) each assert `pq-save`
 * reaches an ENABLED state while planning, through the real browser — the exact scenario a
 * permanently-empty-options "groups" choice used to block forever.
 *
 * E2E CONTRACT: real w5val stack (BASE_URL :5174, API_BASE_URL :3001), no stub/double anywhere
 * in this file. Two identities: the PROVISIONING identity (project creation + the one project-
 * variables admin call, both outside Investigator rights — AXI-2322) and the INVESTIGATOR
 * identity, who does every other step, in the browser.
 *
 * AXI-2816 (epic AXI-2802 — FR72, OQ-10/OQ-12, ruling 1): the retired `.../extensions` route
 * (410 since AXI-2811) is never called. The nine extension-sourced fields go through the OQ-12
 * additions-profile route instead (`POST semantic-profiles/projects/:projectId/variables/
 * additions-profile`), which writes each as a PLAIN organization-profile key — never the retired
 * extension's `project.<projectId>.<key>` namespace — with its alias set to the exact CSV column
 * header, exactly as `tests/AXI-2630/reproduction/procedure.ts#addProjectVariables` does.
 */

const WS = process.env.HANDOVER_WORKSPACE_ID ?? '';
const INV_EMAIL = process.env.E2E_INVESTIGATOR_EMAIL ?? '';
const INV_PASSWORD = process.env.E2E_INVESTIGATOR_PASSWORD ?? '';
const PROV_EMAIL = process.env.HANDOVER_PROVISIONER_EMAIL ?? '';
const PROV_PASSWORD = process.env.HANDOVER_PROVISIONER_PASSWORD ?? '';
const PROFILE_ID = 'immune_mediated_microbiota';

const SCREEN_DIR = path.resolve(process.cwd(), 'reports/AXI-2659/screenshots');
fs.mkdirSync(SCREEN_DIR, { recursive: true });
let shotN = 0;
async function shot(page: Page, name: string): Promise<void> {
  shotN += 1;
  await page.screenshot({ path: path.join(SCREEN_DIR, `${String(shotN).padStart(2, '0')}-${name}.png`), fullPage: true }).catch(() => {});
}

// AXI-2818 (bounded probe, lead ruling 2026-11-29): a Data-section slot's chips can start
// PRE-SELECTED ("Filled from your variables · change any choice" — DataSection.tsx's own
// `freshSelection`/`matchSelection`, by design). A MULTI slot (`references`/`y` on T5) may seed
// every match()-offered candidate pre-checked, or none — clicking only the fields you WANT then
// never removes a field you DON'T want that started checked, and clicking a field that already
// reads selected TOGGLES IT OFF. Every binding here is therefore driven to the slot's EXACT
// intended set, never by "click these chips" alone:
//  - MULTI slot (a "Clear" control exists, DataSection.tsx's `multi &&` block): if the count
//    badge doesn't already read "0 of N", click Clear and assert it does; then click exactly the
//    wanted fields, asserting `data-selected="true"` after each; then assert the badge reads
//    "<wanted.length> of N" and that the slot's own selected set is EXACTLY the wanted set (no
//    pre-selected leftover, nothing missed).
//  - SINGLE-select slot (radiogroup, no Clear control at all — clicking an already-selected chip
//    would instead CLEAR it, `DataSection.tsx`'s `!multi` toggle branch): click the wanted chip
//    only if it does not already read selected; a different pre-selected chip is naturally
//    replaced by a single-select click, so no explicit Clear step exists or is needed.
async function setSlotToExactly(
  page: Page,
  slot: string,
  wantedCanonicalFields: readonly string[],
  fieldIdByCanonical: ReadonlyMap<string, string>,
): Promise<void> {
  const block = page.getByTestId(`pq-input-${slot}`);
  await expect(block).toBeVisible({ timeout: 15_000 });
  await expect(block.locator('[data-testid^="pq-chip-"]')).not.toHaveCount(0, { timeout: 20_000 });

  const wantedIds = wantedCanonicalFields.map((canonical) => {
    const fieldId = fieldIdByCanonical.get(canonical);
    expect(fieldId, `no fieldId read for canonical field "${canonical}"`).toBeTruthy();
    return fieldId as string;
  });

  const countBadge = block.getByTestId(`pq-input-count-${slot}`);
  const isMulti = (await countBadge.count()) > 0; // only a multi slot renders the "x of N" badge + Clear.
  const total = isMulti ? Number((await countBadge.innerText()).split(' of ')[1]?.split(' ')[0] ?? '0') : wantedIds.length;

  if (isMulti) {
    const current = await countBadge.innerText();
    if (!current.startsWith('0 of ')) {
      await block.getByRole('button', { name: 'Clear', exact: true }).click();
      await expect(countBadge).toHaveText(/^0 of /, { timeout: 10_000 });
    }
  }

  for (const fieldId of wantedIds) {
    const chip = page.getByTestId(`pq-chip-${slot}-${fieldId}`);
    await expect(chip).toBeVisible({ timeout: 15_000 });
    const alreadySelected = (await chip.getAttribute('data-selected')) === 'true';
    if (!alreadySelected) await chip.click();
    await expect(chip).toHaveAttribute('data-selected', 'true', { timeout: 10_000 });
  }

  if (isMulti) {
    await expect(countBadge).toHaveText(`${wantedIds.length} of ${total} selected`, { timeout: 10_000 });
    const selectedIds = await block.locator('[data-testid^="pq-chip-"][data-selected="true"]').evaluateAll(
      (nodes) => nodes.map((n) => n.getAttribute('data-testid')),
    );
    const expectedTestIds = wantedIds.map((id) => `pq-chip-${slot}-${id}`).sort();
    expect((selectedIds as string[]).sort(), `slot "${slot}" must select EXACTLY its preset fields, no pre-selected leftover`).toEqual(expectedTestIds);
  }
}

// The nine extension-sourced fields the preset's T2 file needs (AXI-2648's nine-field pack) —
// `canonicalFieldSource: 'extension'` rows of fixtures/handover/mag4-new-model-preset.json, with
// each row's own `label` and its CSV column header (`name`, the AXI-2816 additions-profile alias).
const EXTENSION_FIELDS: ReadonlyArray<{ key: string; label: string; alias: string }> = [
  { key: 'igg4_coating_ent_059', label: 'IgG4 anti-microbiota reference ENT-059', alias: 'microbiote_igg4_ent_059' },
  { key: 'igg4_coating_cer_228', label: 'IgG4 anti-microbiota reference CER-228', alias: 'microbiote_igg4_cer_228' },
  { key: 'igg4_coating_mag4_27', label: 'IgG4 anti-microbiota reference MAG4-27', alias: 'microbiote_igg4_mag4_27' },
  { key: 'igg4_coating_mag4_22', label: 'IgG4 anti-microbiota reference MAG4-22', alias: 'microbiote_igg4_mag4_22' },
  { key: 'igg4_coating_mag4_13', label: 'IgG4 anti-microbiota reference MAG4-13', alias: 'microbiote_igg4_mag4_13' },
  { key: 'igg4_coating_cer_215_et_234', label: 'IgG4 anti-microbiota reference CER-215 and 234', alias: 'microbiote_igg4_cer_215_et_234' },
  { key: 'igg4_coating_cer_229', label: 'IgG4 anti-microbiota reference CER-229', alias: 'microbiote_igg4_cer_229' },
  { key: 'cell_count_eosinophils', label: 'Eosinophils', alias: 'eosinophils' },
  { key: 'cell_count_plasmablasts', label: 'Plasmablasts (CD19+ CD38+ CD27+)', alias: 'plasmablasts_cd19_cd38_cd27_mm3' },
];
const EXTENSION_FIELD_KEYS = EXTENSION_FIELDS.map((f) => f.key);

// Every canonical field the four questions below bind, platform + extension — declared as
// variables through the real "Add from standard fields" drawer (never a manual/API shortcut).
const PLATFORM_FIELDS = [
  'disease_group', 'reference_microbiota', 'coating_pct', 'organ_involvement', 'phenotype_cluster',
  'serum_immunoglobulin', 'disease_activity_index', 'tissue_cell_density', 'cell_frequency_pct',
];

// Every field the preset declares `grouping_two_levels`/`grouping_three_plus_levels` — the
// standard-fields drawer's "Type…" picker only appears when the catalog states no expected kind
// for a field (`field.expectedKind === null`); harmless to check a field not actually prompted.
const GROUP_FIELDS = new Set(['disease_group', 'reference_microbiota', 'organ_involvement', 'phenotype_cluster']);

interface QuestionPlan {
  key: string; // Q1..Q4, display order == creation order (primary, secondary, secondary, exploratory)
  text: string;
  role: 'primary' | 'secondary' | 'exploratory';
  templateId: 'T1' | 'T2' | 'T5';
  // slot -> canonicalField short names (as declared above) to bind.
  slots: Array<{ slot: string; fields: string[] }>;
}

// AXI-2821 (filed under AXI-2733) — read directly, never copied by hand, so this spec's Q4
// binding and the reproduction harness's own preset-driven binding
// (tests/AXI-2630/harness/new-model-preset.ts, tests/AXI-2630/reproduction/procedure.ts) can
// never drift apart. Each preset field's `name` is the dataset column alias; `canonicalField`
// is the short name `fieldIdByCanonical` is keyed by (test 6 reads it off the SAME draft plan
// dataSpecification this preset's own fields were declared from).
interface PresetDataField { name: string; canonicalField: string }
interface PresetQuestionBinding { slot: string; field: string }
interface PresetQuestion { key: string; bindings: PresetQuestionBinding[] }
interface Preset { dataSpecification: { fields: PresetDataField[] }; questions: PresetQuestion[] }

const PRESET_PATH = path.resolve(process.cwd(), 'fixtures/handover/mag4-new-model-preset.json');
const PRESET = JSON.parse(fs.readFileSync(PRESET_PATH, 'utf8')) as Preset;

const presetCanonicalFieldOf = (alias: string): string => {
  const field = PRESET.dataSpecification.fields.find((f) => f.name === alias);
  if (!field) throw new Error(`${PRESET_PATH}: no dataSpecification field named "${alias}"`);
  return field.canonicalField;
};

/** Every canonical field the preset itself binds a question's slot to — the reproduction
 *  harness's own "every question resolves to one dataset" rule (procedure.ts:308) depends on
 *  this list never including a field outside that question's one dataset; reading it from here
 *  rather than naming it by hand keeps that true automatically. */
const presetSlotFields = (presetQuestionKey: string, slot: string): string[] => {
  const q = PRESET.questions.find((p) => p.key === presetQuestionKey);
  if (!q) throw new Error(`${PRESET_PATH}: no question "${presetQuestionKey}"`);
  const fields = q.bindings.filter((b) => b.slot === slot).map((b) => presetCanonicalFieldOf(b.field));
  if (fields.length === 0) throw new Error(`${PRESET_PATH}: question "${presetQuestionKey}" binds no field to slot "${slot}"`);
  return fields;
};

const QUESTIONS: QuestionPlan[] = [
  {
    key: 'Q1', role: 'primary', templateId: 'T2',
    text: 'Does the IgG4 anti-microbiota reference level differ between HD, IgG4-RD and SD, per reference?',
    slots: [{ slot: 'groupingColumn', fields: ['disease_group'] }, { slot: 'outcome', fields: ['coating_pct'] }],
  },
  {
    key: 'Q2', role: 'secondary', templateId: 'T2',
    text: 'Does the ENT-059 reference level differ across the four ACR/EULAR 2019 clusters?',
    // AXI-2659.3b declares phenotype_cluster's 4 levels through the Variables table first —
    // without that, the standard-fields drawer alone leaves it with no known levels and the
    // "Plan a question" page never offers it as a groupingColumn candidate at all.
    slots: [{ slot: 'groupingColumn', fields: ['phenotype_cluster'] }, { slot: 'outcome', fields: ['igg4_coating_ent_059'] }],
  },
  {
    key: 'Q3', role: 'secondary', templateId: 'T1',
    text: 'Does the ENT-059 reference level differ between patients with and without pancreato-biliary involvement?',
    slots: [{ slot: 'groupingColumn', fields: ['organ_involvement'] }, { slot: 'outcome', fields: ['igg4_coating_ent_059'] }],
  },
  {
    key: 'Q4', role: 'exploratory', templateId: 'T5',
    text: 'How does each IgG4 anti-microbiota reference correlate with the clinical and biological variables?',
    // AXI-2821 (filed under AXI-2733): clicking the UI's own "Select all" picks every project-wide
    // candidate chip the template's match() offers at plan time, not only the ones that share
    // this question's dataset — once real datasets are linked, those candidates can span more
    // than one, which a question bound to exactly one dataset can never resolve; it is then left
    // `not_launched` forever with no visible refusal. Bind EXACTLY the fields the preset's own
    // "image-4" question names for these two slots instead — every one of them is file "T2", the
    // same dataset Q2/Q3 already bind to, so Q4 resolves to one dataset like every other question.
    slots: [
      { slot: 'references', fields: presetSlotFields('image-4', 'references') },
      { slot: 'y', fields: presetSlotFields('image-4', 'y') },
    ],
  },
];

async function rawLogin(email: string, password: string): Promise<{ accessToken: string; refreshToken: string; userId: string }> {
  const res = await fetch(apiUrl('/api/v1/auth/login'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  expect(res.ok, `login ${email}: HTTP ${res.status}`).toBeTruthy();
  const { accessToken, refreshToken } = await res.json();
  const me = await (await fetch(apiUrl('/api/v1/auth/me'), { headers: { Authorization: `Bearer ${accessToken}` } })).json();
  return { accessToken, refreshToken, userId: me.id };
}

async function signInBrowser(page: Page, tokens: { accessToken: string; refreshToken: string }, orgId: string, projectId: string | null): Promise<void> {
  await page.addInitScript(
    ([access, refresh, org, ws, proj]) => {
      localStorage.setItem('access_token', access);
      localStorage.setItem('refresh_token', refresh);
      localStorage.setItem('axiome-top-org', org);
      localStorage.setItem('axiome-active-workspace', ws);
      if (proj) localStorage.setItem('axiome-active-project', proj);
      // The investigator surface's `/investigator` index route (InvestigatorHome) lands on a
      // DIFFERENT remembered choice — sessionStorage, read by `lib/investigatorScope/lastStudy.ts`
      // (`axiome-investigator-last-workspace`/`-project`), never the `axiome-active-*`
      // localStorage keys above (those are the team surface's own, unrelated concept). With two+
      // projects in this workspace (every prior run of this very spec leaves one behind) and no
      // stored choice, the count rule's tie-break is alphabetical-first — the pre-existing
      // "CeRAINOM-IgG4…" demo project, never our freshly created "E2E AXI-2659 …" one. Without
      // this, every `/investigator` navigation silently lands on the WRONG project's Study page.
      sessionStorage.setItem('axiome-investigator-last-workspace', ws);
      if (proj) sessionStorage.setItem('axiome-investigator-last-project', proj);
    },
    [tokens.accessToken, tokens.refreshToken, orgId, WS, projectId] as const,
  );
}

test.use({ storageState: { cookies: [], origins: [] } });
// Test 12 (AXI-2659.7) alone polls up to 15 min for "Run plan" to appear, then up to another
// 15 min for all four verdicts — so the per-test ceiling must clear their sum plus the
// surrounding steps; every other test here finishes in well under a minute.
test.describe.configure({ mode: 'serial', timeout: 35 * 60_000 });

let provisioner: HandoverClient;
let investigator: HandoverClient;
let orgId: string;
let projectId: string;
let invTokens: { accessToken: string; refreshToken: string; userId: string };
const fieldIdByCanonical = new Map<string, string>();

test.beforeAll(async () => {
  test.skip(!WS || !INV_EMAIL || !INV_PASSWORD || !PROV_EMAIL || !PROV_PASSWORD, 'HANDOVER_WORKSPACE_ID / E2E_INVESTIGATOR_* / HANDOVER_PROVISIONER_* not configured');
  provisioner = await connectHandoverClient({ label: 'provisioner', apiBaseUrl: API_BASE_URL, email: PROV_EMAIL, password: PROV_PASSWORD, workspaceId: WS });
  investigator = await connectHandoverClient({ label: 'investigator', apiBaseUrl: API_BASE_URL, email: INV_EMAIL, password: INV_PASSWORD, workspaceId: WS });
  const ws = await (await provisioner.get(`/api/v1/workspaces/${WS}`)).body;
  orgId = String(ws.ownerOrganizationId);
  invTokens = await rawLogin(INV_EMAIL, INV_PASSWORD);
  await silenceTours(invTokens.accessToken);
});

test.afterAll(async () => {
  await provisioner?.get('/api/v1/auth/me').catch(() => {});
});

test.describe('AXI-2659 plan to four images @SI-042', () => {
  test('AXI-2659.0 provisioning: a new project, the project variables pack (admin-only, outside Investigator rights)', async () => {
    const create = await provisioner.post('/api/v1/projects', { name: `E2E AXI-2659 ${Date.now()}`, workspaceId: WS, semanticProfileIds: [PROFILE_ID] });
    expect(create.status, JSON.stringify(create.body)).toBe(201);
    projectId = String(create.body.id);

    // AXI-2816: the retired `.../extensions` route (410 since AXI-2811) is never called — these
    // nine fields are added as plain organization-profile variables through the OQ-12
    // additions-profile route instead, one `add` change per field.
    const changes = EXTENSION_FIELDS.map((f) => ({ action: 'add', field: f.key, label: f.label, role: null, aliases: [f.alias] }));
    const url = `/api/v1/semantic-profiles/projects/${projectId}/variables/additions-profile`;
    const saved = await provisioner.post(url, { changes });
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect(saved.body?.added?.length, JSON.stringify(saved.body)).toBe(changes.length);
    expect(saved.body?.addedToSelection, JSON.stringify(saved.body)).toBe(true);

    const read = await investigator.get(`/api/v1/projects/${projectId}`);
    expect(read.status, 'the Investigator can read the provisioned project').toBe(200);
  });

  test('AXI-2659.1 protocol, through the real Protocol page', async ({ page }) => {
    await signInBrowser(page, invTokens, orgId, projectId);
    await page.goto(`${BASE_URL}/investigator/projects/${projectId}/study/protocol`);
    await expect(page.getByTestId('project-protocol-page')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('protocol-title').fill('AXI-2659 — MAG4 IgG4 anti-microbiota references');
    await page.getByTestId('protocol-objective').fill('Describe how IgG4 antibodies against microbiota references relate to clinical and biological features of IgG4-related disease.');
    await page.getByTestId('protocol-study-population').fill('Patients with IgG4-related disease in the MAG4 cohort (synthetic data).');
    await page.getByTestId('protocol-save').click();
    await expect(page.getByTestId('protocol-unsaved')).toHaveCount(0, { timeout: 15_000 });
    await shot(page, 'protocol-saved');
  });

  test('AXI-2659.2 four questions added as stubs, in role/creation order Q1..Q4', async ({ page }) => {
    await signInBrowser(page, invTokens, orgId, projectId);
    await page.goto(`${BASE_URL}/investigator/projects/${projectId}/sap`);
    await expect(page.getByTestId('project-sap-page')).toBeVisible({ timeout: 30_000 });

    for (let i = 0; i < QUESTIONS.length; i++) {
      const q = QUESTIONS[i];
      const opener = i === 0 ? page.getByTestId('sap-plan-add-primary-question') : page.getByTestId('sap-plan-add-question');
      await opener.click();
      await expect(page.getByTestId('sap-add-question-modal')).toBeVisible({ timeout: 15_000 });
      await page.getByTestId('sap-add-question-text').fill(q.text);
      if (i > 0) await page.getByTestId(`sap-add-question-role-${q.role}`).click();
      await page.getByTestId('sap-add-question-submit').click();
      await expect(page.getByTestId('sap-add-question-modal')).toHaveCount(0, { timeout: 15_000 });
      await expect(page.getByTestId(`sap-plan-questions-row-${q.key}`)).toBeVisible({ timeout: 15_000 });
    }
    await shot(page, 'four-question-stubs');
  });

  test('AXI-2659.3 variables declared through "Add from standard fields"', async ({ page }) => {
    await signInBrowser(page, invTokens, orgId, projectId);
    await page.goto(`${BASE_URL}/investigator/projects/${projectId}/sap`);
    await expect(page.getByTestId('project-sap-page')).toBeVisible({ timeout: 30_000 });
    // AXI-2657: the plan's timing is chosen once the questions exist — "Before the data exists"
    // puts the Variables card in DECLARED mode (standard-fields drawer); the default (neither
    // radio checked) offers no "Add from standard fields" at all.
    const declaredTiming = page.getByTestId('sap-plan-timing-declared');
    if (!(await declaredTiming.isChecked())) await declaredTiming.check();
    await page.getByTestId('sap-variables-add-standard').click();
    await expect(page.getByTestId('sap-standard-fields-drawer')).toBeVisible({ timeout: 15_000 });

    const wanted = [...PLATFORM_FIELDS, ...EXTENSION_FIELD_KEYS];
    for (const canonical of wanted) {
      const box = page.getByTestId(`sap-standard-field-${canonical}-check`);
      await expect(box).toBeVisible({ timeout: 15_000 });
      await box.check();
      const kind = page.getByTestId(`sap-standard-field-${canonical}-kind`);
      if (await kind.count() > 0) await kind.selectOption(GROUP_FIELDS.has(canonical) ? 'group' : 'measurement');
    }
    await expect(page.getByTestId('sap-standard-fields-add')).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId('sap-standard-fields-add').click();
    await expect(page.getByTestId('sap-standard-fields-drawer')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId('sap-variables-table')).toBeVisible({ timeout: 15_000 });
    await shot(page, 'variables-declared');

    // Read the fieldIds the server assigned (never guessed): a plain state READ, not a second
    // way of declaring anything — the declaration itself happened entirely through the drawer
    // above. AXI-2816: an extension-sourced field's `canonicalField` is now the PLAIN
    // organization-profile key (no `project.<id>.` namespace), same as a platform field's.
    const draft = await (await investigator.get(`/api/v1/projects/${projectId}/sap-draft`)).body;
    for (const f of draft.plan?.dataSpecification?.fields ?? []) {
      fieldIdByCanonical.set(String(f.canonicalField ?? ''), String(f.fieldId));
    }
    expect(fieldIdByCanonical.size, JSON.stringify(draft.plan?.dataSpecification?.fields)).toBe(wanted.length);
  });

  // AXI-2659 live finding: the "Add from standard fields" drawer's binary measurement/group
  // "Type…" picker (AXI-2674's `-kind` select) carries no level-count information, so every
  // grouping field it adds lands with `levels: []` except the one platform field whose levels
  // ship pre-baked in the profile (`disease_group`) — the real, intended lever for a declared
  // (pre-data) grouping field's levels is the SAME Variables table used by AXI-2659.3
  // (`sap-variables-table`; AXI-2818 — the disclosed "Add a custom variable, or edit a field by
  // hand" editor this test used to drive was removed when that table went always-visible and
  // fully inline-editable, owner ad-hoc 2026-11-23: every cell — Name, Label, Type/Role, Levels,
  // Unit — now commits immediately in place, there is no longer a separate buffered editor or
  // "Save" button). Declares `organ_involvement` (binary) and `phenotype_cluster` (4 ACR/EULAR
  // clusters) here, through that real UI, from the two reference files' own observed values —
  // never an API shortcut. This directly unblocks Q2 (phenotype_cluster as a 3+-group
  // `groupingColumn` candidate) and Q3 (organ_involvement as a 2-group `groupingColumn`
  // candidate).
  test('AXI-2659.3b declare levels for organ_involvement and phenotype_cluster through the variables table', async ({ page }) => {
    await signInBrowser(page, invTokens, orgId, projectId);
    await page.goto(`${BASE_URL}/investigator/projects/${projectId}/sap`);
    await expect(page.getByTestId('project-sap-page')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('sap-variables-table')).toBeVisible({ timeout: 15_000 });

    // Row ids come from the fieldIds AXI-2659.3 already read off the server above — never
    // guessed, and never matched by on-screen text. Each row's own cells are
    // `sap-variable-<fieldId>-*` (`ProjectSapVariablesCard.tsx`).
    const idFor = (canonical: string): string => {
      const fieldId = fieldIdByCanonical.get(canonical);
      if (!fieldId) throw new Error(`no fieldId recorded for canonical field "${canonical}"`);
      return `sap-variable-${fieldId}`;
    };

    // Every cell commits immediately (fires `onSave` with the full fields array built off the
    // CURRENT `plan` prop, then `await load()` — `useProjectSap.ts`'s `saveSpecification`) — there
    // is no batched "Save" any more, so a Levels edit resaves every OTHER field's CURRENT role
    // unchanged, taken from the PAGE's OWN in-memory `plan`, not the server. The Type editor's own
    // `onChange` (`ProjectSapVariablesCard.tsx`) fires that save and closes the dropdown in the
    // SAME synchronous handler, NOT after the save settles — so the hazard isn't just "has the
    // SERVER got the new role yet" (confirming that alone still raced and silently reverted a role:
    // AXI-2818 round 2), it's "has THIS PAGE's own `plan` state finished reloading from its PUT".
    // Its "Group" button label is also identical for `grouping_two_levels` and
    // `grouping_three_plus_levels` (`kindLabelOf` only distinguishes measurement vs. group,
    // `variablesTable.ts`), so no UI text observes it either. Wait on the PAGE's own PUT+reload-GET
    // response pair instead (registered right before the action, so it can only catch THIS action's
    // pair, never a stale one left over from a previous edit — the hazard a looser, after-the-fact
    // `waitForResponse()` had, and `networkidle` can't tell apart from unrelated background traffic).
    const commitAndWaitForOwnRoundTrip = async (action: () => Promise<void>): Promise<void> => {
      const putDone = page.waitForResponse((r) => r.request().method() === 'PUT' && /\/draft(\?|$)/.test(r.url()));
      const reloadDone = page.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes('/sap-draft'));
      await action();
      await putDone;
      await reloadDone;
    };

    const setLevels = async (canonical: string, text: string): Promise<void> => {
      const id = idFor(canonical);
      await commitAndWaitForOwnRoundTrip(async () => {
        const cell = page.getByTestId(`${id}-levels`);
        await cell.click();
        await cell.fill(text);
        await cell.press('Enter');
      });
      const expected = text.split(',').map((v) => v.trim()).join(', ');
      await expect(page.getByTestId(`${id}-levels`)).toHaveText(expected);
      // Server-confirm too (not just the optimistic-looking UI text) before the NEXT field's edit
      // relies on this one having actually landed.
      await expect(async () => {
        const draft = await (await investigator.get(`/api/v1/projects/${projectId}/sap-draft`)).body;
        const fields: Array<{ canonicalField: string; levels?: string[] }> = draft.plan?.dataSpecification?.fields ?? [];
        const found = fields.find((f) => f.canonicalField === canonical);
        expect((found?.levels ?? []).join(', ')).toBe(expected);
      }).toPass({ timeout: 15_000 });
    };

    const setThreePlusRole = async (canonical: string): Promise<void> => {
      const id = idFor(canonical);
      await commitAndWaitForOwnRoundTrip(async () => {
        await page.getByTestId(`${id}-type`).click();
        await page.getByTestId(`${id}-fix-role`).selectOption('grouping_three_plus_levels');
      });
      // Server-confirm too, same reasoning as setLevels above.
      await expect(async () => {
        const draft = await (await investigator.get(`/api/v1/projects/${projectId}/sap-draft`)).body;
        const fields: Array<{ canonicalField: string; semanticRole?: string }> = draft.plan?.dataSpecification?.fields ?? [];
        const found = fields.find((f) => f.canonicalField === canonical);
        expect(found?.semanticRole).toBe('grouping_three_plus_levels');
      }).toPass({ timeout: 15_000 });
    };

    // organ_involvement already carries `grouping_two_levels` (the drawer's default for an
    // unleveled group field, `groupRoleOf(0)` — `variableDraft.ts`) — only its levels need
    // declaring, exactly as before.
    await setLevels('organ_involvement', '0, 1');

    // phenotype_cluster needs its Role raised to 3+ levels first (the inline Type editor), THEN
    // its Levels — the same two-step order the old manual editor's own Role select + Levels
    // input enforced.
    await setThreePlusRole('phenotype_cluster');
    await setLevels('phenotype_cluster', 'C1, C2, C3, C4');

    // `reference_microbiota` isn't bound by any of the four questions, but the plan's own
    // completeness gate ("Groups declare at least 2 levels") checks every declared grouping
    // field, not only the ones a question uses — finalise stays blocked otherwise. Its 3 real
    // strata (the image-1 reference's own ENT059/CER229/CER215+234) declared here for the same
    // reason as above; this does NOT reopen the stratifyBy gap (that is a per-question choice
    // list on the workflow catalog, unrelated to a field's own declared levels).
    await setThreePlusRole('reference_microbiota');
    await setLevels('reference_microbiota', 'ENT 059, CER 229, CER 215 et 234');

    await shot(page, 'levels-declared-variables-table');

    const draft = await (await investigator.get(`/api/v1/projects/${projectId}/sap-draft`)).body;
    const roles = new Map<string, string>((draft.plan?.dataSpecification?.fields ?? []).map((f: { canonicalField: string; semanticRole: string }) => [f.canonicalField, f.semanticRole]));
    expect(roles.get('organ_involvement')).toBe('grouping_two_levels');
    expect(roles.get('phenotype_cluster')).toBe('grouping_three_plus_levels');
    expect(roles.get('reference_microbiota')).toBe('grouping_three_plus_levels');
  });

  for (const q of QUESTIONS) {
    test(`AXI-2659.4 plan ${q.key} (${q.templateId}) through the "Plan a question" UI`, async ({ page }) => {
      await signInBrowser(page, invTokens, orgId, projectId);
      await page.goto(`${BASE_URL}/investigator/projects/${projectId}/sap`);
      await page.getByTestId(`sap-plan-questions-row-${q.key}`).click();
      await expect(page.getByTestId('plan-question-page')).toBeVisible({ timeout: 30_000 });

      await page.getByTestId(`pq-workflow-card-${q.templateId}`).click();
      await expect(page.getByTestId('pq-workflow-chosen')).toBeVisible({ timeout: 15_000 });

      // `match()` (per-template candidate resolution) runs after the workflow is chosen; the
      // slot's chips populate once it resolves — never driven before they exist (`setSlotToExactly`
      // itself waits for at least one chip). Every slot is set to EXACTLY its preset fields
      // (never the UI's own "Select all", and never a bare click sequence — AXI-2818, see
      // `setSlotToExactly`'s own comment): a slot can start pre-selected
      // ("Filled from your variables · change any choice"), with every match()-offered candidate
      // checked or none, by design — a plain click-the-wanted-chips loop then either leaves an
      // unwanted pre-selected field behind or, worse, DESELECTS a wanted field that happened to
      // start pre-checked. Separately (AXI-2821, filed under AXI-2733): the UI's own "Select all"
      // grabs every project-wide candidate the template offers, not only the ones sharing this
      // question's dataset, which can leave a question unresolvable and silently `not_launched`
      // with no visible refusal — never used here either.
      for (const binding of q.slots) {
        await setSlotToExactly(page, binding.slot, binding.fields, fieldIdByCanonical);
      }

      // AXI-2659 live finding (supersedes the pre-session assumption): the "groups" choice DOES
      // render on T2 (it is not skipped) but is a `<select>` with exactly one, unusable option —
      // the empty placeholder — never the data's actual group levels. That is the product-scope
      // gap this story's report names precisely: the catalog declares this choice with an empty
      // `options` array, so there is no way, anywhere in the Plan-a-question UI, to keep fewer
      // than "every group of the column" (i.e. no stratification/subsetting control for ANY
      // template). Pin that exact shape here rather than assume no block renders at all.
      if (q.templateId === 'T2') {
        const groupsChoice = page.getByTestId('pq-choice-groups').first();
        await expect(groupsChoice).toBeVisible({ timeout: 10_000 });
        const groupsOptions = await groupsChoice.locator('select option').allInnerTexts();
        expect(groupsOptions, 'the "groups" choice is expected to expose only the empty placeholder today (AXI-2674 scope gap)').toEqual(['—']);
      }

      await page.getByTestId('pq-estimand-edit').click();
      await expect(page.getByTestId('pq-estimand-editor')).toBeVisible({ timeout: 10_000 });
      // The editor no longer has an Apply step: each change is written as it is made, and Done
      // closes the editor (`pq-intercurrent-done`, EstimandSection.tsx). Default = "not applicable".
      await page.getByTestId('pq-intercurrent-done').click();
      await expect(page.getByTestId('pq-estimand-editor')).toBeHidden({ timeout: 10_000 });

      // Reviewer-required coverage (AXI-2674): Save reaches ENABLED for a T2 question while
      // planning — the exact scenario the empty-options "groups" choice used to block forever.
      await expect(page.getByTestId('pq-save')).toBeEnabled({ timeout: 15_000 });
      await shot(page, `${q.key}-${q.templateId}-ready-to-save`);
      await page.getByTestId('pq-save').click();
      await expect(page).toHaveURL(new RegExp(`/investigator/projects/${projectId}/sap`), { timeout: 20_000 });
      await expect(page.getByTestId(`sap-plan-questions-status-${q.key}`)).toHaveText(/Complete/, { timeout: 15_000 });
    });
  }

  test('AXI-2659.5 finalise the plan', async ({ page }) => {
    await signInBrowser(page, invTokens, orgId, projectId);
    await page.goto(`${BASE_URL}/investigator/projects/${projectId}/sap`);
    const open = page.getByTestId('sap-finalise-open');
    await expect(open).toBeEnabled({ timeout: 20_000 });
    await open.click();
    await expect(page.getByTestId('sap-finalise-dialog')).toBeVisible({ timeout: 10_000 });
    const reason = page.getByTestId('sap-finalise-reason');
    if (await reason.count() > 0) await reason.fill('AXI-2659 — first structured version of the MAG4 plan-to-four-images rehearsal.');
    await page.getByTestId('sap-finalise-confirm').click();
    await expect(page.getByTestId('sap-finalise-dialog')).toHaveCount(0, { timeout: 20_000 });
    await shot(page, 'plan-finalised');
  });

  test('AXI-2659.6 upload + link both reference files through the real Uploads page', async ({ page }) => {
    await signInBrowser(page, invTokens, orgId, projectId);
    await page.goto(`${BASE_URL}/investigator/uploads`);
    await expect(page.getByTestId('investigator-uploads')).toBeVisible({ timeout: 30_000 });

    const file1 = path.resolve(process.cwd(), 'fixtures/handover/final_tableau1_long_synthetic.csv');
    const file2 = path.resolve(process.cwd(), 'fixtures/handover/final_tableau2_synthetic.csv');

    // Content-hash dedup is workspace-wide, not project-scoped — repeated runs of this very spec
    // against the same two fixture files hit "This file is already uploaded…" and the real
    // "Use the existing file" link (never a second raw upload of bytes already on the server).
    // The duplicate-file banner renders async (a server round-trip after `setInputFiles`), so a
    // same-tick `count()` check races it and misses the link every time — wait for it instead,
    // and treat "never showed up" as "this upload wasn't a duplicate", not an error.
    const useExisting = async (): Promise<void> => {
      const link = page.getByTestId('upload-duplicate-use-existing');
      try {
        await link.waitFor({ state: 'visible', timeout: 10_000 });
        await link.click();
      } catch {
        // no duplicate banner — direct upload, nothing to do.
      }
    };

    await page.getByTestId('upload-input').setInputFiles(file1);
    await useExisting();
    await expect.poll(async () => page.getByTestId(/^upload-status-/).first().innerText().catch(() => ''), {
      timeout: 120_000, message: 'tableau1 never reached a terminal status',
    }).toMatch(/Ready|Check/);

    await page.getByTestId('upload-input-header').setInputFiles(file2);
    await useExisting();
    await expect.poll(async () => page.getByTestId(/^upload-row-/).count(), { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
    await expect.poll(async () => {
      const rows = await page.getByTestId(/^upload-status-/).allInnerTexts();
      return rows.filter((t) => /Ready|Check/.test(t)).length;
    }, { timeout: 120_000, message: 'tableau2 never reached a terminal status' }).toBeGreaterThanOrEqual(2);
    await shot(page, 'both-files-uploaded');

    // Ingestion/semantic-column-profiling finishing is a SEPARATE readiness signal from the
    // upload row's own "Ready" status; the per-question data-readiness resolver the Study page's
    // "Run" gate reads needs the profile's `normalize` pass too. That pass is an admin-only call
    // (`mapping:confirm_binding`) with no Investigator-surface control anywhere on this app (the
    // same gap AXI-2647 recorded) — triggered here as pure infrastructure, never as a stand-in
    // for any Investigator UI action this story owns.
    for (let i = 0; i < 20; i++) {
      const normalize = await provisioner.post(`/api/v1/semantic-profiles/projects/${projectId}/normalize`);
      if (normalize.status === 200 && ((normalize.body?.totals?.filled ?? 0) + (normalize.body?.totals?.created ?? 0) > 0)) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
  });

  // AXI-2815 (A12, ruling 12; FR87-FR91): since the project composes the system profile AND the
  // org's additions profile, a header BOTH claim (here "eosinophils" — the base profile's generic
  // `cell_count` vs. the additions profile's own `cell_count_eosinophils`) links `ambiguous`, never
  // silently picked — `normalize` (test 6's own retry loop, left untouched) is never meant to clear
  // it (§19 fact 3: never guess). The Study page refuses the launch (`data_meaning_to_choose`) and
  // surfaces "Choose the meaning of …" beside the blocked question (`MeaningToChooseLinks`) until a
  // person chooses — the driving cause test 12 was previously reading as a stuck launch gate.
  //
  // PRODUCT-SCOPE GAP, confirmed live — filed as AXI-2820 (a separate developer owns the fix):
  // `chooseMeaningPath()` (lib/project/columnMeaning.ts) hardcodes the ONLY route to
  // `ColumnMeaningModal` as `/project-datasets` — a TEAM-surface route — yet `MeaningToChooseLinks`
  // (the link this very Study page renders) is mounted on two INVESTIGATOR-surface pages
  // (InvestigatorHome, ProjectSapInvestigatorPage). `SurfaceGate expected="team"` (AXI-2322,
  // FR5/FR6) redirects ANY investigator-role session reaching a team route straight back to
  // `/investigator` — reproduced directly, bypassing the link click entirely
  // (`page.goto('/project-datasets?chooseMeaning=<id>')` as the investigator lands back on
  // `/investigator`). So an Investigator can never reach the FR89/FR90 chooser through the UI the
  // product itself offers them — the link is a dead end for exactly the role that sees it. Until
  // AXI-2820 ships, this spec resolves the choice the only way an Investigator identity actually
  // can today: the documented REST contract, `PUT …/column-meanings`, gated by `DatasetLinkGuard`
  // (the same call AXI-2816's `resolveAmbiguousColumns` makes) — never the UI, which is
  // unreachable here.
  const resolveColumnMeaningIfAsked = async (): Promise<void> => {
    // The project-dataset LINK row's own `id` is never the dataset's id (`datasetId` is) — using
    // the link id here would silently read an empty field-mappings list for every dataset and
    // write nothing, with no error anywhere to say so.
    const links = (await (await investigator.get(`/api/v1/projects/${projectId}/datasets`)).body) as Array<{ datasetId: string }>;
    const wanted = new Set(EXTENSION_FIELD_KEYS);
    for (const link of links) {
      const rows = (await (await investigator.get(`/api/v1/projects/${projectId}/datasets/${link.datasetId}/field-mappings`)).body) as Array<{
        sourceField: string;
        status: string;
        candidates?: Array<{ field: string }>;
      }>;
      const ambiguous = rows.filter((r) => r.status === 'ambiguous');
      if (ambiguous.length === 0) continue;

      const choices = ambiguous.map((r) => {
        const candidate = (r.candidates ?? []).find((c) => wanted.has(c.field));
        if (!candidate) {
          throw new Error(`dataset ${link.datasetId}: column "${r.sourceField}" is ambiguous but no candidate matches this preset's own extension fields (${EXTENSION_FIELD_KEYS.join(', ')}) — candidates: ${JSON.stringify(r.candidates)}`);
        }
        return { sourceField: r.sourceField, canonicalField: candidate.field };
      });

      const put = await investigator.put(`/api/v1/projects/${projectId}/datasets/${link.datasetId}/column-meanings`, { choices });
      expect(put.status, `PUT column-meanings for dataset ${link.datasetId}`).toBe(200);
    }
  };

  // Server-confirms the choice landed as the field-mappings contract actually reports it: a
  // `matched` row naming THIS preset's own extension field — never trusting the modal's own
  // optimistic close. (The internal `MappingSource` 'auto' | 'human' distinction — a chosen row is
  // internally `source: 'human'` — is not projected on this endpoint; `status`/`canonicalField` are
  // the only observable contract, so that is what is asserted.)
  const expectColumnMeaningsResolved = async (): Promise<void> => {
    const links = (await (await investigator.get(`/api/v1/projects/${projectId}/datasets`)).body) as Array<{ datasetId: string }>;
    for (const link of links) {
      const rows = (await (await investigator.get(`/api/v1/projects/${projectId}/datasets/${link.datasetId}/field-mappings`)).body) as Array<{ sourceField: string; canonicalField: string | null; status: string }>;
      expect(rows.filter((r) => r.status === 'ambiguous'), `dataset ${link.datasetId} field-mappings`).toEqual([]);
      for (const f of EXTENSION_FIELDS) {
        const row = rows.find((r) => r.sourceField === f.alias);
        if (!row) continue;
        expect(row.status).toBe('matched');
        expect(row.canonicalField).toBe(f.key);
      }
    }
  };

  // Reads the SAME facts `resolveStudyPageState` (axiome-front, studyPageState.ts) reads for
  // state 5 ("Ready to run plan vN"): no open draft, an un-superseded final version, no
  // `ambiguous` field-mapping row left on any linked dataset (ruling 12/FR89, AXI-2815 — the
  // choice this test already made above), and at least one linked dataset whose own ingestion
  // actually finished (`useUploads`/`statusOf`'s `latestIngestion.status === 'ready'` read).
  // Pre-launch there is no run yet, so `runBlocksReady` is trivially false and not read here.
  const readStudyLaunchReadiness = async (): Promise<boolean> => {
    const draft = await investigator.get(`/api/v1/projects/${projectId}/sap-draft`);
    if (draft.status !== 404) return false;

    const saps = (await (await investigator.get(`/api/v1/projects/${projectId}/saps`)).body) as {
      data: Array<{ status: string; supersededBy: string | null }>;
    };
    if (!saps.data.some((v) => v.status === 'final' && v.supersededBy === null)) return false;

    const links = (await (await investigator.get(`/api/v1/projects/${projectId}/datasets`)).body) as Array<{ datasetId: string }>;
    for (const link of links) {
      const rows = (await (await investigator.get(`/api/v1/projects/${projectId}/datasets/${link.datasetId}/field-mappings`)).body) as Array<{ status: string }>;
      if (rows.some((r) => r.status === 'ambiguous')) return false;
    }

    const workspaceDatasets = (await (await investigator.get(`/api/v1/workspaces/${WS}/datasets?limit=1000`)).body) as {
      data: Array<{ id: string; availability: string; latestIngestion?: { status: string } | null }>;
    };
    const byId = new Map(workspaceDatasets.data.map((d) => [d.id, d] as const));
    return links.some((link) => {
      const d = byId.get(link.datasetId);
      return !!d && d.availability !== 'failed' && d.latestIngestion?.status === 'ready';
    });
  };

  test('AXI-2659.7 launch all four from the Study home, wait for all four to finish', async ({ page }) => {
    await signInBrowser(page, invTokens, orgId, projectId);
    await page.goto(`${BASE_URL}/investigator`);
    await expect(page.getByTestId('investigator-home')).toBeVisible({ timeout: 30_000 });
    await resolveColumnMeaningIfAsked();
    await expectColumnMeaningsResolved();

    // Poll the API only — never the page — for launch readiness, then navigate ONCE. Evidence
    // (AXI-2818, run13/run14 traces, preserved with the story report): reload-polling the UI
    // itself, a few dozen hard `page.goto` reloads in a few minutes, wedges the Vite DEV server
    // — one `goto` stops resolving or rejecting at all, even with an explicit per-call timeout,
    // until the test's own teardown force-closes the browser context. The outer 15-minute budget
    // is unchanged; only the way this test waits is.
    await expect.poll(readStudyLaunchReadiness, {
      timeout: 15 * 60_000,
      message: 'launch readiness (plan final, dataset ready, no ambiguous mapping) never reached state 5 over the API',
    }).toBe(true);

    await page.goto(`${BASE_URL}/investigator`, { waitUntil: 'load' });
    await expect(page.getByTestId('study-primary-action')).toHaveText(/Run plan/, { timeout: 60_000 });

    await page.getByTestId('study-primary-action').click();
    await expect(page.getByTestId('study-launch-progress')).toBeVisible({ timeout: 15_000 }).catch(() => {});
    await shot(page, 'launch-all-clicked');

    const saps = (await (await investigator.get(`/api/v1/projects/${projectId}/saps`)).body) as {
      data: Array<{ id: string; sapVersionId: string; status: string; supersededBy: string | null }>;
    };
    const current = saps.data.find((v) => v.status === 'final' && v.supersededBy === null);
    if (!current) throw new Error('no current final SAP version found after launch');

    // Same pattern as the readiness wait above: poll the verdicts endpoint the Study page itself
    // reads (`questionVerdictLine` renders a verdict span only once a question's `state` leaves
    // `not_launched` and its `verdict` leaves `pending`), then navigate once to confirm the UI
    // shows the same four.
    await expect.poll(async () => {
      const verdicts = (await (await investigator.get(
        `/api/v1/projects/${projectId}/saps/${current.id}/versions/${current.sapVersionId}/verdicts`,
      )).body) as { questions: Array<{ state: string; verdict: string }> };
      return verdicts.questions.filter((q) => q.state !== 'not_launched' && q.verdict !== 'pending').length;
    }, { timeout: 15 * 60_000, message: 'not all four questions produced a verdict in time' }).toBeGreaterThanOrEqual(4);

    await page.goto(`${BASE_URL}/investigator`, { waitUntil: 'load' });
    // AXI-2818 live finding (test-authoring fix, not a product one): once every question has
    // left `not_launched`, the page renders the "Results" card grid (`StudyResultCard.tsx`), not
    // the pre-launch questions table — its own verdict span is `study-result-verdict`
    // (per-card, no question-id suffix), never `study-question-verdict-<id>` (that testid belongs
    // to the pre-launch table row and was never going to appear here). The page's own data fetch
    // (not just the document load event) is what populates it — `waitUntil: 'load'` only
    // guarantees the shell has painted, still a spinner at that point — so wait for the FIRST
    // card's verdict span before reading all of them.
    await expect(page.getByTestId('study-result-verdict').first()).toBeVisible({ timeout: 30_000 });
    const verdictTexts = await page.getByTestId('study-result-verdict').allInnerTexts();
    expect(verdictTexts.length).toBeGreaterThanOrEqual(4);
    await shot(page, 'all-four-finished-on-study-home');
  });

  // AXI-2818: re-resolve the current final SAP version + its verdicts fresh (tests must not
  // depend on another test's local `const current`). Returns the one question matching `key`.
  async function questionVerdict(key: string): Promise<{ state: string; verdict: string; governedRunId: string | null }> {
    const saps = (await (await investigator.get(`/api/v1/projects/${projectId}/saps`)).body) as {
      data: Array<{ id: string; sapVersionId: string; status: string; supersededBy: string | null }>;
    };
    const current = saps.data.find((v) => v.status === 'final' && v.supersededBy === null);
    if (!current) throw new Error('no current final SAP version found');
    const verdicts = (await (await investigator.get(
      `/api/v1/projects/${projectId}/saps/${current.id}/versions/${current.sapVersionId}/verdicts`,
    )).body) as { questions: Array<{ position: number; state: string; verdict: string; governedRunId: string | null }> };
    const positionByKey: Record<string, number> = { Q1: 1, Q2: 2, Q3: 3, Q4: 4 };
    const q = verdicts.questions.find((x) => x.position === positionByKey[key]);
    if (!q) throw new Error(`no verdict entry at position ${positionByKey[key]} (${key})`);
    return q;
  }

  // Normal path: Q4's run genuinely finished and carries its correlation-matrix result —
  // asserted independently of the verdict field, which is the known-defect surface below.
  test('AXI-2659.7b Q4 finished with its matrix result present', async () => {
    const q4 = await questionVerdict('Q4');
    expect(q4.state, JSON.stringify(q4)).toBe('finished');
    expect(q4.governedRunId, JSON.stringify(q4)).toBeTruthy();
    const resultPage = (await (await investigator.get(
      `/api/v1/projects/${projectId}/runs/${q4.governedRunId}/result-page`,
    )).body) as { state: string; results: Array<{ operationId: string; rows: unknown[] }> };
    expect(resultPage.state).toBe('ready');
    const matrix = resultPage.results.find((r) => r.operationId === 'stats.correlation_matrix');
    expect(matrix, JSON.stringify(resultPage.results.map((r) => r.operationId))).toBeTruthy();
    expect((matrix?.rows ?? []).length).toBeGreaterThan(0);
  });

  // Known-defect path: Q4 is a multi-cell (7 reference × 6 variable) correlation matrix, so
  // `runBoundCellOf` (question-run-cell.ts) only binds a cell for an exact 1×1 spec and returns
  // null — the verdict reader then reports `failed_to_run` for a run that is genuinely
  // `state: 'finished'` with real computed data (see AXI-2659.7b above). Filed as AXI-2825 under
  // AXI-2733. Asserts the CORRECT behaviour (a finished, data-bearing run is never reported
  // failed_to_run), so this flips red the moment AXI-2825 is fixed.
  test('AXI-2659.7c Q4 SAP verdict (known defect AXI-2825)', async () => {
    test.fail(true, 'Known defect AXI-2825: a multi-cell exploratory correlation question has ' +
      'no single bound cell, so the verdict reader reports failed_to_run for a finished run with real data.');
    const q4 = await questionVerdict('Q4');
    expect(q4.verdict, JSON.stringify(q4)).not.toBe('failed_to_run');
  });

  // AXI-2818: a per-question chart check that opens the result page and pages through every
  // evidence looking for a resolved chart. Extracted so both the normal path (Q2-Q4) and the
  // known-defect path (Q1, AXI-2826) share the exact same walk and can never silently diverge.
  async function openResultAndFindChart(page: Page, q: QuestionPlan): Promise<{ found: boolean; total: number }> {
    await signInBrowser(page, invTokens, orgId, projectId);
    await page.goto(`${BASE_URL}/investigator`);
    await expect(page.getByTestId('study-results')).toBeVisible({ timeout: 30_000 });
    // AXI-2818 live finding (test-authoring fix, not a product one): the question TEXT itself
    // (`StudyResultCard.tsx`'s plain `<p>`) is never a link — the real "Open full result"
    // affordance is each card's own `study-result-open` testid (`<Link>`/`<button>`, async-
    // resolving the latest run id via `openStudyResult`). Scope to the card by its text first
    // (cards carry no per-question testid suffix), then click ITS open control.
    const card = page.locator('[data-testid="study-result-card"]').filter({ hasText: q.text });
    await expect(card.first()).toBeVisible({ timeout: 20_000 });
    const openLink = card.first().getByTestId('study-result-open');
    await expect(openLink).toBeVisible({ timeout: 20_000 });
    await openLink.click();
    await expect(page).toHaveURL(new RegExp(`/investigator/projects/${projectId}/runs/`), { timeout: 30_000 });
    // AXI-2818 live finding (test-authoring fix, not a product one): this spec always signs in
    // as Investigator, whose result page renders the EVIDENCE-LED layout
    // (`ResultEvidenceSection.tsx`'s `RunEvidenceChart`/`SpecEvidenceCharts`), never the team
    // `ResultTabs`/`ResultFigureCard` path — so a chart lives under `rp-evidence-chart`, never
    // `rp-chart`/`rp-figure` (those belong to the non-evidence-led team page, which this spec
    // never reaches). `chartEvidencesFirst` only reorders a MIX of chart and non-chart
    // evidences — a question whose first evidence(s) are table/note-only (as for Q1: evidence
    // 1 of 2 is a plain statistical table) still carries its chart on a LATER evidence page.
    // Page through every evidence (what a user does via Previous/Next) until a real, resolved
    // chart is found.
    await expect(page.getByTestId('rp-evidence-count')).toBeVisible({ timeout: 30_000 });
    const total = Number((await page.getByTestId('rp-evidence-count').innerText()).match(/of (\d+)/)?.[1] ?? '1');
    let found = false;
    for (let i = 0; i < total; i++) {
      // AXI-2818 live finding (test-authoring fix, not a product one): a `run_table`/`qc_verdict`
      // evidence (e.g. "Dunn's post-hoc test") gates its ENTIRE body — the chart included — behind
      // its own unrelated statistical-table/QC snapshot fetch (`useEvidenceSnapshots`), which
      // re-fires on every page change and briefly renders a bare "Loading…" in place of
      // `rp-evidence-chart` altogether. An instantaneous check right after the `Next` click races
      // that and reads the chart as simply absent. Wait for that outer settle first.
      await expect(page.getByTestId('rp-evidence')).not.toContainText('Loading…', { timeout: 20_000 });
      const chart = page.getByTestId('rp-evidence-chart').first();
      if (await chart.isVisible().catch(() => false) && (await chart.getByTestId('rp-evidence-chart-missing').count()) === 0) {
        found = true;
        await shot(page, `${q.key}-result-chart`);
        break;
      }
      if (i < total - 1) await page.getByTestId('rp-evidence-next').click();
    }
    return { found, total };
  }

  // Normal path: Q3, Q4 are expected to carry a resolved chart on some evidence page.
  for (const q of QUESTIONS.filter((x) => x.key !== 'Q1' && x.key !== 'Q2')) {
    test(`AXI-2659.8 ${q.key} result page renders a real chart`, async ({ page }) => {
      const { found, total } = await openResultAndFindChart(page, q);
      expect(found, `${q.key}: no evidence page (of ${total}) rendered a resolved chart`).toBe(true);
    });
  }

  // Known-defect path: Q1's two evidences (Kruskal-Wallis, Dunn) both carry `hasChart: true` at
  // the result level but are auto-minted with `citationContext: null`, which misroutes them onto
  // `SpecEvidenceCharts` — a pipeline that never supplies `params.__referentSample`, so
  // `buildGroupComparison` always returns an empty figure and `drawnOnly` hides the panel
  // entirely. Filed as AXI-2826 under AXI-2733. Asserts the CORRECT behaviour (a chart resolves),
  // so this test flips red the moment AXI-2826 is fixed — that's the signal to drop the
  // annotation and fold Q1 back into the loop above.
  test('AXI-2659.8 Q1 result page renders a real chart', async ({ page }) => {
    test.fail(true, 'Known defect AXI-2826: Q1 evidences carry no citationContext, so they always ' +
      'misroute to SpecEvidenceCharts (no __referentSample) and render no chart on either page.');
    const q1 = QUESTIONS.find((x) => x.key === 'Q1');
    if (!q1) throw new Error('Q1 missing from QUESTIONS');
    const { found, total } = await openResultAndFindChart(page, q1);
    expect(found, `Q1: no evidence page (of ${total}) rendered a resolved chart`).toBe(true);
  });

  // Known-defect path (AXI-2818 round, confirmed same root as AXI-2826): once AXI-2824's
  // cross-project dedup collision is fixed, Q2 genuinely computes (StepSucceeded, not reused) —
  // but its own two evidences (Kruskal-Wallis, Dunn) are ALSO auto-minted with
  // `citationContext: null` (confirmed via GET /view-analyses/:id/evidences on a live run:
  // both `currentVersion.citationContext` are `null`), so `evidenceRunId()`
  // (axiome-front/src/lib/resultPage/resultEvidence.ts:44-46) returns `null`,
  // `resolveEvidenceResult` (evidenceRunMatch.ts:22-27) can't match either evidence to its
  // producing run, and `EvidenceCharts` (ResultEvidenceSection.tsx:185-187) falls through to
  // `SpecEvidenceCharts`, which never supplies `params.__referentSample` and renders nothing.
  // Same mechanism as Q1, just never reached before because every prior round hit the AXI-2824
  // collision first. Filed under AXI-2826 (not a new ticket). Flips red the moment AXI-2826 is
  // fixed — that's the signal to drop the annotation and fold Q2 back into the loop above.
  test('AXI-2659.8 Q2 result page renders a real chart', async ({ page }) => {
    test.fail(true, 'Known defect AXI-2826: Q2 evidences also carry no citationContext (same ' +
      'auto-minting path as Q1), so they too misroute to SpecEvidenceCharts and render no chart.');
    const q2 = QUESTIONS.find((x) => x.key === 'Q2');
    if (!q2) throw new Error('Q2 missing from QUESTIONS');
    const { found, total } = await openResultAndFindChart(page, q2);
    expect(found, `Q2: no evidence page (of ${total}) rendered a resolved chart`).toBe(true);
  });

  test('AXI-2659.9 the Study home shows all four images; each opens its own result; reload keeps all four', async ({ page }) => {
    await signInBrowser(page, invTokens, orgId, projectId);
    await page.goto(`${BASE_URL}/investigator`);
    await expect(page.getByTestId('study-results')).toBeVisible({ timeout: 30_000 });
    for (const q of QUESTIONS) await expect(page.getByText(q.text)).toBeVisible({ timeout: 15_000 });
    await shot(page, 'study-home-four-images-before-reload');

    await page.reload();
    await expect(page.getByTestId('study-results')).toBeVisible({ timeout: 30_000 });
    for (const q of QUESTIONS) await expect(page.getByText(q.text)).toBeVisible({ timeout: 15_000 });
    await shot(page, 'study-home-four-images-after-reload');
  });
});
