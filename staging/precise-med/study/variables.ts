/**
 * AXI-2904 rework (review round 3). PURE: the study's declared variables and the three bodies built
 * from them — the additions-profile variable changes, the v2 draft `dataSpecification`, and each
 * planned question. Mirrors the green MAG4 precedent `tests/AXI-2630/harness/new-model-preset.ts`
 * (`projectVariableChangesOf` :468-470, `specificationBody` :535-544, `questionBody` :546-561).
 *
 * PLAN BEFORE DATA (EC1) and the DERIVED columns (`delta_homa_ir` from the Delta rule, `conc_tertile`
 * stored by the generator but only reaching the analysis dataset through the join). A v2 plan never
 * binds a dataset column: it binds its OWN declared spec field (`SapFieldBinding.field` = fieldId,
 * `axiome-back/libs/contracts/src/sap/sap-plan-v2.contract.ts:114-118`), and a declared plan names no
 * dataset (`analysisDatasetId` must be null, :202-209). Completeness judges the bindings against the
 * SPEC (`sap/finalise/sap-draft-completeness.evaluator.ts:89-111` → `specSemanticSchema`,
 * `sap/plan-v2/sap-plan-v2.projection.ts:66-72`), so a column that does not exist yet is planned
 * exactly like one that does. The column is found only at launch: `question-data.resolver.ts:124-143`
 * (`outcomeOf`) matches the field's `canonicalField` against the linked dataset's
 * `ProjectFieldMapping` rows. Each variable is therefore added to the project's organization
 * "additions" profile (AXI-2816, `project-variables.service.ts:178-194`) under a PLAIN key equal to
 * its column header, with that header as its alias, so normal header matching maps the column once
 * the joined dataset is linked and normalised — the same mechanism MAG4 used for its own 9 local keys
 * (`new-model-preset.ts` module docstring, defect 2 + AXI-2816 note).
 */
import type { OpeningTemplateId, QuestionStub } from './questions';
import { METABOLITE_COLUMNS } from './questions';

/** `SapSpecSemanticRole` (`sap-plan-v2.contract.ts:57-62`). */
export type SpecSemanticRole = 'continuous' | 'grouping_two_levels' | 'grouping_three_plus_levels';

export interface StudyVariable {
  /** The plan variable name AND the analysis dataset's column header AND the additions-profile key. */
  name: string;
  label: string;
  semanticRole: SpecSemanticRole;
  /** Declared, never measured; required for a grouping role (`levelsErrors`, `sap-plan-v2.contract.ts:267-276`). */
  levels?: string[];
  description?: string;
}

const continuous = (name: string, label: string, description?: string): StudyVariable => ({
  name, label, semanticRole: 'continuous', ...(description ? { description } : {}),
});

/** Every column a PRECISE-MED question binds (§10.1 names; levels from the generated data). */
export const STUDY_VARIABLES: readonly StudyVariable[] = Object.freeze([
  continuous('dn_olz_conc', 'Dose-normalised olanzapine concentration', 'olz_ng_ml / olz_dose_mg_day (FR4); week-8 rows only'),
  continuous('delta_homa_ir', 'Change in HOMA-IR from baseline', 'Derived by the Delta rule (annotate mode), on the week-8 row (FR22)'),
  continuous('bmi_baseline', 'Baseline BMI'),
  continuous('site_code', 'Centre code (0 = Krakow, 1 = Malaga)', 'Numeric 0/1 centre code, used as the T4 covariate (FR35, G2)'),
  { name: 'valproate', label: 'Valproate co-medication', semanticRole: 'grouping_two_levels', levels: ['no', 'yes'] },
  { name: 'conc_tertile', label: 'Concentration tertile (within centre)', semanticRole: 'grouping_three_plus_levels', levels: ['low', 'mid', 'high'] },
  { name: 'site', label: 'Centre', semanticRole: 'grouping_two_levels', levels: ['Krakow', 'Malaga'] },
  ...METABOLITE_COLUMNS.map((name) => continuous(name, `Metabolite ${name.replace(/^met_/, '').replace(/_/g, ' ')}`)),
]);

export function variableNamed(name: string): StudyVariable {
  const found = STUDY_VARIABLES.find((v) => v.name === name);
  if (!found) throw new Error(`no study variable named "${name}"`);
  return found;
}

/**
 * One `add` change of `POST semantic-profiles/projects/:p/variables/additions-profile`
 * (`ChangeProjectVariablesDto#changes`, `apps/gateway/src/proxy/dto/change-project-variables.dto.ts:27-31`;
 * parsed by `parseAdd`, `project-variables/variable-changes.ts:95-108`: `label` required, `field` a
 * lowercase `_`-joined key :23, `role` one of `group|continuous_outcome` or null
 * (`variable-edits.ts:28`), `aliases` a list of texts).
 */
export interface ProjectVariableAdd {
  action: 'add';
  field: string;
  label: string;
  role: null;
  aliases: string[];
}

/**
 * Same body shape as MAG4 (`new-model-preset.ts:468-470`): role null, the column header as the only
 * alias. Always the SAME list for both projects, so the organization's additions profile is created
 * by the first call and only SELECTED by the second (`addsAlreadyStored`, `variable-changes.ts:184-192`
 * compares label, role and aliases exactly; `selectStoredAdditions`, `project-variables.service.ts:202-209`).
 */
export function projectVariableChangesOf(variables: readonly StudyVariable[]): ProjectVariableAdd[] {
  return variables.map((v) => ({ action: 'add', field: v.name, label: v.label, role: null, aliases: [v.name] }));
}

/** A spec field as the client authors it: `SapSpecFieldInput`, no `fieldId` (`sap-draft.contract.ts:174`). */
export interface SpecFieldInput {
  name: string;
  label: string;
  semanticRole: SpecSemanticRole;
  levels?: string[];
  description?: string;
  canonicalField: string;
  profilePin: string;
}

/**
 * The live pin must carry the profile's content identity (`configVersionOf`, MAG4's
 * `assertLiveConfigVersion`, `new-model-preset.ts:517-526`); CC18 compares it byte for byte with the
 * project's profile `configVersion` (`cc18-spec-canonical-field.ts`).
 */
export function assertLiveConfigVersion(configVersion: string | undefined): string {
  if (!configVersion || !/\+cid1:[0-9a-f]+$/.test(configVersion)) {
    throw new Error(`a live profile configVersion with a "+cid1:" suffix is required (CC18); got "${String(configVersion)}"`);
  }
  return configVersion;
}

/**
 * `SaveSapDraftBody.dataSpecification` (`sap-draft.contract.ts:153-162`), the WHOLE specification:
 * every field declared WITH `canonicalField` + `profilePin` together (`canonicalPinErrors`,
 * `sap-plan-v2.contract.ts:290-299`; CC19 requires a canonical field on every declared field,
 * `cc19-spec-declared-canonical-required.ts`). No `fieldId`: the server mints it
 * (`parseSapDataSpecificationInput`/`assignFieldId`, `sap-draft.contract.ts:385-428`).
 */
export function specificationBody(variables: readonly StudyVariable[], liveConfigVersion: string): { fields: SpecFieldInput[] } {
  const pin = assertLiveConfigVersion(liveConfigVersion);
  return {
    fields: variables.map((v) => ({
      name: v.name,
      label: v.label,
      semanticRole: v.semanticRole,
      ...(v.levels ? { levels: [...v.levels] } : {}),
      ...(v.description ? { description: v.description } : {}),
      canonicalField: v.name,
      profilePin: pin,
    })),
  };
}

/** `SapTemplatePin` (`sap-plan.contract.ts:78-81`), resolved off `GET .../sap-templates`. */
export interface TemplatePin {
  templateId: OpeningTemplateId;
  templateVersion: string;
}

/**
 * `SapQuestionInputV2` (`sap-draft.contract.ts:188`): the PUT `.../draft/questions/:q` `question`
 * (`SapDraftQuestionBody`, :177-185). Same construction as MAG4's `questionBody`
 * (`new-model-preset.ts:546-561`): bindings by SERVER fieldId (throws on an unknown name — never
 * sends a name where a uuid is required, `fieldBindingErrors` :315-323), `sensitivityAnalyses: []`
 * (`sensitivityAnalysesErrors`, `sap-plan.contract.ts:268-283`, requires the array).
 */
export function questionBody(q: QuestionStub, fieldIdByName: ReadonlyMap<string, string>, pins: ReadonlyMap<OpeningTemplateId, TemplatePin>) {
  const template = pins.get(q.templateId);
  if (!template) throw new Error(`question ${q.key}: no resolved pin for template ${q.templateId}`);
  return {
    text: q.text,
    role: q.role,
    estimand: { ...q.estimand },
    template: { templateId: template.templateId, templateVersion: template.templateVersion },
    bindings: q.bindings.map((b) => {
      const field = fieldIdByName.get(b.variable);
      if (!field) throw new Error(`question ${q.key}: no server fieldId for "${b.variable}"`);
      return { slot: b.slot, field };
    }),
    parameters: { ...q.parameters },
    decisionCriterion: { kind: 'p_at_or_below_alpha' as const },
    sensitivityAnalyses: [] as never[],
  };
}
