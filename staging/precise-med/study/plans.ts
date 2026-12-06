/**
 * AXI-2904 (FR19-FR21, EC1). The main study project and the centre-comparison project (item 5,
 * FR21) — protocol, questions, variables and finalise. The MAG4 split (FR19): **lead** creates the
 * project, declares variables and reads the contract; **investigator** authors and plans the SAP.
 * EC1 is enforced here: `finalise` reads `planTiming` straight off the finalise response and stops
 * the run (never proceeds on that project) the instant it is not `before_data` — this call always
 * happens before any dataset is linked (FR20 orders `finalise` ahead of `addData`), so a reading of
 * `after_data` can only mean a prior run on this project already linked data.
 *
 * Routes (verified on `axiome-back` 2026-12-06):
 *  - `POST /api/v1/projects` (lead) — `apps/gateway/src/proxy/projects.controller.ts`, same shape
 *    MAG4's `createProject` uses (`tests/AXI-2630/reproduction/procedure.ts:97-106`).
 *  - `PUT /api/v1/projects/:p/study/protocol` (investigator).
 *  - `POST /api/v1/projects/:p/saps/draft`, `POST .../draft/question-stubs` (investigator).
 *  - `POST /api/v1/semantic-profiles/projects/:p/variables/additions-profile` (lead) —
 *    `apps/gateway/src/proxy/semantic-profiles.controller.ts:518` (AXI-2816/AXI-2811: the retired
 *    `.../extensions` route, 410 since AXI-2811, is never called — see `stopIfRetired`, EC13).
 *  - `GET /api/v1/projects/:p/semantic-contract` (investigator).
 *  - `PUT /api/v1/projects/:p/saps/:s/draft` (investigator, title + study population + the WHOLE
 *    `dataSpecification`; the response's spec fields carry the server-minted `fieldId`s).
 *  - `GET /api/v1/projects/:p/sap-templates` (investigator: the `{templateId, templateVersion}` pins
 *    and each served slot), `PUT .../draft/questions/:q` (investigator, per question, the full
 *    `SapQuestionInputV2` — round 3, see `variables.ts:questionBody`).
 *  - `GET /api/v1/projects/:p/saps/:s/draft/completeness`,
 *    `POST /api/v1/projects/:p/saps/:s/draft/finalise` (investigator) — the finalise response's
 *    `planTiming` is `apps/organization-service/src/sap-decision/plan-timing/plan-timing.ts:17`'s
 *    output, reflecting "no ready, linked ingestion completed before finalise" = `before_data`.
 */
import { stopBlocked, stopIfRetired, stopMismatch } from './errors';
import type { OpeningTemplateId, QuestionStub } from './questions';
import type { Caller } from './types';
import { assertLiveConfigVersion, projectVariableChangesOf, questionBody, specificationBody, STUDY_VARIABLES, variableNamed, type StudyVariable, type TemplatePin } from './variables';

export interface PlanProject {
  projectId: string;
  sapId: string;
  sapVersionId: string;
  revision: number;
  questionIdByKey: Map<string, string>;
  /** Study variable name → the server-minted spec `fieldId` (filled by `saveSpecification`, read by `planQuestion`). */
  fieldIdByName: Map<string, string>;
  planTiming: string;
}

export async function createProject(caller: Caller, workspaceId: string, name: string, semanticProfileIds: string[]): Promise<string> {
  const res = await caller.post<{ id: string }>('lead', '/api/v1/projects', { name, workspaceId, semanticProfileIds });
  if (res.status !== 201 || !res.body?.id) throw stopMismatch('project', `POST /projects expected 201 with an id, got ${res.status}`);
  return res.body.id;
}

export async function saveProtocol(caller: Caller, projectId: string, protocol: { title: string; objective: string; studyPopulation: string }): Promise<void> {
  const body = { ...protocol, text: protocol.objective };
  const res = await caller.put<{ title: string }>('investigator', `/api/v1/projects/${projectId}/study/protocol`, body);
  if (res.status !== 200 || res.body?.title !== protocol.title) throw stopMismatch('protocol', `PUT .../study/protocol expected 200 and the saved title, got ${res.status}`);
}

async function openDraft(caller: Caller, projectId: string): Promise<{ sapId: string; revision: number }> {
  const res = await caller.post<{ sapId: string; revision: number }>('investigator', `/api/v1/projects/${projectId}/saps/draft`, { planSchemaVersion: 2 });
  if (res.status !== 201 || !res.body?.sapId) throw stopMismatch('sap draft', `POST .../saps/draft expected 201 with a sapId, got ${res.status}`);
  return { sapId: res.body.sapId, revision: res.body.revision };
}

async function addQuestionStub(caller: Caller, projectId: string, sapId: string, revision: number, q: QuestionStub): Promise<{ id: string; revision: number }> {
  const path = `/api/v1/projects/${projectId}/saps/${sapId}/draft/question-stubs`;
  const body = { basedOnRevision: revision, question: { text: q.text, role: q.role } };
  const res = await caller.post<{ addedQuestionId: string; revision: number }>('investigator', path, body);
  if (res.status !== 201 || !res.body?.addedQuestionId) throw stopMismatch(`question ${q.key}`, `POST .../question-stubs expected 201, got ${res.status}`);
  return { id: res.body.addedQuestionId, revision: res.body.revision };
}

/** Steps 1-3: create the project, save the protocol, add every question as text+role (FR20/FR21). */
export async function createProjectAndQuestions(
  caller: Caller,
  workspaceId: string,
  name: string,
  semanticProfileIds: string[],
  protocol: { title: string; objective: string; studyPopulation: string },
  questions: readonly QuestionStub[],
): Promise<PlanProject> {
  const projectId = await createProject(caller, workspaceId, name, semanticProfileIds);
  await saveProtocol(caller, projectId, protocol);
  const draft = await openDraft(caller, projectId);
  const questionIdByKey = new Map<string, string>();
  let revision = draft.revision;
  for (const q of questions) {
    const added = await addQuestionStub(caller, projectId, draft.sapId, revision, q);
    questionIdByKey.set(q.key, added.id);
    revision = added.revision;
  }
  return { projectId, sapId: draft.sapId, sapVersionId: '', revision, questionIdByKey, fieldIdByName: new Map(), planTiming: '' };
}

/**
 * AXI-2904 rework (review round 3) — the variables step, MAG4's `declareVariables`
 * (`tests/AXI-2630/reproduction/procedure.ts` `addProjectVariables`/`liveConfigVersion`) re-derived:
 *
 *  1. `POST /api/v1/semantic-profiles/projects/:p/variables/additions-profile` (lead, FR19;
 *     `apps/gateway/src/proxy/semantic-profiles.controller.ts:518`) with `{changes}` built by
 *     `projectVariableChangesOf` (`{action:'add', field, label, role:null, aliases}` — the round-2
 *     body `{field, add: true}` carried no `action` and no `label`, both required by `parseAdd`,
 *     `project-variables/variable-changes.ts:85-108`, so it could only ever 400). Skipped when the
 *     project's contract already carries every field (a re-run: `assertNewToProject`,
 *     `project-variables.service.ts:167-175`, would refuse a field the project already has).
 *  2. `GET /api/v1/projects/:p/semantic-contract` (investigator) AFTER that write — adding the
 *     additions profile to the selection changes the registry hash (L3) — for the LIVE
 *     `profile.configVersion` and `canonicalFields` (`semantic-profiles.service.ts:802-812`).
 *
 * The retired `.../extensions` route (410 since AXI-2811) is never called (EC13); a 410 on the
 * additions-profile route itself has no configured successor and stops blocked (exit 3).
 */
export interface SemanticContractRead {
  profile?: { configVersion?: string };
  canonicalFields?: string[];
  fallbackMode?: boolean;
}

async function readSemanticContract(caller: Caller, projectId: string): Promise<SemanticContractRead> {
  const res = await caller.get<SemanticContractRead>('investigator', `/api/v1/projects/${projectId}/semantic-contract`);
  if (res.status !== 200 || !res.body) throw stopMismatch('variables', `GET .../semantic-contract expected 200, got ${res.status}`);
  return res.body;
}

/** PURE — the variables a contract does not carry yet (a fallback contract carries none). */
export function missingFromContract(contract: SemanticContractRead, variables: readonly StudyVariable[]): StudyVariable[] {
  const known = new Set(contract.fallbackMode ? [] : contract.canonicalFields ?? []);
  return variables.filter((v) => !known.has(v.name));
}

/** Declares every study variable on the project; returns the LIVE `configVersion` read after the write. */
export async function declareVariables(caller: Caller, projectId: string, variables: readonly StudyVariable[] = STUDY_VARIABLES): Promise<string> {
  if (variables.length === 0) throw stopMismatch('variables', 'no variable to declare');
  const before = await readSemanticContract(caller, projectId);
  if (missingFromContract(before, variables).length > 0) {
    const url = `/api/v1/semantic-profiles/projects/${projectId}/variables/additions-profile`;
    const changes = projectVariableChangesOf(variables);
    const res = await caller.post<{ added?: unknown[]; addedToSelection?: boolean }>('lead', url, { changes });
    stopIfRetired('variables', res.status, '/semantic-profiles/projects/:p/variables/additions-profile');
    if (res.status !== 201 || (res.body?.added ?? []).length !== changes.length || res.body?.addedToSelection !== true) {
      throw stopMismatch('variables', `POST .../variables/additions-profile expected 201 with ${changes.length} added fields and addedToSelection, got ${res.status}`);
    }
  }
  const after = await readSemanticContract(caller, projectId);
  const stillMissing = missingFromContract(after, variables);
  if (stillMissing.length > 0) throw stopMismatch('variables', `semantic contract lacks field(s) ${stillMissing.map((v) => v.name).join(', ')}`);
  try {
    return assertLiveConfigVersion(after.profile?.configVersion);
  } catch (error) {
    throw stopMismatch('variables', (error as Error).message);
  }
}

/**
 * The v2 draft's data specification — `PUT .../saps/:s/draft` `{basedOnRevision, title,
 * studyPopulation, dataSpecification}` (`SaveSapDraftBody`, `sap-draft.contract.ts:153-162`;
 * gateway `sap-drafts.controller.ts:148-178`) — then the server-minted `fieldId` of every declared
 * field read back off `SapDraftRecord.plan.dataSpecification.fields` into `fieldIdByName` (MAG4
 * `declareVariables`, `tests/AXI-2630/reproduction/procedure.ts`: the same read). Round 2 never filled
 * that map, so no question could bind a field.
 */
export async function saveSpecification(
  caller: Caller,
  project: PlanProject,
  plan: { title: string; studyPopulation: string },
  variables: readonly StudyVariable[],
  liveConfigVersion: string,
): Promise<void> {
  const url = `/api/v1/projects/${project.projectId}/saps/${project.sapId}/draft`;
  const body = { basedOnRevision: project.revision, title: plan.title, studyPopulation: plan.studyPopulation, dataSpecification: specificationBody(variables, liveConfigVersion) };
  const res = await caller.put<{ revision?: number; plan?: { dataSpecification?: { fields?: Array<{ name?: string; fieldId?: string }> } } }>('investigator', url, body);
  if (res.status !== 200 || res.body?.revision === undefined) throw stopMismatch('specification', `PUT .../draft expected 200 with a revision, got ${res.status}`);
  project.revision = res.body.revision;
  project.fieldIdByName.clear();
  for (const f of res.body.plan?.dataSpecification?.fields ?? []) {
    if (f.name && f.fieldId) project.fieldIdByName.set(f.name, f.fieldId);
  }
  const unsaved = variables.filter((v) => !project.fieldIdByName.has(v.name));
  if (unsaved.length > 0) throw stopMismatch('specification', `the saved draft holds no fieldId for ${unsaved.map((v) => v.name).join(', ')}`);
}

/** `SapTemplateCatalogEntry` (`sap-finalise.contract.ts:162-179` ⊃ `SapTemplateDescriptor`, `sap-completeness.contract.ts:114-119,163-178`). */
export interface SapTemplateCatalogRead {
  templateId: string;
  templateVersion: string;
  slots?: Array<{ slot: string; allowedSemanticRoles?: string[] }>;
}

/**
 * The version every built-in question pins: `0.2` — `OPENING_TEMPLATE_VERSION`
 * (`opening-template.catalog.ts:59`), the version the green MAG4 reproduction pins for T1/T2/T5
 * (`fixtures/handover/mag4-new-model-preset.json`), and the one whose T3 main result is ONE cell
 * (CC9 for the primary Q1, `cc9-single-main-cell.ts`; T3/T5 `0.4` test the whole matrix instead).
 */
export const PINNED_TEMPLATE_VERSION = '0.2';

/**
 * PURE — resolves each question's `{templateId, templateVersion}` off the served catalog and checks,
 * against the served descriptor, that every slot the question binds exists and admits the bound
 * variable's declared role (the CC4 rule, `sap-decision/completeness/template-resolution.ts`), so a
 * wrong slot name stops here, by name, instead of surfacing as a completeness failure.
 */
export function resolveTemplatePins(catalog: readonly SapTemplateCatalogRead[], questions: readonly QuestionStub[]): Map<OpeningTemplateId, TemplatePin> {
  const pins = new Map<OpeningTemplateId, TemplatePin>();
  for (const q of questions) {
    const entry = catalog.find((t) => t.templateId === q.templateId && t.templateVersion === PINNED_TEMPLATE_VERSION);
    if (!entry) throw stopBlocked('templates', `${q.templateId}@${PINNED_TEMPLATE_VERSION} is not offered by GET .../sap-templates`);
    for (const b of q.bindings) {
      const slot = (entry.slots ?? []).find((s) => s.slot === b.slot);
      if (!slot) throw stopMismatch('templates', `question ${q.key}: ${q.templateId}@${PINNED_TEMPLATE_VERSION} has no slot "${b.slot}"`);
      const role = variableNamed(b.variable).semanticRole;
      if (slot.allowedSemanticRoles && !slot.allowedSemanticRoles.includes(role)) {
        throw stopMismatch('templates', `question ${q.key}: slot "${b.slot}" admits ${slot.allowedSemanticRoles.join('/')}, "${b.variable}" is ${role}`);
      }
    }
    pins.set(q.templateId, { templateId: q.templateId, templateVersion: entry.templateVersion });
  }
  return pins;
}

/** `GET /api/v1/projects/:p/sap-templates` → `SapTemplateCatalogEntry[]` (`sap-finalise.controller.ts:168`). */
export async function readTemplatePins(caller: Caller, projectId: string, questions: readonly QuestionStub[]): Promise<Map<OpeningTemplateId, TemplatePin>> {
  const res = await caller.get<SapTemplateCatalogRead[]>('investigator', `/api/v1/projects/${projectId}/sap-templates`);
  if (res.status !== 200 || !Array.isArray(res.body)) throw stopMismatch('templates', `GET .../sap-templates expected 200 with a list, got ${res.status}`);
  return resolveTemplatePins(res.body, questions);
}

/**
 * Plans one question in place — `PUT .../draft/questions/:q` `{basedOnRevision, analysisDatasetId:
 * null, question}` (`SapDraftQuestionBody`, `sap-draft.contract.ts:177-185`; a declared v2 plan names
 * no dataset). `question` is `variables.ts`'s `questionBody`, MAG4's `planQuestions` construction.
 */
export async function planQuestion(caller: Caller, project: PlanProject, q: QuestionStub, pins: ReadonlyMap<OpeningTemplateId, TemplatePin>): Promise<void> {
  const questionId = project.questionIdByKey.get(q.key);
  if (!questionId) throw stopMismatch(`plan ${q.key}`, 'the question has no stub id');
  const url = `/api/v1/projects/${project.projectId}/saps/${project.sapId}/draft/questions/${questionId}`;
  const body = { basedOnRevision: project.revision, analysisDatasetId: null, question: questionBody(q, project.fieldIdByName, pins) };
  const res = await caller.put<{ revision: number }>('investigator', url, body);
  if (res.status !== 200 || res.body?.revision === undefined) throw stopMismatch(`plan ${q.key}`, `PUT .../questions/:q expected 200, got ${res.status}`);
  project.revision = res.body.revision;
}

/** EC1: never proceeds on a project whose plan finalised `after_data`. */
export async function finaliseBeforeData(caller: Caller, project: PlanProject): Promise<void> {
  const base = `/api/v1/projects/${project.projectId}/saps/${project.sapId}/draft`;
  const completeness = await caller.get<{ results?: { status: string }[] }>('investigator', `${base}/completeness`);
  const failing = (completeness.body?.results ?? []).filter((r) => r.status === 'fail');
  if (failing.length > 0) throw stopMismatch('completeness', `failing checks: ${JSON.stringify(failing)}`);
  const finalised = await caller.post<{ status: string; sapVersionId: string; planTiming: string }>('investigator', `${base}/finalise`, {
    basedOnRevision: project.revision,
    basedOnVersion: null,
  });
  if (finalised.status !== 201 || finalised.body?.status !== 'final') throw stopMismatch('finalise', `POST .../finalise expected 201 status final, got ${finalised.status}`);
  if (finalised.body.planTiming !== 'before_data') {
    // EC1: exit 1, never exit 3 — this is a value mismatch (a prior run already linked data to this project), not a blocked route.
    throw stopMismatch('finalise', `plan timing read "${finalised.body.planTiming}", not before_data (EC1) — retry with --new-study`);
  }
  project.sapVersionId = finalised.body.sapVersionId;
  project.planTiming = finalised.body.planTiming;
}
