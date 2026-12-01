/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Page, Route } from '@playwright/test';

/**
 * AXI-2607 (epic AXI-2599 — FR44-FR47, AC25/AC26): an in-memory double of the SAP + protocol +
 * opening-templates API for ONE project, installed with `page.route`, composed from the AXI-2567
 * story stubs (`AXI-2567/harness/plan-before-data-stub.ts`, `plan-question-stub.ts`) plus the
 * protocol document and question-stub endpoints neither of those two needed in isolation.
 *
 * WHY A DOUBLE (same disclosure as its two parents): no running stack serves the migrated
 * AXI-2568/2590/2580 backend over the shared demo DB. Sign-in, the workspace, the project, its
 * membership and the caller's permissions stay REAL (demo gateway); every SAP/protocol/opening-
 * templates route for THIS project is answered here, following the contracts in
 * `libs/contracts/src/sap/*.contract.ts`. Real re-run against a migrated stack is owed at W5.
 *
 * ADR-002 rescoping note (AXI-2599 epic doc, 2026-12-01): FR44-47 predate the SAP-run-model
 * removal (AXI-2630/2631). This double builds the CURRENT plan screens' contract only — one
 * question = one ordinary analysis, the data spec IS the semantic profile, finalise = publish.
 */

export const T1_METHOD_NAME = 'Mann-Whitney U test';

const T1 = {
  templateId: 'T1', templateVersion: '0.4', isNewest: true, wholeMatrixMainResultVersion: null,
  mainResult: { pValueField: 'p_value', effectField: 'effect_size', operationId: 'stats.mann_whitney_u' },
  parameterSchema: [], supportsOneSidedAlternative: true, cellAxisSlots: null, declaredOutputs: { mainPValueField: 'p_value' },
  methodName: T1_METHOD_NAME,
  slots: [
    { slot: 'groupingColumn', allowedSemanticRoles: ['grouping_two_levels'], minColumns: 1, maxColumns: 1 },
    { slot: 'outcome', allowedSemanticRoles: ['continuous'], minColumns: 1, maxColumns: 1 },
  ],
  workflow: {
    validatorVerdict: 'PASS', publishedAt: '2026-11-02T10:00:00.000Z', libraries: [{ library: 'scipy', version: '1.11.4' }],
    analysisTemplateId: 'at-e2e-2607-t1', name: 'Compare two groups', method: T1_METHOD_NAME, intentShape: 'compare_groups',
    inputs: [
      { slot: 'groupingColumn', name: 'Groups defined by', question: 'Which variable splits the subjects into the two groups?', hint: null },
      { slot: 'outcome', name: 'Measurement compared', question: 'Which measurement is compared between them?', hint: null },
    ],
    choices: [],
    guidance: {
      whatItDoes: 'Tests whether one group tends to have higher values than the other, without assuming a normal distribution.',
      whenToUse: 'Two independent groups and one measurement.', whenNotToUse: 'Paired samples, or more than two groups.',
    },
    composition: null, defaultChart: 'boxplot_v1',
  },
};

export interface StubWrite { method: string; path: string; body: any }

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) });

export class PresetShowcaseStub {
  readonly writes: StubWrite[] = [];
  private draft: any = null;
  private versions: any[] = [];
  private protocol: any = null;
  private seq = 0;
  private readonly sapId = 'sap-e2e-2607';

  constructor(private readonly projectId: string, private readonly userId: string) {}

  private id(prefix: string): string { this.seq += 1; return `${prefix}-${this.seq}`; }
  private now(): string { return new Date().toISOString(); }

  async install(page: Page): Promise<void> {
    await page.route((url) => this.owns(url), (route) => this.handle(route));
    await page.route((url) => url.pathname.endsWith('/guided-analysis/opening-templates/match'), (route) => this.handleMatch(route));
    await page.route((url) => url.pathname.endsWith('/guided-analysis/intent-prefill/suggest'), (route) => json(route, 200, { status: 'not_answered' }));
  }

  writesTo(method: string, suffix: string): StubWrite[] {
    return this.writes.filter((w) => w.method === method && w.path.endsWith(suffix));
  }

  /** The last finalised version, if any (what the "API-built" comparison reads back). */
  lastFinal(): any | null { return this.versions.at(-1) ?? null; }

  private owns(url: URL): boolean {
    const p = url.pathname;
    return p.includes(`/projects/${this.projectId}/sap`)
      || p.includes(`/projects/${this.projectId}/study/protocol`)
      || p.endsWith(`/projects/${this.projectId}/datasets`);
  }

  private async handle(route: Route): Promise<void> {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^.*\/api\/v1/, '');
    const method = req.method();
    const body = req.postData() ? JSON.parse(req.postData() as string) : undefined;
    if (method !== 'GET') this.writes.push({ method, path, body });
    const answer = this.answer(method, path, body);
    if (!answer) return route.continue();
    return json(route, answer[0], answer[1]);
  }

  private async handleMatch(route: Route): Promise<void> {
    const body = JSON.parse(route.request().postData() as string) as { dataset: { columns: Array<{ name: string; type: string; categories?: string[] }> } };
    const columns = body.dataset.columns;
    const candidates = {
      continuous: columns.filter((c) => c.type === 'numeric').map((c) => c.name),
      grouping: columns.filter((c) => c.type === 'categorical').map((c) => ({ column: c.name, levels: c.categories ?? [], controlLevels: [] as string[] })),
    };
    const results = [T1].map((entry) => {
      const eligible = (entry.slots as any[]).every((slot) => this.slotHasCandidate(slot, candidates));
      return { templateId: entry.templateId, eligible, unmetGuards: eligible ? [] : [`${entry.templateId}.unmet`], candidates };
    });
    return json(route, 200, results);
  }

  private slotHasCandidate(
    slot: { allowedSemanticRoles: string[]; minColumns?: number },
    candidates: { continuous: string[]; grouping: Array<{ column: string; levels: string[] }> },
  ): boolean {
    const min = slot.minColumns ?? 1;
    if (slot.allowedSemanticRoles.includes('continuous')) return candidates.continuous.length >= min;
    const need2 = slot.allowedSemanticRoles.includes('grouping_two_levels');
    const matching = candidates.grouping.filter((g) => need2 && g.levels.length === 2);
    return matching.length >= min;
  }

  private answer(method: string, path: string, body: any): [number, unknown] | null {
    const base = `/projects/${this.projectId}`;
    const sap = `${base}/saps/${this.sapId}`;
    const key = `${method} ${path.replace(sap, '<sap>').replace(base, '<p>')}`;
    if (key === 'GET <p>/datasets') return [200, []];
    if (key === 'GET <p>/study/protocol') return this.protocol ? [200, this.protocol] : [404, { message: 'No protocol yet', code: 'SAP_PROTOCOL_NOT_FOUND' }];
    if (key === 'PUT <p>/study/protocol') return [200, this.saveProtocol(body)];
    if (key === 'GET <p>/saps') return [200, { data: this.versions.slice(-1), meta: { total: this.versions.length ? 1 : 0 } }];
    if (key === 'GET <p>/sap-draft') return this.draft ? [200, this.draft] : [404, { message: 'No open draft', code: 'SAP_DRAFT_NOT_FOUND' }];
    if (key === 'GET <p>/sap-templates') return [200, [T1]];
    if (key === 'POST <p>/saps/draft') return [201, this.startDraft()];
    if (key === 'GET <sap>/versions') return [200, this.versions];
    if (key === 'GET <sap>/draft') return [200, this.draft];
    if (key === 'PUT <sap>/draft') return [200, this.saveDraft(body)];
    if (key === 'POST <sap>/draft/question-stubs') return [201, this.addQuestion(body)];
    if (key.startsWith('PUT <sap>/draft/question-stubs/')) return [200, this.replaceQuestion(path.split('/').pop() as string, body)];
    if (key.startsWith('PUT <sap>/draft/questions/')) return [200, this.replaceQuestion(path.split('/').pop() as string, body)];
    if (key.startsWith('DELETE <sap>/draft/questions/')) return [200, this.removeQuestion(path.split('/').pop() as string)];
    if (key === 'GET <sap>/draft/completeness') return [200, this.completeness()];
    if (key === 'POST <sap>/draft/finalise') return [201, this.finalise()];
    if (key === 'GET <sap>/runs') return [200, { data: [], meta: { total: 0, page: 1, limit: 50 } }];
    return null;
  }

  private saveProtocol(body: any) {
    this.protocol = {
      record: { id: this.id('protocol'), projectId: this.projectId, savedByUserId: this.userId, savedAt: this.now(), ...body },
      prefill: null, lock: { locked: false, version: null, finalisedAt: null },
    };
    return this.protocol.record;
  }

  private startDraft() {
    this.draft = {
      draftId: this.id('draft'), sapId: this.sapId, projectId: this.projectId, revision: 1, basedOnVersion: null,
      title: '', questionText: '', planText: '',
      plan: { schemaVersion: 2, analysisDatasetId: null, studyPopulation: '', specificationSource: 'declared', dataSpecification: { fields: [] }, questions: [] },
      updatedBy: this.userId, createdAt: this.now(), updatedAt: this.now(), extractionSource: null,
    };
    return this.draft;
  }

  private bump() { this.draft.revision += 1; this.draft.updatedAt = this.now(); return this.draft; }

  private saveDraft(body: any) {
    for (const k of ['title', 'questionText', 'planText'] as const) if (typeof body[k] === 'string') this.draft[k] = body[k];
    if (typeof body.studyPopulation === 'string') this.draft.plan.studyPopulation = body.studyPopulation;
    if (body.dataSpecification) {
      this.draft.plan.dataSpecification = { fields: body.dataSpecification.fields.map((f: any) => ({ ...f, fieldId: f.fieldId ?? this.id('field') })) };
    }
    return this.bump();
  }

  private addQuestion(body: any) {
    if (!this.draft) this.startDraft();
    const questionId = this.id('q');
    this.draft.plan.questions.push({ ...body.question, questionId, position: this.draft.plan.questions.length + 1 });
    return { ...this.bump(), addedQuestionId: questionId };
  }

  private replaceQuestion(questionId: string, body: any) {
    const at = this.draft.plan.questions.findIndex((q: any) => q.questionId === questionId);
    const kept = this.draft.plan.questions[at];
    this.draft.plan.questions[at] = { ...body.question, questionId, position: kept.position };
    return this.bump();
  }

  private removeQuestion(questionId: string) {
    this.draft.plan.questions = this.draft.plan.questions.filter((x: any) => x.questionId !== questionId);
    return this.bump();
  }

  private isStub(q: any): boolean {
    return !('template' in q) || !('bindings' in q);
  }

  private completeness() {
    const plan = this.draft?.plan;
    const questions = plan?.questions ?? [];
    const hasPrimary = questions.some((x: any) => x.role === 'primary');
    const pass = (checkId: string) => ({ checkId, status: 'pass', message: 'ok', ruleRef: checkId, questionId: null });
    const results: any[] = ['CC4', 'CC5', 'CC7', 'CC8', 'CC9', 'CC10', 'CC11', 'CC12', 'CC13', 'CC14', 'CC15', 'CC16', 'CC18'].map(pass);
    results.unshift(hasPrimary ? pass('CC1') : { ...pass('CC1'), status: 'fail', message: 'The plan needs a primary question.' });
    const stubs = questions.filter((q: any) => this.isStub(q));
    for (const id of ['CC2', 'CC3', 'CC6']) {
      results.push(...(stubs.length === 0 ? [pass(id)] : stubs.map((s: any) => ({ checkId: id, status: 'fail', message: 'Awaiting its plan.', ruleRef: id, questionId: s.questionId }))));
    }
    const questionStates = questions.map((q: any) => ({ questionId: q.questionId, state: this.isStub(q) ? 'stub' : 'complete' }));
    return { results, engineVersion: 'e2e-2607-stub', questionStates };
  }

  private finalise() {
    const n = this.versions.length + 1;
    const d = this.draft;
    const version = {
      id: this.sapId, sapVersionId: `sv-2607-${n}`, projectId: this.projectId, version: n, authorUserId: this.userId,
      contentHash: `${'c'.repeat(63)}${n}`, createdAt: this.now(), updatedAt: this.now(), supersededBy: null, status: 'final',
      title: d.title, questionText: d.questionText, planText: d.planText, linkedMethods: [], plan: structuredClone(d.plan),
      analysisDatasetId: null, finalisedAt: this.now(), finalisedByUserId: this.userId, amendmentReason: n > 1 ? 'Amended' : null,
      contentHashVersion: 2, planTiming: 'before_data',
    };
    this.versions.forEach((v) => { v.supersededBy = v.supersededBy ?? version.sapVersionId; });
    this.versions.push(version);
    this.draft = null;
    return version;
  }
}
