import { expect, request as apiRequest, test, type Page } from '@playwright/test';
import { apiUrl } from '../../config/env';
import { PrivateProjectsWorld, access, type Actor } from '../AXI-2265/private-projects-fixtures';
import { silenceTours } from '../AXI-1904/harness/tours';
import { gotoSettled } from '../AXI-2308/harness/new-analysis';
import { PresetShowcaseStub, T1_METHOD_NAME } from './harness/preset-showcase-stub';

/**
 * AXI-2607 (epic AXI-2599 — FR44-FR47, AC25/AC26): preset built through the screens, headless,
 * and a read-only showcase. Scenarios: `axiome-docs/manual-e2e/AXI-2598-Investigator-Handover.md`
 * § AXI-2607.
 *
 * ADR-002 RESCOPING (dated note in the AXI-2599 epic doc, 2026-12-01): FR44-FR47 were written
 * before the SAP run-model removal (AXI-2630/2631 — one question = one ordinary analysis, the
 * data spec IS the semantic profile, finalise = publish). This spec exercises the CURRENT plan
 * screens: protocol first, the Add-a-question modal, the Plan-a-question page and the Variables
 * card, against a SMALL REPRESENTATIVE SUBSET of the MAG4 handover preset
 * (`axiome-e2e-testing/fixtures/handover/mag4-preset.json`) — one grouping field, one continuous
 * field, one primary question shaped like the preset's Q2 (pancreatic involvement vs a
 * microbiota marker) — rather than the full 15-field/4-question preset, whose Q1 (13-slot
 * binding) is disproportionate to this story's scope. Deliverable (a)'s "equals the API-built
 * one" is checked structurally (fields/questions/template id/bindings-by-role), not against a
 * literal copy of every preset parameter: the current screens do not expose a per-question alpha
 * (`planQuestionModel.ts` — α is plan-wide, read from the primary question or defaulted; not an
 * editable control on this page today), so the α comparison is DEFERRED, named here rather than
 * silently dropped.
 *
 * SECURITY (standing rule): every project below is a throwaway, newly created workspace project;
 * none is ever bound to a real dataset or run (`planTiming` stays `before_data`; `GET …/datasets`
 * is stubbed empty).
 *
 * E2E CONTRACT — sign-in, the workspace, the project, membership and the INVESTIGATOR role's
 * permissions are REAL (demo gateway). The SAP/protocol/opening-templates routes are an in-memory
 * DOUBLE (`harness/preset-showcase-stub.ts`, composed from the AXI-2567 story stubs plus the
 * protocol + question-stub endpoints neither needed alone) because no running stack serves the
 * migrated v2-plan/protocol/opening-templates backend over the shared demo DB. AUTHORED AND RUN
 * against this double this pass (see the story report for the headless run); real agreement with
 * the organization-service backend is OWED AT W5, same as its sibling AXI-2567 specs.
 */

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial', timeout: 240_000 });

const INVESTIGATOR_ROLE_ID = '00000000-0000-0000-0000-000000000105';
const PASSWORD = 'AXI2607-e2e-pw!';

const POPULATION = 'Adults with biopsy-confirmed pancreatitis, 18-80 years';
const TITLE = 'MAG4 handover showcase (AXI-2607 subset)';
const OBJECTIVE = 'Does pancreatic involvement differ by the microbiota marker level?';
const QUESTION_TEXT = 'Does pancreatic involvement differ by the microbiota marker level?';
const GROUP_FIELD = { name: 'atteinte_pancreatique', label: 'Pancreatic involvement', levels: 'Yes, No' };
const OUTCOME_FIELD = { name: 'microbiote_igg4_ent_059', label: 'Microbiota marker (IgG4 Ent 059)' };

interface Person extends Actor { email: string; accessToken: string }

let world: PrivateProjectsWorld;
let investigator: Person;
let projectOwner: Actor;

async function person(label: string, workspaceId: string): Promise<Person> {
  const email = `axi2607-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@axiome.local`;
  const bootstrap = await apiRequest.newContext();
  const registered = await bootstrap.post(apiUrl('/api/v1/auth/register'), { data: { email, password: PASSWORD, firstName: 'AXI2607', lastName: label } });
  expect(registered.ok(), `register ${label}: ${registered.status()}`).toBe(true);
  const login = await bootstrap.post(apiUrl('/api/v1/auth/login'), { data: { email, password: PASSWORD } });
  expect(login.ok(), `login ${label}: ${login.status()}`).toBe(true);
  const { accessToken } = await login.json();
  await bootstrap.dispose();
  const api = await apiRequest.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${accessToken}`, 'X-Workspace-Id': workspaceId } });
  const me = await (await api.get(apiUrl('/api/v1/auth/me'))).json();
  return { email, accessToken, userId: me.id, api };
}

async function newProject(label: string): Promise<string> {
  const res = await projectOwner.api.post(apiUrl('/api/v1/projects'), { data: { name: `E2E AXI-2607 ${label} ${Date.now()}`, workspaceId: world.workspaceId } });
  expect(res.status(), await res.text()).toBe(201);
  const id = (await res.json()).id;
  const grant = await access.grant(projectOwner, id, investigator.userId);
  expect(grant.status(), await grant.text()).toBeLessThan(300);
  return id;
}

async function openSap(page: Page, stub: PresetShowcaseStub, projectId: string): Promise<void> {
  await stub.install(page);
  await page.addInitScript(([org, ws, p]) => {
    localStorage.setItem('axiome-top-org', org);
    localStorage.setItem('axiome-active-workspace', ws);
    localStorage.setItem('axiome-active-project', p);
  }, [world.orgId, world.workspaceId, projectId] as const);
  await gotoSettled(page, '/login');
  await page.locator('input[type="email"]').fill(investigator.email);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/investigator$/, { timeout: 30_000 });
  await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
  await expect(page.getByTestId('project-sap-page')).toBeVisible({ timeout: 30_000 });
}

async function writeProtocol(page: Page, projectId: string): Promise<void> {
  await page.getByTestId('sap-protocol-link').click();
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/study/protocol$`));
  await page.getByTestId('protocol-title').fill(TITLE);
  await page.getByTestId('protocol-objective').fill(OBJECTIVE);
  await page.getByTestId('protocol-study-population').fill(POPULATION);
  await expect(page.getByTestId('protocol-save')).toBeEnabled();
  await page.getByTestId('protocol-save').click();
  await expect(page.getByTestId('protocol-unsaved')).toHaveCount(0);
}

/** Adds the one question as a stub via the modal, then opens its Plan-a-question page. */
async function addQuestionAndOpenPlan(page: Page, projectId: string): Promise<void> {
  await page.getByTestId('sap-plan-add-primary-question').click();
  await expect(page.getByTestId('sap-add-question-modal')).toBeVisible();
  await page.getByTestId('sap-add-question-text').fill(QUESTION_TEXT);
  await page.getByTestId('sap-add-question-role-primary').click();
  await page.getByTestId('sap-add-question-define').click();
  await expect(page.getByTestId('plan-question-page')).toBeVisible({ timeout: 15_000 });
}

/** Declares the two variables via the Variables card's manual field editor and saves. */
async function declareVariables(page: Page, projectId: string): Promise<void> {
  await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
  const details = page.getByTestId('sap-variables-manual-editor');
  if (await details.count() > 0) {
    const isOpen = await details.evaluate((el) => (el as HTMLDetailsElement).open);
    if (!isOpen) await details.locator('summary').click();
  }
  await page.getByTestId('sap-spec-add-field').click();
  let i = (await page.getByTestId(/^sap-spec-field-\d+$/).count()) - 1;
  await page.getByTestId(`sap-spec-field-${i}-name`).fill(GROUP_FIELD.name);
  await page.getByTestId(`sap-spec-field-${i}-label`).fill(GROUP_FIELD.label);
  await page.getByTestId(`sap-spec-field-${i}-role`).selectOption('grouping_two_levels');
  await page.getByTestId(`sap-spec-field-${i}-levels`).fill(GROUP_FIELD.levels);

  await page.getByTestId('sap-spec-add-field').click();
  i = (await page.getByTestId(/^sap-spec-field-\d+$/).count()) - 1;
  await page.getByTestId(`sap-spec-field-${i}-name`).fill(OUTCOME_FIELD.name);
  await page.getByTestId(`sap-spec-field-${i}-label`).fill(OUTCOME_FIELD.label);
  // 'continuous' is the default role — nothing to select.

  await page.getByTestId('sap-spec-save').click();
  await expect(page.getByTestId(`sap-spec-field-${i}-name`)).toHaveValue(OUTCOME_FIELD.name);
}

/** Reopens the question's Plan-a-question page, chooses T1, binds both slots and saves. */
async function planTheQuestion(page: Page, projectId: string): Promise<void> {
  await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
  await page.getByTestId(/^sap-plan-questions-row-/).first().click();
  await expect(page.getByTestId('plan-question-page')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('pq-workflow-card-T1').click();
  await expect(page.getByTestId('pq-workflow-chosen')).toContainText(T1_METHOD_NAME);

  const groupChip = page.getByTestId(/^pq-chip-groupingColumn-/);
  await groupChip.click();
  await expect(groupChip).toHaveAttribute('data-selected', 'true');
  const outcomeChip = page.getByTestId(/^pq-chip-outcome-/);
  await outcomeChip.click();
  await expect(outcomeChip).toHaveAttribute('data-selected', 'true');

  await expect(page.getByTestId('pq-save')).toBeEnabled();
  await page.getByTestId('pq-save').click();
  await expect(page.getByTestId('pq-status')).toHaveText('Complete', { timeout: 15_000 });
}

async function finalise(page: Page, projectId: string): Promise<void> {
  await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
  await expect(page.getByTestId('sap-finalise-open')).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId('sap-finalise-open').click();
  await expect(page.getByTestId('sap-finalise-dialog')).toBeVisible();
  await page.getByTestId('sap-finalise-reason').fill('AXI-2607 showcase finalisation');
  await page.getByTestId('sap-finalise-confirm').click();
  await expect(page.getByTestId('sap-finalise-dialog')).toHaveCount(0, { timeout: 15_000 });
}

test.beforeAll(async () => {
  world = await PrivateProjectsWorld.create();
  investigator = await person('investigator', world.workspaceId);
  await world.addMember(investigator, { roleId: INVESTIGATOR_ROLE_ID });
  projectOwner = await world.actor('owner');
  await world.addMember(projectOwner, 'editor');
  await world.leaveWorkspace();
  await silenceTours(investigator.accessToken);
});

test.afterAll(async () => {
  await investigator?.api.dispose();
  await world?.dispose();
});

test.describe('AXI-2607 preset built through the screens @SI-031 @SI-066 @SI-030', () => {
  let projectId: string;
  let stub: PresetShowcaseStub;

  test.beforeAll(async () => {
    projectId = await newProject('showcase');
    stub = new PresetShowcaseStub(projectId, investigator.userId);
  });

  test('FR44 — AXI-2607.1: protocol-first — no plan until the protocol is saved', async ({ page }) => {
    await openSap(page, stub, projectId);
    await expect(page.getByTestId('sap-empty-state')).toContainText('Save the protocol first');
    await expect(page.getByTestId('sap-plan-add-primary-question')).toHaveCount(0);
    await writeProtocol(page, projectId);
    await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
    await expect(page.getByTestId('sap-empty-state')).toHaveCount(0);
    await expect(page.getByTestId('sap-plan-add-primary-question')).toBeVisible();
  });

  test('FR44-FR45 — AXI-2607.2: build the preset subset through the screens (question, variables, workflow, bindings)', async ({ page }) => {
    await openSap(page, stub, projectId);
    await addQuestionAndOpenPlan(page, projectId);
    await expect(page.getByTestId('pq-no-variables')).toBeVisible();
    await declareVariables(page, projectId);
    await planTheQuestion(page, projectId);
  });

  test('FR44 — AXI-2607.3: finalise, then compare the finalised plan to an equivalent API-built one', async ({ page }) => {
    await finalise(page, projectId);
    const uiBuilt = stub.lastFinal();
    expect(uiBuilt).not.toBeNull();

    // "The API-built one" (AXI-2601's provisioning route): seeded directly on a sibling stub,
    // never through the screens — the equivalence this story owes.
    const apiStub = new PresetShowcaseStub(`${projectId}-api-twin`, investigator.userId);
    (apiStub as any).startDraft();
    const draft = (apiStub as any).draft;
    draft.title = TITLE; draft.questionText = OBJECTIVE; draft.plan.studyPopulation = POPULATION;
    const groupId = 'api-field-1'; const outcomeId = 'api-field-2';
    draft.plan.dataSpecification = {
      fields: [
        { fieldId: groupId, name: GROUP_FIELD.name, label: GROUP_FIELD.label, semanticRole: 'grouping_two_levels', levels: ['Yes', 'No'], required: true },
        { fieldId: outcomeId, name: OUTCOME_FIELD.name, label: OUTCOME_FIELD.label, semanticRole: 'continuous', required: true },
      ],
    };
    draft.plan.questions = [{
      questionId: 'api-q-1', position: 1, role: 'primary', text: QUESTION_TEXT,
      estimand: { population: null, variable: null, intercurrentEvents: 'Not applicable', populationSummary: null, treatmentComparison: null },
      template: { templateId: 'T1', templateVersion: '0.4' },
      bindings: [{ slot: 'groupingColumn', field: groupId }, { slot: 'outcome', field: outcomeId }],
      parameters: { alpha: 0.05, sidedness: 'two_sided' }, decisionCriterion: { kind: 'p_at_or_below_alpha' }, sensitivityAnalyses: [],
    }];
    const apiBuilt = (apiStub as any).finalise();

    // Same fields (name/label/role/levels), same question shape (role/template/bindings-by-role).
    const fieldsOf = (v: any) => v.plan.dataSpecification.fields
      .map((f: any) => ({ name: f.name, label: f.label, semanticRole: f.semanticRole, levels: f.levels ?? null }))
      .sort((a: any, b: any) => a.name.localeCompare(b.name));
    expect(fieldsOf(uiBuilt)).toEqual(fieldsOf(apiBuilt));

    const nameOf = (v: any) => new Map(v.plan.dataSpecification.fields.map((f: any) => [f.fieldId, f.name]));
    const questionsOf = (v: any) => v.plan.questions.map((q: any) => ({
      role: q.role, text: q.text, templateId: q.template.templateId, templateVersion: q.template.templateVersion,
      decisionCriterionKind: q.decisionCriterion.kind,
      bindingsByRole: q.bindings.map((b: any) => ({ slot: b.slot, field: nameOf(v).get(b.field) })).sort((a: any, b: any) => a.slot.localeCompare(b.slot)),
    }));
    expect(questionsOf(uiBuilt)).toEqual(questionsOf(apiBuilt));
  });

  test('FR46, AC25 — AXI-2607.4: the finalised plan page is fully read only and shows every declared field and question', async ({ page }) => {
    await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
    await expect(page.getByTestId('sap-draft')).toHaveCount(0);
    await expect(page.getByTestId('sap-spec-add-field')).toHaveCount(0);
    await expect(page.getByTestId(/^sap-variable-.*-remove$/)).toHaveCount(0);

    // Fields: the finalised plan's own Variables card, read only (no draft to edit into).
    const table = page.getByTestId('sap-variables-table');
    await expect(table).toContainText(GROUP_FIELD.label);
    await expect(table).toContainText('Grouping (2 levels)');
    await expect(table).toContainText('Yes, No');
    await expect(table).toContainText(OUTCOME_FIELD.label);
    await expect(table).toContainText('Continuous');
    for (const row of await page.getByTestId(/^sap-variable-.*-type$/).all()) await expect(row).toBeDisabled();
    for (const row of await page.getByTestId(/^sap-variable-.*-unit$/).all()) await expect(row).toBeDisabled();

    // Questions: role, method (FR46's server-named method, never a raw template id), bound
    // fields and decision criterion, under `ProjectSapFinalVersion testId="sap-final"`.
    const questionRow = page.getByTestId(/^sap-final-spec-questions-Q1$/).first();
    await expect(questionRow).toContainText('primary');
    await expect(questionRow).toContainText(T1_METHOD_NAME);
    await expect(questionRow).toContainText(GROUP_FIELD.name);
    await expect(questionRow).toContainText(OUTCOME_FIELD.name);
    await expect(page.getByTestId(/^sap-final-spec-questions-Q1-criterion$/)).toContainText('0.05');
    // No edit affordance anywhere in the question row (no "Write plan" link, no remove button).
    await expect(page.getByTestId(/^sap-final-spec-questions-Q1-(plan|remove)$/)).toHaveCount(0);
  });

  test('FR46, AC25 — AXI-2607.5: the dedicated version-detail page shows protocol, population, fields and questions, also read only', async ({ page }) => {
    await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
    await page.getByTestId('sap-versions-link').click();
    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/sap/versions$`));
    await page.getByTestId('sap-versions-view-1').click();
    await expect(page.getByTestId('sap-version-detail-page')).toBeVisible();

    // The version page (unlike the main plan page) carries population AND fields itself
    // (`ProjectSapVersionDetail` passes neither `hidePopulation` nor `hideSpecFields`) — the one
    // place the FR46 facts (protocol/population/fields/questions) are all on one screen.
    await expect(page.getByTestId('sap-version-detail-title')).toContainText(TITLE);
    await expect(page.getByTestId('sap-version-detail-spec-population')).toHaveText(POPULATION);
    const fields = page.getByTestId('sap-version-detail-spec-fields');
    await expect(fields).toContainText(GROUP_FIELD.label);
    await expect(fields).toContainText('Grouping (2 levels)');
    await expect(fields).toContainText('Yes, No');
    await expect(fields).toContainText(OUTCOME_FIELD.label);
    await expect(fields).toContainText('Continuous');

    const questionRow = page.getByTestId(/^sap-version-detail-spec-questions-Q1$/).first();
    await expect(questionRow).toContainText(T1_METHOD_NAME);
    await expect(questionRow).toContainText(GROUP_FIELD.name);
    await expect(questionRow).toContainText(OUTCOME_FIELD.name);
    await expect(page.getByTestId(/^sap-version-detail-spec-questions-Q1-criterion$/)).toContainText('0.05');
    // No edit control on this page at all (the page component takes no `canEdit` — nothing to
    // disable), confirmed by the absence of every editor-only control from the draft editor.
    await expect(page.getByTestId('sap-spec-add-field')).toHaveCount(0);
    await expect(page.getByTestId(/-remove$/)).toHaveCount(0);
  });

  test('FR47 — AXI-2607.6: one click from the Study page to the plan, and back', async ({ page }) => {
    await gotoSettled(page, `/investigator/projects/${projectId}`);
    const toPlan = page.getByTestId('study-view-plan-link');
    await expect(toPlan).toBeVisible();
    await toPlan.click();
    await expect(page.getByTestId('project-sap-page')).toBeVisible({ timeout: 15_000 });
    const toStudy = page.getByTestId('sap-back-to-study');
    await expect(toStudy).toBeVisible();
    await toStudy.click();
    await expect(page).toHaveURL(new RegExp(`/investigator/projects/${projectId}$`));
  });
});

test.describe('AXI-2607 an unplanned question blocks finalise @SI-031 @SI-066', () => {
  test('FR44 — AXI-2607.7: a second question left as a stub keeps Finalise disabled', async ({ page }) => {
    const projectId = await newProject('blocked');
    const stub = new PresetShowcaseStub(projectId, investigator.userId);
    await openSap(page, stub, projectId);
    await writeProtocol(page, projectId);
    await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
    await addQuestionAndOpenPlan(page, projectId);
    await declareVariables(page, projectId);
    await planTheQuestion(page, projectId);

    await gotoSettled(page, `/investigator/projects/${projectId}/sap`);
    await page.getByTestId('sap-plan-add-question').click();
    await expect(page.getByTestId('sap-add-question-modal')).toBeVisible();
    await page.getByTestId('sap-add-question-text').fill('An exploratory question, never planned');
    await page.getByTestId('sap-add-question-role-exploratory').click();
    await page.getByTestId('sap-add-question-submit').click();
    await expect(page.getByTestId('sap-add-question-modal')).toHaveCount(0);

    await expect(page.getByTestId('sap-finalise-open')).toBeDisabled();
    await expect(page.getByTestId('sap-finalise-hint')).toContainText(/left/);
  });
});
