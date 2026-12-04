# AXI-2414 Guided Wizard Follow-up: W5 E2E run (2026-12-01)

Stack: an isolated per-run compose stack (`axi2414w5`, fresh database) serving `main` as of 2026-12-01. It never used the shared demo gateway or frontend, and it never wrote to the demo DB.
Run mode: one spec at a time, `--workers=1`, recorded LLM transport. Logs and traces stay out of the repo (traces carry a bearer token).

## AXI-2855 update (2026-12-01, this pass)

Re-realigned against current `main`, which now includes AXI-2854 ("Result page: one
bracket source per figure" — the doubled-Dunn-bracket defect this report previously
filed as AXI-2845 is fixed; AXI-2406.2's `drawn.shapes === 3 * dunn.rows.length` now
passes unmodified). Five specs got spec fixes to match later-story intent (AXI-2642,
AXI-2643, AXI-2453, AXI-2349's server-side slot re-check, and the AXI-2327
fresh-browser-context sign-in pattern); two
failures were investigated and found to be genuine product issues, NOT spec drift,
and were **reported, not edited around** (see "New findings" below). Full run below
is against a **freshly reset** stack (`docker compose -p axi2414w5 down -v && up -d`,
MinIO buckets re-created) — a prior same-session rerun of AXI-2407.5 showed a false
failure caused by cross-run LLM/dedup state on a long-lived stack, not by the code;
it disappeared on the fresh stack and is not a real defect.

**Review-gate rework (AXI-2855, 2026-12-01):** AXI-2409.2 was made SELF-CONTAINED — it now
seeds the `C5-unobserved` declaration in its own `beforeAll` (the AXI-2407/AXI-2408 pattern)
instead of inheriting AXI-2407's declaration off the shared dataset; and AXI-2413's one-line
`groups`-slot fix is re-justified against AXI-2349 (below). **Not yet re-run:** 2409's
self-contained form has not been executed in isolation on this pass — the authoritative serial
E2E run that verifies it happens later, in the epic's final run.

## Results per spec (authoritative run, fresh stack, file order, `--workers=1`)

Specs use serial describes, so the first failure in a file stops the rest of it ("did not run").

| Spec | Passed | Failed | Did not run | Failing test | Triage |
| --- | --- | --- | --- | --- | --- |
| AXI-2406 chart presets | 10 | 0 | 0 | — | Fixed: 2406.6 now asserts `group_comparison`/"Default chart: group comparison" (AXI-2642). AXI-2845/AXI-2854 bracket-doubling defect confirmed fixed on main. |
| AXI-2407 restrictTo | 10 | 1 | 0 | 2407.9 `recording_missing` | Environment: no LLM recording for the fresh tenant's vocabulary (last test in file, non-blocking) |
| AXI-2408 stratifyBy | 8 | 1 | 1 | 2408.5 `INTENT_REFUSED` (I05) instead of a graceful refused panel | **Product gap, reported below — not fixed.** 2408.1 fixed to match AXI-2643's single-run model; blocks 2408.8 |
| AXI-2409 T2 groups | 7 | 1 | 0 | 2409.6 `recording_missing` | Environment: no LLM recording for the fresh tenant's vocabulary (last test in file, non-blocking). 2409.2 fixed to match AXI-2453's narrowing, now seeding its own `C5-unobserved` declaration so it is self-contained |
| AXI-2410 display labels | 4 | 0 | 2 skipped | — | 2410.1 and 2410.2 are manual by design (unchanged) |
| AXI-2411 post-hoc choice | 7 | 1 | 2 | 2411.5b: `microbiote_igg4_cer_228` is "not a continuous column" | **Product defect, reported below — not fixed.** Blocks 2411.6/2411.7 |
| AXI-2412 variant + evidence | 9 | 0 | 0 | — | Fixed: 2412.7 now opens a fresh, empty-storageState browser context (AXI-2327's `fresh(browser)` pattern) before the Reviewer signs in |
| AXI-2413 no-question title | 3 | 0 | 0 | — | Fixed: `T1_SLOTS` now sends the `groups` answer. T1's `groups` is a non-defaultable `levels_of` slot, required by AXI-2349's server-side slot re-check (`WIZ_SLOT_MISSING`); not a regression (Mann–Whitney = exactly two groups). |

**41 passed / 4 failed / 3 did not run**, across 8 files, 51 tests total.

## Spec fixes on this branch (AXI-2855), each checked against the later story's intent
1. **AXI-2406.6** — chart type/caption changed `box_plot`/"Default chart: box plot" →
   `group_comparison`/"Default chart: group comparison". Confirmed intentional:
   axiome-back `7f83fa16` and axiome-front `33f18929` ("AXI-2642 - Recommended chart
   types group_comparison and stratified_posthoc") move Kruskal-Wallis's
   `defaultChart` from `COMPARISON_BOX_CHART` to `groupComparisonChart(...)`.
2. **AXI-2408.1** — fully rewritten to assert exactly one KW + one Dunn node bound via
   `roleBindings.featureColumn`, a single filter chain, `declaredFamily.familySize=1`,
   and no `facetColumn`/single unfaceted panel. Confirmed intentional: axiome-back
   `70052228` ("AXI-2643 - Stratified post-hoc compiles to one Dunn run") removed the
   old per-stratum branch-fan model (`independentBranches`, `facetColumn`) in favour of
   a single run with a per-reference feature-column pivot.
3. **AXI-2409.2** — asserts the T2 default comparison set (no `groups` named) now
   compiles the SAME filtered plan (same `planId`) as naming all 4 observed levels
   explicitly, and that both carry one `in` filter (`comparisonSetNarrows` true for
   either). This holds because `cluster_selon_acr_eular_2019` DECLARES a 5th, zero-row
   level (`C5-unobserved`) beside the 4 the CSV carries, making the observed set a strict
   subset of the declared set. **Self-contained (review rework):** this spec's own
   `beforeAll` now seeds that declaration directly in
   `organization_svc.dataset_semantic_declarations` (the AXI-2407/AXI-2408 pattern), so
   the assertion is true in isolation and no longer depends on AXI-2407 having run first
   on the shared dataset. Confirmed intentional: axiome-back `9b45949e` ("AXI-2453 - T2
   default comparison set = declared levels that are observed; observed-not-declared
   narrowed away"), condition in `opening-template.comparison-set.ts#comparisonSetNarrows`.
4. **AXI-2412.7** — the default `page` fixture carries the `setup` project's admin
   storageState (AXI-1264 FR12); signing in as a second person (`reviewer`) on that
   page redirected away from `/login` before it ever submitted credentials. Fixed by
   opening a fresh `browser.newContext({ storageState: { cookies: [], origins: [] } })`
   for that one test — the exact pattern already used by `AXI-2327-result-page.spec.ts`
   (`fresh(browser)`) for the same "second person, same file" shape. This is a harness
   drift fix, not a behavior-intent question — no later story changed sign-in.

5. **AXI-2413** — `T1_SLOTS` now sends `{ slot: 'groups', value: ['F','M'] }`. On the first
   fresh-DB W5 run every AXI-2413 test failed with `groups: no answer was given`
   (`WIZ_SLOT_MISSING`, `wizard-answers.validator.ts:219` `slotSetViolations`, added by
   AXI-2349). T1 declares `groups` as a `levels_of` slot kind
   (`opening-template.catalog.ts` `T1_SLOT_KINDS`), which is NOT in the validator's
   `KINDS_WITH_DEFAULT` (`level_set_of`, `choice`), so a T1 wizard launch must answer it —
   unlike T2's defaultable `level_set_of`. This is correct product behaviour (Mann–Whitney
   compares exactly two groups), not a regression, so the slot was added.

No other spec needed a change; AXI-2410 passes unmodified.

## New findings (investigated, NOT spec-edited — reported per the task's "stop and report" rule)

### 1. AXI-2411.5b — genuine, pre-existing product defect in `StructureProfilerService.detectTimepoint` (not AXI-2390)
Root cause confirmed directly (printed the anchored dataset's own profiled column
types): `microbiote_igg4_cer_228` profiles as `type: "timepoint"` with its 24 distinct
*values* turned into `categories`, which drops it from BOTH `continuous` and
`grouping` candidates (`opening-template.columns.ts`'s `columnRolesOf`), so T2's
`T2.outcome` guard correctly refuses it as "not a continuous column".

This is **not** AXI-2390's qualifier pivot: this project has no semantic profile
configured at all (`organization_svc.project_semantic_profiles` and
`organization_semantic_profile_defaults` are both empty for this tenant/workspace),
and the qualifier registry's own notes scope it to the "Tableau 2" dataset, a
different fixture (`mag4-final-tableau2-synthetic.csv`, AXI-2856's sibling story),
not `opening-templates-paul-header.csv`.

The real cause: `StructureProfilerService.detectTimepoint`
(`apps/organization-service/src/guided-analysis/profiling/structure-profiler.service.ts:45`)
picks the dataset's second column (`dataset.columns[1]`) as a fallback "timepoint
variable" whenever **no column name** matches `/time|visit|timepoint|tp/i` — which is
every non-longitudinal dataset. In this fixture, `patient_id` is column 0 and
`microbiote_igg4_cer_228` happens to be column 1, so it is forced into `type:
'timepoint'` for no reason connected to its content. This is a pre-existing gap in
the original `StructureProfilerService` (unchanged since AXI-1458's spike,
confirmed via `git log`), silently corrupting the type of an arbitrary column of
**any** wide, non-longitudinal dataset through the exact same `/guided-analysis/profile`
endpoint `anchorDataset()` (and axiome-front's `loadProjectDatasets.ts`) use in
production. It is not something AXI-2411 or any later story intended — recommend a
follow-up story to make the fallback refuse to guess (or fall back to "no timepoint
variable" / `undefined`) rather than mislabeling an arbitrary column.
**Repro:** POST the anchored dataset payload (columns `patient_id`,
`microbiote_igg4_cer_228`, `microbiote_igg4_mag4_27`, …) to
`/api/v1/guided-analysis/profile`; the returned `variables` array types
`microbiote_igg4_cer_228` as `"timepoint"`.

### 2. AXI-2408.5 — genuine, pre-existing product gap: no domain-widening for `stratifyBy`'s own column
EC31/D30's "one empty stratum is a refused panel" scenario fails to compile at all
(`INTENT_REFUSED`, rule `I05`: `"filter value 'REF-unobserved-1' is not in the
category domain of column 'reference'"`) instead of reaching a graceful run-time
refused-panel state. Traced through `intent-rules.ts`, `opening-template.compiler.ts`
(`withRestrictToDomain`), and `opening-template.columns.ts`: AXI-2407's EC32 fix
(`withRestrictToDomain`) widens I05's judged domain for the `restrictTo` column only
(declared-but-unobserved levels admitted), but **no equivalent widening exists for the
`stratifyBy` column itself** — so a declared-but-unobserved stratum level is refused
at compile time rather than reaching AXI-2408's own designed "empty panel" behavior.
This looks like a genuine pre-existing gap in the original AXI-2408 story (the I05
domain check predates it and was never widened for this parameter), not something
AXI-2643 (which this story otherwise fixed 2408.1 against) changed or regressed.
Fixing it needs a `stratifyBy`-column domain-widening function mirroring
`withRestrictToDomain`, which is a backend change out of scope for an E2E-realignment
story. Recommend a follow-up story. This also blocks 2408.8 ("did not run").

### 3. LLM recordings — not attempted, by design (dataset-ID-in-prompt non-reproducibility)
`2407.9`, `2408.8` (blocked by #2, not reached), `2409.6`, `2411.6` (blocked by #1, not
reached) all fail (or would fail) with `recording_missing`. Diffed two
`llm-debug/pending/*.request.json` payloads for the `intent-prefill` call site
(confirmed again on this pass, two near-identical files differing in exactly one
field): the dataset's own randomly-generated `datasetId` is embedded directly inside
the LLM prompt's JSON content, and that value is part of what `requestSha256` keys
on. Every fresh ingestion (including a fresh-stack E2E run) assigns a new random
`datasetId`, so a recording made against today's `datasetId` can **never** match a
future run's `requestSha256` — recording any of these would be wasted effort per the
task's own instruction. No blind subagent was spawned for any pending payload this
pass. Recommend the `intent-prefill` call site stop embedding the dataset UUID inside
the hashed prompt content (or hash it separately), so a recording can be reused.

## Golden checks
- **AC56 (slide2_Q1, stratified T2): matches.** These values were read from the result-page API of run GR-e7d80e6d on the isolated stack, which used the synthetic reference fixture, not the real data.
  - Kruskal-Wallis p: ENT 059 = 0.003927 (H=11.08), CER 229 = 0.009269 (H=9.36), CER 215 et 234 = 0.1805 (n.s.).
  - Dunn, Holm-adjusted p:
    - ENT 059: HD vs IgG4-RD 0.0217, IgG4-RD vs SD 0.0217, HD vs SD 0.967.
    - CER 229: 0.0378, 0.0378, 0.934.
    - CER 215 et 234: 0.437, 0.211, 0.325.
  - One answer sentence per stratum (n=46).
  - Not re-derived independently.
- **AC60 slide 3 (slide3_clusters, slide3_heatmap): DONE 2026-12-04 (AXI-2856).** See
  `reports/AXI-2414/2026-12-04-axi2856-golden-recheck/README.md` — slide3_clusters matches the
  reference exactly (H=4.871, p=0.1815, n=23, no Dunn, log y); slide3_heatmap matches on rows/
  rho/p/chart shape but NOT on the BH-adjusted q (0.095 obtained vs 0.054 reference — a per-run
  vs per-reference correction-family discrepancy, documented there, not resolved here). The
  Mann-Whitney sub-check (p=0.371) is out of scope for AXI-2856 and was not re-derived; the
  synthetic fixture's semantic profile refuses its grouping column.

## Manual-E2E residue (needs human eyes or recordings)
- 2410.1 and 2410.2.
- 2409.7, 2408.9, 2412.8 (the slide-3 visual).
- The UI scenarios that depend on LLM recordings: 2407.9, 2408.8, 2409.6, 2411.6.
