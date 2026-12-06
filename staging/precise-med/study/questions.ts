/**
 * AXI-2904 (FR20, FR21, FR35; README §6). The fixed PRECISE-MED question set, each question fully
 * PLANNED: text, role, estimand, template pin, slot bindings (by variable NAME, resolved to the
 * server's `fieldId` at planning time), parameters and decision criterion.
 *
 * AXI-2904 rework (review round 3, blocking class "SAP question body shaped against an invented
 * contract"). Every field below is derived from the backend contract, never invented:
 *  - question shape: `SapQuestionV2` = `SapQuestion` with `{slot, field}` bindings
 *    (`axiome-back/libs/contracts/src/sap/sap-plan-v2.contract.ts:114-128`); the client authors
 *    `SapQuestionInputV2` = that minus `questionId`/`position` (`sap-draft.contract.ts:188`);
 *  - `estimand` = the five `SapEstimand` strings (`sap-plan.contract.ts:69-75`, validated by
 *    `estimandErrors` :211-217; CC2 requires each non-blank, `cc2-estimand-complete.ts`);
 *  - `template` = `SapTemplatePin {templateId, templateVersion}` (`sap-plan.contract.ts:78-81`,
 *    `templatePinErrors` :219-225);
 *  - `bindings` = `SapFieldBinding {slot, field: fieldId}` (`sap-plan-v2.contract.ts:115-118`,
 *    `fieldBindingErrors` :315-323 — a `column` key is refused);
 *  - `parameters` = `SapParameters {alpha, sidedness, ...}` (`sap-plan.contract.ts:100-104`,
 *    `parametersErrors` :246-249); every extra key is forwarded verbatim to the template
 *    (`sap/questions/question-template-parameters.ts:95-110`), so `stratifyBy` names a dataset
 *    COLUMN (`opening-template.stratify-by.ts:39-51`) and `familyScope` is T5's declared choice
 *    (`opening-template.catalog.ts:316-320`, values `correlate-grid.family-scope.ts:14`);
 *  - `decisionCriterion = {kind: 'p_at_or_below_alpha'}` (`sap-plan.contract.ts:66,107-110`); no
 *    `direction` (CC6 refuses one on a main result with no signed effect, `cc6-decision-criterion.ts`).
 *  - Slot names are the opening-template catalog's (`opening-template.catalog.ts`): T1
 *    `groupingColumn`/`outcome` (:414-427), T2 `groupingColumn`/`outcome` (:445-458), T3 `x`/`y`
 *    (:481-489), T4 `x`/`y`/`adjustFor` (:511-519, ONE `adjustFor` column, :287), T5
 *    `references`/`y` (:536-552, each two or more columns). A multi-column slot is bound once per
 *    column (`question-template-parameters.ts:79-91`).
 *
 * Fixed-sequence + Holm over Q1-Q3 (FR20) is not a body field: the engine groups CONFIRMATORY
 * questions (`primary`/`key_secondary`/`secondary`, `verdict.types.ts` CONFIRMATORY_ROLES) into
 * families by `position` and tests them in ascending order (`multiplicity/fixed-sequence.ts:18-33`);
 * the stubs are added Q1, Q2, Q3 so each is its own family, in that order, at the shared alpha (CC8).
 *
 * LEAD DECISION 2026-12-06 (Feature doc Change Log "AXI-2904"): T4 takes exactly one covariate.
 * Q3 adjusts for `bmi_baseline` only; the site-adjusted result is the centre project's CQ2 (T4,
 * `adjustFor` = `site_code`), planned only when the G2 outcome is `adjusted` (FR21, EC6).
 */
import type { G2Outcome } from './types';

export type QuestionRole = 'primary' | 'key_secondary' | 'secondary' | 'exploratory';
export type QuestionKey = 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'CQ1' | 'CQ2';
export type OpeningTemplateId = 'T1' | 'T2' | 'T3' | 'T4' | 'T5';

export interface QuestionEstimand {
  population: string;
  variable: string;
  intercurrentEvents: string;
  populationSummary: string;
  treatmentComparison: string;
}

/** One slot binding, by STUDY VARIABLE NAME (`variables.ts`); resolved to the server fieldId when planned. */
export interface PlannedBinding {
  slot: string;
  variable: string;
}

export interface QuestionParameters {
  alpha: number;
  sidedness: 'two_sided';
  /** T2 only (FR20 Q4): the stratum COLUMN, every level (`strataOf`, `opening-template.stratify-by.ts:62-69`). */
  stratifyBy?: { column: string };
  /** T5 only (FR20 Q5): one BH family over every cell (`CORRELATE_GRID_DEFAULT_FAMILY_SCOPE`). */
  familyScope?: 'global';
}

export interface QuestionStub {
  key: QuestionKey;
  text: string;
  role: QuestionRole;
  templateId: OpeningTemplateId;
  estimand: QuestionEstimand;
  bindings: readonly PlannedBinding[];
  parameters: QuestionParameters;
}

/** CC8: every confirmatory question shares one alpha. */
export const PLAN_ALPHA = 0.05;

const POPULATION = 'Synthetic PRECISE-MED cohort, Krakow and Malaga, week-8 visit (n = 80)';
const NO_INTERCURRENT = 'None: synthetic data, no discontinuation modelled';
const base = { alpha: PLAN_ALPHA, sidedness: 'two_sided' } as const;

/** The metabolomics partner layer's columns (§10.1), T5's reference set (FR20 Q5). */
export const METABOLITE_COLUMNS: readonly string[] = Object.freeze([
  'met_c2_acetylcarnitine', 'met_c3_propionylcarnitine', 'met_c5_isovalerylcarnitine', 'met_c8_octanoylcarnitine',
  'met_c16_palmitoylcarnitine', 'met_leucine', 'met_isoleucine', 'met_valine', 'met_phenylalanine', 'met_tyrosine',
  'met_glutamate', 'met_glycine', 'met_alanine', 'met_cholic_acid', 'met_glycocholic_acid', 'met_taurocholic_acid',
]);

/** The main study's five questions (FR20), in README §6 order — the order is the fixed sequence. */
export const MAIN_PLAN_QUESTIONS: readonly QuestionStub[] = [
  {
    key: 'Q1',
    text: 'Does dose-normalised olanzapine concentration correlate with the change in HOMA-IR from baseline to week 8?',
    role: 'primary',
    templateId: 'T3',
    estimand: {
      population: POPULATION,
      variable: 'Change in HOMA-IR, week 8 minus baseline (delta_homa_ir), against dn_olz_conc',
      intercurrentEvents: NO_INTERCURRENT,
      populationSummary: 'Spearman rank correlation coefficient',
      treatmentComparison: 'Not a group comparison: association across participants',
    },
    bindings: [{ slot: 'x', variable: 'dn_olz_conc' }, { slot: 'y', variable: 'delta_homa_ir' }],
    parameters: { ...base },
  },
  {
    key: 'Q2',
    text: 'Does the change in HOMA-IR differ between participants with and without valproate co-medication?',
    role: 'secondary',
    templateId: 'T1',
    estimand: {
      population: POPULATION,
      variable: 'Change in HOMA-IR, week 8 minus baseline (delta_homa_ir)',
      intercurrentEvents: NO_INTERCURRENT,
      populationSummary: 'Mann-Whitney U, valproate yes vs no',
      treatmentComparison: 'Valproate co-medication yes vs no',
    },
    bindings: [{ slot: 'groupingColumn', variable: 'valproate' }, { slot: 'outcome', variable: 'delta_homa_ir' }],
    parameters: { ...base },
  },
  {
    key: 'Q3',
    text: 'Does dose-normalised olanzapine concentration correlate with the change in HOMA-IR once baseline BMI is accounted for?',
    role: 'secondary',
    templateId: 'T4',
    estimand: {
      population: POPULATION,
      variable: 'Change in HOMA-IR (delta_homa_ir) against dn_olz_conc, adjusted for bmi_baseline',
      intercurrentEvents: NO_INTERCURRENT,
      populationSummary: 'Spearman partial correlation coefficient, adjusted for baseline BMI',
      treatmentComparison: 'Not a group comparison: adjusted association across participants',
    },
    bindings: [
      { slot: 'x', variable: 'dn_olz_conc' },
      { slot: 'y', variable: 'delta_homa_ir' },
      { slot: 'adjustFor', variable: 'bmi_baseline' },
    ],
    parameters: { ...base },
  },
  {
    key: 'Q4',
    text: 'Does the change in HOMA-IR differ across concentration tertiles, within each valproate stratum?',
    role: 'exploratory',
    templateId: 'T2',
    estimand: {
      population: POPULATION,
      variable: 'Change in HOMA-IR (delta_homa_ir) by conc_tertile, stratified by valproate',
      intercurrentEvents: NO_INTERCURRENT,
      populationSummary: "Kruskal-Wallis per valproate stratum, then Dunn's pairwise test, Holm-adjusted within the stratum",
      treatmentComparison: 'Concentration tertile low vs mid vs high, within valproate yes and no',
    },
    bindings: [{ slot: 'groupingColumn', variable: 'conc_tertile' }, { slot: 'outcome', variable: 'delta_homa_ir' }],
    parameters: { ...base, stratifyBy: { column: 'valproate' } },
  },
  {
    key: 'Q5',
    text: 'How do the metabolomic features correlate with the change in HOMA-IR and with dose-normalised olanzapine concentration?',
    role: 'exploratory',
    templateId: 'T5',
    estimand: {
      population: POPULATION,
      variable: 'Sixteen metabolomic features against delta_homa_ir and dn_olz_conc',
      intercurrentEvents: NO_INTERCURRENT,
      populationSummary: 'Spearman correlation per feature-variable cell, Benjamini-Hochberg over all cells',
      treatmentComparison: 'Not a group comparison: association across participants',
    },
    bindings: [
      ...METABOLITE_COLUMNS.map((variable) => ({ slot: 'references', variable })),
      { slot: 'y', variable: 'delta_homa_ir' },
      { slot: 'y', variable: 'dn_olz_conc' },
    ],
    parameters: { ...base, familyScope: 'global' },
  },
];

const CQ1: QuestionStub = {
  key: 'CQ1',
  text: 'Does the change in HOMA-IR differ between the Krakow and Malaga centres?',
  role: 'exploratory',
  templateId: 'T1',
  estimand: {
    population: POPULATION,
    variable: 'Change in HOMA-IR, week 8 minus baseline (delta_homa_ir)',
    intercurrentEvents: NO_INTERCURRENT,
    populationSummary: 'Mann-Whitney U, Krakow vs Malaga',
    treatmentComparison: 'Centre Krakow vs Malaga',
  },
  bindings: [{ slot: 'groupingColumn', variable: 'site' }, { slot: 'outcome', variable: 'delta_homa_ir' }],
  parameters: { ...base },
};

const CQ2: QuestionStub = {
  key: 'CQ2',
  text: 'Does dose-normalised olanzapine concentration correlate with the change in HOMA-IR once the centre is accounted for?',
  role: 'exploratory',
  templateId: 'T4',
  estimand: {
    population: POPULATION,
    variable: 'Change in HOMA-IR (delta_homa_ir) against dn_olz_conc, adjusted for site_code',
    intercurrentEvents: NO_INTERCURRENT,
    populationSummary: 'Spearman partial correlation coefficient, adjusted for the 0/1 centre code',
    treatmentComparison: 'Not a group comparison: centre-adjusted association across participants',
  },
  bindings: [
    { slot: 'x', variable: 'dn_olz_conc' },
    { slot: 'y', variable: 'delta_homa_ir' },
    { slot: 'adjustFor', variable: 'site_code' },
  ],
  parameters: { ...base },
};

/** FR21 + EC6: the centre project holds CQ1, plus CQ2 only when the G2 outcome is `adjusted`. */
export function centrePlanQuestions(g2Outcome: G2Outcome): readonly QuestionStub[] {
  return g2Outcome === 'adjusted' ? [CQ1, CQ2] : [CQ1];
}

/** Every variable name the given questions bind, deduplicated, in first-use order. */
export function boundVariablesOf(questions: readonly QuestionStub[]): string[] {
  return [...new Set(questions.flatMap((q) => q.bindings.map((b) => b.variable)))];
}
