/**
 * AXI-2904 (NFR8: HTTP mocked at the boundary). A tiny scriptable `Caller` fake shared by this
 * module's `*.spec.ts` files. Not imported by any production module — `stage:unit`'s
 * `find staging -name '*.spec.ts'` glob never touches it, so it carries no `.spec.ts` suffix risk
 * of being picked up as a test file with no `test()` calls.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ResultPage, ResultPageResult } from './launch';
import type { ExpectedResults } from './types';
import type { Actor, Caller, CallResult } from './types';

export type FakeResponder = (actor: Actor, method: string, path: string, body: unknown) => CallResult;

export class FakeCaller implements Caller {
  readonly dryRun = false;
  readonly calls: Array<{ actor: Actor; method: string; path: string; body: unknown }> = [];

  constructor(private readonly responder: FakeResponder) {}

  private async call<T>(actor: Actor, method: string, path: string, body?: unknown): Promise<CallResult<T>> {
    this.calls.push({ actor, method, path, body });
    return this.responder(actor, method, path, body) as CallResult<T>;
  }

  get<T>(actor: Actor, path: string) {
    return this.call<T>(actor, 'GET', path);
  }
  post<T>(actor: Actor, path: string, body?: unknown) {
    return this.call<T>(actor, 'POST', path, body);
  }
  put<T>(actor: Actor, path: string, body?: unknown) {
    return this.call<T>(actor, 'PUT', path, body);
  }
  patch<T>(actor: Actor, path: string, body?: unknown) {
    return this.call<T>(actor, 'PATCH', path, body);
  }
  delete<T>(actor: Actor, path: string) {
    return this.call<T>(actor, 'DELETE', path);
  }
}

/** Builds a responder from an ordered list of `{ path, status, body }`, matched by substring, in order given. */
export function scriptedResponder(script: Array<{ match: string | RegExp; status: number; body?: unknown }>): FakeResponder {
  let index = 0;
  return (_actor, _method, path) => {
    const entry = script[index];
    index += 1;
    const matches = typeof entry.match === 'string' ? path.includes(entry.match) : entry.match.test(path);
    if (!matches) throw new Error(`scriptedResponder: expected call ${index} to match "${entry.match}", got "${path}"`);
    return { status: entry.status, body: entry.body };
  };
}

/**
 * AXI-2904 rework (review rounds 2-4 — "fixtures invented to agree with the code"). Every served
 * fixture is built from the REAL contracts, never hand-shaped:
 *  - expected values: `fixtures/expected-results.json` is a byte-identical copy of
 *    `axiome-docs/demo/precise-med/data/expected-results.json`, regenerated with `centre.CQ2`
 *    (sha256 4096e79a…f1dc, axiome-docs branch `AXI-2904-cq2-expected` commit 266f4b46);
 *  - result-page entries: `ResultPageResult` (`axiome-back/libs/contracts/src/result-page/result-page.contract.ts`)
 *    with `rows` keyed on each operation's declared `outputScheme` columns
 *    (`axiome-back/apps/organization-service/src/rule-runs/kernel/operation-registry.ts`, cited per builder).
 */

const FIXTURES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

export function realExpectedResults(): ExpectedResults {
  return JSON.parse(readFileSync(path.join(FIXTURES_DIR, 'expected-results.json'), 'utf8')) as ExpectedResults;
}

export function readyPage(results: ResultPageResult[], analysisId = 'va-run-1'): ResultPage {
  return { runId: 'GR-0000abcd', state: 'ready', analysisId, results };
}

/** `stats.correlation_matrix` cell — `operation-registry.ts:1943-1958`. */
export function matrixCell(reference: string, variable: string, rho: number, pValue: number, n: number, qValue = pValue): Record<string, unknown> {
  return { reference, variable, rho, pValue, qValue, significance: '', n, ciLow: null, ciHigh: null, reason: null };
}

/** `stats.mann_whitney_u` row — `operation-registry.ts:1259-1287` (no `method` column, none declared). */
export function mannWhitneyRow(nGroupFrom: number, nGroupTo: number, uStatistic: number, pValue: number): Record<string, unknown> {
  return { measurement: 'delta_homa_ir', nGroupFrom, nGroupTo, uStatistic, pValue, effectSize: null, reason: null };
}

/** `stats.partial_correlation` ONE row — `operation-registry.ts:1761-1768` (no `method` column). */
export function partialRow(coefficient: number, pValue: number, n: number, covariates: string[]): Record<string, unknown> {
  return { coefficient, pValue, ciLow: null, ciHigh: null, n, covariates, reason: null };
}

/** `stats.kruskal_wallis` row, `feature` = stratum — `operation-registry.ts:1366-1398`. */
export function kruskalRow(feature: string, hStatistic: number, pValue: number, n: number): Record<string, unknown> {
  return { measurement: 'delta_homa_ir', feature, n, nGroups: 3, hStatistic, dof: 2, pValue, effectSize: null, reason: null };
}

/** `stats.dunn_posthoc` row, `feature` = stratum — `operation-registry.ts:1455-1474`. */
export function dunnRow(feature: string, groupA: string, groupB: string, adjustedPValue: number): Record<string, unknown> {
  return { measurement: 'delta_homa_ir', feature, groupA, groupB, nGroupA: 0, nGroupB: 0, zStatistic: 0, pValue: adjustedPValue, adjustedPValue, adjustmentMethod: 'holm', reason: null };
}

export function result(operationId: string, rows: Array<Record<string, unknown>>, operationParams?: Record<string, unknown>): ResultPageResult {
  return { operationId, ruleRunId: 'rr-1', rows, run: { snapshotId: 'snap-1', workspaceId: 'ws', operationParams } };
}

/**
 * AXI-2904 rework (review round 3) — a TEST-SIDE mirror of the server's v2 question validators, so a
 * `planQuestion` body can never again be latently green against an invented contract. Each rule cites
 * the `axiome-back/libs/contracts/src/sap/` line it mirrors; the server runs exactly these on
 * `PUT .../draft/questions/:q` (`parseSapQuestionInputV2`, `sap-draft.contract.ts:432-438`, through
 * `sapQuestionErrorsWith`, `sap-plan.contract.ts:182-200`, with the v2 binding rule):
 *  - no `questionId`/`position` (server facts, `serverFactErrors`, `sap-draft.contract.ts:323-327`);
 *  - only the keys `canonicalQuestion` keeps (`sap-draft.contract.ts:441-454`) — anything else is
 *    silently dropped server-side, i.e. never planned;
 *  - `text` 1..2000 (`sap-plan.contract.ts:29,190`), `role` (:34-40,191);
 *  - `estimand` the five strings (`estimandErrors` :211-217), non-blank (CC2, `cc2-estimand-complete.ts`);
 *  - `template` `{templateId: /^T[1-9][0-9]*$/, templateVersion: non-empty}` (`templatePinErrors` :219-230);
 *  - `bindings[]` `{slot: non-empty, field: uuid}`, no `column`/`semanticRole` (`fieldBindingErrors`,
 *    `sap-plan-v2.contract.ts:315-323`);
 *  - `parameters` `{alpha: 0 < a <= 0.1, sidedness}` (`parametersErrors`/`alphaErrors` :246-254), no
 *    `alternative` key (CC5, `template-resolution.ts:99-105`);
 *  - `decisionCriterion.kind === 'p_at_or_below_alpha'`, `direction` optional enum (:256-266);
 *  - `sensitivityAnalyses` an array of at most 5 (:268-283).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUESTION_KEYS = ['text', 'role', 'estimand', 'template', 'bindings', 'parameters', 'decisionCriterion', 'sensitivityAnalyses'];
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown) => typeof v === 'string' && v.trim().length > 0;

export function sapQuestionInputV2Problems(raw: unknown): string[] {
  if (!isRec(raw)) return ['question must be an object'];
  const p: string[] = [];
  for (const k of ['questionId', 'position']) if (k in raw) p.push(`${k} is assigned by the server`);
  for (const k of Object.keys(raw)) if (!QUESTION_KEYS.includes(k)) p.push(`unknown key ${k}`);
  if (typeof raw.text !== 'string' || raw.text.length < 1 || raw.text.length > 2000) p.push('text');
  if (!['primary', 'key_secondary', 'secondary', 'exploratory'].includes(raw.role as string)) p.push('role');
  const est = raw.estimand;
  if (!isRec(est)) p.push('estimand');
  else for (const f of ['population', 'variable', 'intercurrentEvents', 'populationSummary', 'treatmentComparison']) if (!nonEmpty(est[f]) || (est[f] as string).length > 2000) p.push(`estimand.${f}`);
  const pin = raw.template;
  if (!isRec(pin) || typeof pin.templateId !== 'string' || !/^T[1-9][0-9]*$/.test(pin.templateId) || !nonEmpty(pin.templateVersion)) p.push('template');
  if (!Array.isArray(raw.bindings)) p.push('bindings');
  else raw.bindings.forEach((b, i) => {
    if (!isRec(b) || !nonEmpty(b.slot) || typeof b.field !== 'string' || !UUID.test(b.field)) p.push(`bindings[${i}]`);
    else if (b.column !== undefined || b.semanticRole !== undefined) p.push(`bindings[${i}] names a column`);
  });
  const params = raw.parameters;
  if (!isRec(params)) p.push('parameters');
  else {
    if (typeof params.alpha !== 'number' || !(params.alpha > 0 && params.alpha <= 0.1)) p.push('parameters.alpha');
    if (!['two_sided', 'greater', 'less'].includes(params.sidedness as string)) p.push('parameters.sidedness');
    if (Object.prototype.hasOwnProperty.call(params, 'alternative')) p.push('parameters.alternative');
  }
  const dc = raw.decisionCriterion;
  if (!isRec(dc) || dc.kind !== 'p_at_or_below_alpha' || (dc.direction !== undefined && !['positive', 'negative'].includes(dc.direction as string))) p.push('decisionCriterion');
  if (!Array.isArray(raw.sensitivityAnalyses) || raw.sensitivityAnalyses.length > 5) p.push('sensitivityAnalyses');
  return p;
}

/** A served `SapTemplateCatalogEntry` slot list, from the opening-template catalog's `bindingGuards` (`opening-template.catalog.ts:405-566`; `sap-template-descriptor.mapper.ts:154`). */
export const SERVED_SLOTS: Record<string, Array<{ slot: string; allowedSemanticRoles: string[] }>> = {
  T1: [{ slot: 'groupingColumn', allowedSemanticRoles: ['grouping_two_levels'] }, { slot: 'outcome', allowedSemanticRoles: ['continuous'] }],
  T2: [{ slot: 'groupingColumn', allowedSemanticRoles: ['grouping_three_plus_levels'] }, { slot: 'outcome', allowedSemanticRoles: ['continuous'] }],
  T3: [{ slot: 'x', allowedSemanticRoles: ['continuous'] }, { slot: 'y', allowedSemanticRoles: ['continuous'] }],
  T4: [{ slot: 'x', allowedSemanticRoles: ['continuous'] }, { slot: 'y', allowedSemanticRoles: ['continuous'] }, { slot: 'adjustFor', allowedSemanticRoles: ['continuous'] }],
  T5: [{ slot: 'references', allowedSemanticRoles: ['continuous'] }, { slot: 'y', allowedSemanticRoles: ['continuous'] }],
};

/** A served catalog holding `versions` of T1-T5 with the slots above. */
export function servedCatalog(versions: readonly string[] = ['0.2', '0.4']) {
  return versions.flatMap((templateVersion) => Object.entries(SERVED_SLOTS).map(([templateId, slots]) => ({ templateId, templateVersion, slots })));
}

/** A deterministic uuid per variable name (the server mints real ones; tests need stable, valid uuids). */
export function fakeFieldId(index: number): string {
  return `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
}
