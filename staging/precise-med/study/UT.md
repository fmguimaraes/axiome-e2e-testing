# PRECISE-MED Study — Unit Tests (SI-044, tag `STAGE`, ranges UT-STAGE-350…437 and 470…496)

AXI-2904 (epic AXI-2901 — FR19-FR28, NFR3, NFR6, AC9; SI-044/SI-042). Area C of the
PRECISE-MED Demo Pack: the study, SAP and analyses REST toolkit. Run with
`npm run stage:unit` (picks up every `staging/**/*.spec.ts`, including this module's).
Every ID below carries one behaviour (AAA), HTTP mocked at the boundary
(`testSupport.ts`'s `FakeCaller`) — NFR8. Not every `test()` in this module carries
a UT ID; the rest are additional coverage for the same function, visible in each `*.spec.ts`.

**Pre-allocation note.** The story's original pre-allocated block was UT-STAGE-350…399
(50 slots). Review round 1 rework continued past it with UT-STAGE-400…418 and review round 2
rework with UT-STAGE-419…437, so the range this module owns is now **UT-STAGE-350…437**.
Sibling stories allocating `STAGE` IDs must start at UT-STAGE-438 or later. Review round 3
rework uses **UT-STAGE-470…496** (438–468 are a sibling story's renumbering block).

**Fixture provenance (round 3).** `fixtures/expected-results.json` is a verbatim copy of the
real `expected-results.json` regenerated with `centre.CQ2` (axiome-docs branch
`AXI-2904-cq2-expected`, commit `266f4b46`, sha256
`4096e79a3af72f96ef6097c0da916ad0f140ab02846f8e700b34d4d7f289f1dc`); round 2's copy (axiome-docs
`a8a96a80`, sha256 `b15b6bab…0ee5`) lacked `centre.CQ2` and replaced the
hand-shaped `expected-results.sample.json`. Served-row builders in `testSupport.ts` follow the
operation registry's declared output columns, each citing its `operation-registry.ts` line.

## errors.spec.ts

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-350 | stopMismatch carries exit code 1 and names the step. | Pass |
| UT-STAGE-351 | stopBlocked carries exit code 3. | Pass |
| UT-STAGE-352 | a 410 with no successor stops, blocked, naming the route (EC13). | Pass |
| UT-STAGE-353 | withGapInserted appends right after the G21 row, leaving everything else untouched. | Pass |
| 
## config.spec.ts

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-354 | every §10.7 variable present and recorded transport set -> ok config, no flags. | Pass |
| UT-STAGE-355 | a missing credential is named, nothing is called (exit 2 is the caller's to raise). | Pass |
| UT-STAGE-356 | a transport other than "recorded" is refused (NFR3) even with every credential present. | Pass |
| UT-STAGE-357 | --dry-run and --new-study are read independently of their position in argv. | Pass |

## caller.spec.ts

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-358 | DryRunCaller delegates every GET to the reader unchanged. | Pass |
| UT-STAGE-359 | a POST never reaches the network; it is recorded and answered with a synthetic 200. | Pass |
| UT-STAGE-360 | PUT and PATCH are both no-ops too, each recorded with its own method (no write ever reaches the stack). | Pass |

## g2Outcome.spec.ts

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-361 | a well-formed "adjusted" first line is read as adjusted. | Pass |
| UT-STAGE-362 | a missing file (undefined text) defaults to per_centre, never adjusted. | Pass |
| UT-STAGE-363 | a malformed first line also defaults to per_centre, never throws. | Pass |
| UT-STAGE-364 | PRECISE_MED_G2 override wins over the file, in either direction. | Pass |

## compare.spec.ts

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-365 | a statistic within 1e-6 matches; just outside it does not (§10.2). | Pass |
| UT-STAGE-366 | a p-value's tolerance is the larger of 1e-9 and 1e-4 x expected (§10.2). | Pass |
| UT-STAGE-367 | n is exact — no tolerance at all. | Pass |
| UT-STAGE-368 | a delta value (FR22) is held to 1e-9, tighter than a general statistic. | Pass |
| UT-STAGE-369 | compareAll reports the first mismatch only, once (FR28: stop at the first). | Pass |

## contracts.spec.ts

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-370 | the sample seed-manifest fixture validates clean against §10.3. | Pass |
| UT-STAGE-371 | a missing required section (e.g. consortium.copies) is named, and a wrong schemaVersion too. | Pass |
| UT-STAGE-372 | the sample expected-results fixture validates clean against §10.2. | Pass |
| UT-STAGE-373 | a missing question (e.g. Q4 dropped) is named by key. | Pass |

## questions.spec.ts

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-374 | the main plan holds exactly README §6's five questions, in order. | Pass |
| UT-STAGE-375 | RETIRED round 3 — replaced by UT-STAGE-472/473 (`centrePlanQuestions`, CQ2 when G2 is adjusted). | — |
| UT-STAGE-376 | RETIRED round 3 — `q3Covariates` removed (T4 takes one covariate, lead decision 2026-12-06); see UT-STAGE-471. | — |

## plans.spec.ts

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-377 | createProject posts to /projects as lead and returns the new id. | Pass |
| UT-STAGE-378 | createProjectAndQuestions adds every question stub in order and tracks each id. | Pass |
| UT-STAGE-379 | declareVariables posts parseAdd-valid adds (`action`, `label`, `role:null`, `aliases`) to the additions-profile route (AXI-2816), never /extensions, and returns the live configVersion (round 3). | Pass |
| UT-STAGE-380 | finaliseBeforeData stops (EC1, exit 1) when the finalise response reads after_data, never proceeding. | Pass |
| UT-STAGE-381 | finaliseBeforeData records sapVersionId and planTiming = before_data on success. | Pass |

## dataOperations.spec.ts

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-382 | linkDataset posts as lead (FR19), accepts 201; a 403 is EC3's named stop condition, never retried. | Pass |
| UT-STAGE-383 | unionDatasets sends preview {datasetIds, mode}, save {querySpec{datasetVersionIds}}, materialize {name, outputStrategy} as lead and returns the materialized datasetId (round 2). | Pass |
| UT-STAGE-384 | deltaRunBody is a DELTA difference run in annotate mode on the baseline snapshot referent, with ruleId and no operationId (round 2). | Pass |
| UT-STAGE-385 | assertExpectedN never filters silently (EC9) — it throws naming both values. | Pass |

## governedJoin.spec.ts

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-386 | joinRunBody carries ruleId, runKind JOIN, snapshot referents and the snake_case join params (round 2). | Pass |
| UT-STAGE-387 | a join refusal is the SUCCEEDED run's summaryJson.join.verdict blocked — it stops the run exit 3 naming the reason (EC10, round 2). | Pass |
| UT-STAGE-388 | verifyJoinResultShape checks row count AND every partner column present (FR23). | Pass |

## launch.spec.ts

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-389 | launchQuestion returns the one launched run's id; a non-empty `refused` stops it. | Pass |
| UT-STAGE-390 | readResultPage always requests page=1 (EC12) and settles once ready. | Pass |
| UT-STAGE-391 | assertVerdict reads the question's PLAN verdict off the SAP verdicts route, matched by question id (FR24: Q1 met, Q4 not_tested; round 2). | Pass |

## workflows.spec.ts

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-392 | saveAsWorkflow posts an evidence-kind source and returns the templateId; ok:false stops blocked (round 2). | Pass |
| UT-STAGE-393 | a must-contain refusal (EC17) stops blocked (exit 3); ok:true returns the prefilled `launch` request; a missing launch is a mismatch (round 2). | Pass |
| UT-STAGE-394 | ensureWeek8Snapshot reuses an existing snapshot whose filters are exactly [timepoint eq week8] (NFR6, round 2). | Pass |
| UT-STAGE-395 | ensureWeek8Snapshot lists with page=1 (EC12), then posts {viewAnalysisId, filters: [week8]} to /view-analyses/snapshots (round 2). | Pass |

## trace.spec.ts

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-396 | "ALL VALUES MATCH" only for a non-empty comparison with no mismatch; null or empty reads NO VALUES COMPARED (AC9, round 2 item 4). | Pass |
| UT-STAGE-397 | a mismatch names the value id, expected and actual, never a generic message — and always wins over the empty check. | Pass |
| UT-STAGE-398 | writeRunTrace refuses to write a trace holding secret-shaped text (NFR4). | Pass |
| UT-STAGE-399 | writeRunTrace writes run/run-trace.json under the precise-med dir (§10.4). | Pass |

## errors.spec.ts (reviewer fix, round 1)

| UT ID | Behaviour | Result |
| --- | --- | --- |
| UT-STAGE-400 | FR38 — an exit-3 refusal records a gap (G22+) before the run exits. | Pass |
| UT-STAGE-401 | a value stop (exit 1) records NO gap — it names a difference the run already reports. | Pass |

## AXI-2904 rework (review round 1) — Blocking finding 1 ("compared but never read back") and finding 3 ("snapshot vs. dataset id")

| UT ID | File | Behaviour | Result |
| --- | --- | --- | --- |
| UT-STAGE-402 | governedJoin.spec.ts | resolveBaselineSnapshotId stops when the dataset has no view-analysis in this project (finding 3: never guessed). | Pass |
| UT-STAGE-403 | dataOperations.spec.ts | readDeltaValuesBySubject sends a flat filters array [{column: timepoint, operator: eq, value: week8}] and reads delta_homa_ir (round 2). | Pass |
| UT-STAGE-404 | dataOperations.spec.ts | readDeltaValuesBySubject never defaults a missing delta column — reads undefined (EC9/FR28). | Pass |
| UT-STAGE-405 | compare.spec.ts | withinTolerance never matches when either side is undefined (tightens UT-STAGE-396's gap). | Pass |
| UT-STAGE-406 | compare.spec.ts | normalizedStatistic reduces U to an orientation-independent value (lead instruction 2026-12-06). | Pass |
| UT-STAGE-407 | served.spec.ts | compareCorrelation (Q1/T3) reads the one stats.correlation_matrix cell — match path (round 2). | Pass |
| UT-STAGE-408 | served.spec.ts | compareCorrelation mismatches on a wrong rho, a missing page, and a stats.correlation-only page (round 2). | Pass |
| UT-STAGE-409 | served.spec.ts | compareMannWhitney (Q2) matches both U orientations against pValue.asymptotic, real file values. | Pass |
| UT-STAGE-410 | served.spec.ts | compareMannWhitney mismatches a served exact p — asymptotic is the served convention (round 2). | Pass |
| UT-STAGE-411 | served.spec.ts | comparePartialCorrelation (Q3/T4) matches the one row against the `bmi` spearman entry (round 2; round 3: `bmi`, never `bmi_site`). | Pass |
| UT-STAGE-412 | served.spec.ts | comparePartialCorrelation mismatches a row holding the pearson values (round 2). | Pass |
| UT-STAGE-413 | served.spec.ts | compareKruskalWallis + compareDunnPosthoc (Q4/T2) match every real stratum and pair. | Pass |
| UT-STAGE-414 | served.spec.ts | compareDunnPosthoc mismatches when a group pair is missing from the served rows — mismatch path. | Pass |
| UT-STAGE-415 | served.spec.ts | compareCorrelationMatrix (Q5/T5) matches all 32 real cells. | Pass |
| UT-STAGE-416 | served.spec.ts | compareCorrelationMatrix mismatches when a cell is absent from the served rows — mismatch path. | Pass |
| UT-STAGE-417 | procedure.spec.ts | compareDeltas matches served deltas within 1e-9, and mismatches a missing subject (finding 1a, FR22). | Pass |
| UT-STAGE-418 | RETIRED round 3 — `q3ExpectedVariant` removed; Q3 is always the `bmi` variant (UT-STAGE-491). | — |

`governedJoin.spec.ts`'s UT-STAGE-386/387 were rewritten in place (same ids, new scripted
behaviour) to assert `referentSources` carries `{snapshotId, key}` — never `{datasetId, key}` —
with the anchor's snapshot repeated at the top-level `snapshotId` (finding 3, AXI-1506).

## Review round 2 rework (UT-STAGE-419…437)

Every fixture below is derived from the real backend source or the real `expected-results.json`
(file:line in each `*.spec.ts` header).

| UT ID | Spec | Behaviour | Result |
| --- | --- | --- | --- |
| UT-STAGE-419 | served.spec.ts | compareMannWhitney reads CQ1 from the real shape (nByLevel Krakow/Malaga, U, pValue {asymptotic, exact}). | Pass |
| UT-STAGE-420 | served.spec.ts | comparePartialCorrelation fails closed on a served operationParams.method other than spearman. | Pass |
| UT-STAGE-421 | served.spec.ts | compareDunnPosthoc matches a pair served as (groupB, groupA). | Pass |
| UT-STAGE-422 | served.spec.ts | compareKruskalWallis mismatches a stratum served twice. | Pass |
| UT-STAGE-423 | served.spec.ts | compareCorrelationMatrix matches a cell served as (variable, reference). | Pass |
| UT-STAGE-424 | dataOperations.spec.ts | runDeltaRule resolves the rule, submits as lead, waits for SUCCEEDED and reads the rule_derived snapshot's dataset. | Pass |
| UT-STAGE-425 | dataOperations.spec.ts | runDeltaRule stops on a FAILED run, naming the server's status message. | Pass |
| UT-STAGE-426 | dataOperations.spec.ts | readDeltaValuesBySubject stops when totalCount exceeds the rows served. | Pass |
| UT-STAGE-427 | dataOperations.spec.ts | queryDatasetRows polls "No ready ingestion", stops at once on any other 400. | Pass |
| UT-STAGE-428 | governedJoin.spec.ts | runGovernedJoin submits as lead and returns the run id + joined dataset. | Pass |
| UT-STAGE-429 | governedJoin.spec.ts | pickBaselineSnapshot takes the v1 filters:[] snapshot, never the newest or a rule_derived one. | Pass |
| UT-STAGE-430 | procedure.spec.ts | withEvidence turns an empty comparison into one never-matching noValuesCompared value. | Pass |
| UT-STAGE-431 | procedure.spec.ts | questionTraceEntry / workflowRerunTraceEntry read match false on an empty comparison. | Pass |
| UT-STAGE-432 | procedure.spec.ts | questionTraceEntry fills evidence.viewAnalysisId from the page's analysisId and the plan verdict by question. | Pass |
| UT-STAGE-433 | launch.spec.ts | waitForVerdicts returns the SAP question views once settled, fails fast on a failed question. | Pass |
| UT-STAGE-434 | launch.spec.ts | verdictsSettled needs every question finished, no pending verdict, and at least one question. | Pass |
| UT-STAGE-435 | launch.spec.ts | readAnalysisEvidence returns the first evidence id + currentVersion.versionNumber, null when none. | Pass |
| UT-STAGE-436 | workflows.spec.ts | launchAppliedWorkflow posts the prefilled launch unchanged; ok:false stops blocked. | Pass |
| UT-STAGE-437 | workflows.spec.ts | isWeek8Snapshot matches exactly [timepoint eq week8], never the round-1 object shape or a rule_derived row. | Pass |

## Review round 3 rework (UT-STAGE-470…496)

Blocking class: the SAP question-planning body was shaped against an invented contract. Every
planned-question body is now checked against `testSupport.ts:sapQuestionInputV2Problems`, a test-side
mirror of the server's v2 question validators (each rule cites its
`axiome-back/libs/contracts/src/sap/sap-plan.contract.ts` / `sap-plan-v2.contract.ts` /
`sap-draft.contract.ts` line), and against the exact slot -> variable map of
`opening-template.catalog.ts`. UT-STAGE-481 proves the mirror refuses the round-2 body.

| UT ID | File | Behaviour | Result |
| --- | --- | --- | --- |
| UT-STAGE-470 | contracts.spec.ts | validateExpectedResults names a missing `centre.CQ2`. | Pass |
| UT-STAGE-471 | questions.spec.ts | Q3 binds exactly one `adjustFor`, `bmi_baseline` (never `site_code`). | Pass |
| UT-STAGE-472 | questions.spec.ts | centrePlanQuestions(adjusted) holds CQ1 and CQ2; CQ2 = T4 x dn_olz_conc, y delta_homa_ir, adjustFor site_code. | Pass |
| UT-STAGE-473 | questions.spec.ts | centrePlanQuestions(per_centre) holds exactly CQ1 (EC6). | Pass |
| UT-STAGE-474 | variables.spec.ts | planQuestion emits Q1 as a contract-valid T3@0.2 body (x dn_olz_conc, y delta_homa_ir). | Pass |
| UT-STAGE-475 | variables.spec.ts | planQuestion emits Q2 as T1@0.2 (groupingColumn valproate, outcome delta_homa_ir). | Pass |
| UT-STAGE-476 | variables.spec.ts | planQuestion emits Q3 as T4@0.2 adjusted for bmi_baseline only. | Pass |
| UT-STAGE-477 | variables.spec.ts | planQuestion emits Q4 as T2@0.2 with `parameters.stratifyBy = {column: valproate}`. | Pass |
| UT-STAGE-478 | variables.spec.ts | planQuestion emits Q5 as T5@0.2 (16 metabolites on references, delta_homa_ir + dn_olz_conc on y, familyScope global). | Pass |
| UT-STAGE-479 | variables.spec.ts | planQuestion emits CQ1 as T1@0.2 by site. | Pass |
| UT-STAGE-480 | variables.spec.ts | planQuestion emits CQ2 as T4@0.2 adjusted for site_code. | Pass |
| UT-STAGE-481 | variables.spec.ts | the contract mirror refuses the round-2 invented body on every field. | Pass |
| UT-STAGE-482 | variables.spec.ts | questionBody throws when a bound variable has no server fieldId. | Pass |
| UT-STAGE-483 | variables.spec.ts | specificationBody: canonicalField + live profilePin on every field, levels only on grouping, no fieldId; refuses a pin without `+cid1:`. | Pass |
| UT-STAGE-484 | variables.spec.ts | projectVariableChangesOf builds parseAdd-valid adds keyed on the column header. | Pass |
| UT-STAGE-485 | plans.spec.ts | declareVariables skips the write when the contract already carries every variable (re-run). | Pass |
| UT-STAGE-486 | plans.spec.ts | declareVariables stops on a contract without a `+cid1:` configVersion. | Pass |
| UT-STAGE-487 | plans.spec.ts | saveSpecification PUTs the whole specification and captures every server fieldId. | Pass |
| UT-STAGE-488 | plans.spec.ts | saveSpecification stops when a declared variable comes back with no fieldId. | Pass |
| UT-STAGE-489 | plans.spec.ts | resolveTemplatePins pins 0.2 off the served catalog; stops blocked (exit 3) when 0.2 is not served. | Pass |
| UT-STAGE-490 | plans.spec.ts | resolveTemplatePins stops on an undeclared slot (e.g. `partners`) or a role the slot does not admit. | Pass |
| UT-STAGE-491 | procedure.spec.ts | compareQuestions compares Q3 against `variants.bmi`; the `bmi_site` values mismatch. | Pass |
| UT-STAGE-492 | procedure.spec.ts | compareQuestions compares CQ2 against `centre.CQ2.spearman` (pearson values mismatch) and only the planned keys. | Pass |
| UT-STAGE-493 | procedure.spec.ts | isCentreKey routes CQ1/CQ2 to the centre project. | Pass |
| UT-STAGE-494 | served.spec.ts | comparePartialCorrelation reads CQ2 against the real `centre.CQ2` spearman values. | Pass |
| UT-STAGE-495 | dataOperations.spec.ts | unlinkDataset sends DELETE as lead, accepts 204, stops otherwise. | Pass |
| UT-STAGE-496 | caller.spec.ts | DryRunCaller.delete is a recorded no-op. | Pass |

## AXI-2908 (Area G — live run) — `UT-STAGE-504`

Run: `npx tsx --test $(find staging/precise-med/study -name '*.spec.ts')` — 137/137 pass (2026-12-06).

| ID | File | Behaviour | Status |
| --- | --- | --- | --- |
| UT-STAGE-504 | procedure.spec.ts | resultPageDeepLink is the front ResultPage route `/projects/:p/runs/:r` (`axiome-front/src/App.tsx:434`), never the gateway `/result-page` read route | Pass |
