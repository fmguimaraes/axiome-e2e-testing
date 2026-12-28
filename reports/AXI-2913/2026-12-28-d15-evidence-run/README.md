# AXI-2913 acceptance run (AXI-3194 — FR130, FR131, AC21)

Generated 2026-12-28T06:23:15.975Z from the Playwright JSON results of one run of `stacks/axi2913-acceptance/run.sh`.
Isolated throwaway stack (compose project `axi2913acc`), schema by migrations only, recorded LLM transport, no model key.
A failing scenario is reported as failing: no retry (`--retries=0`), no known-failures ledger (NFR18).

## Service commits

| Service | Commit |
|---|---|
| axiome-back | `b412ce3655d290428b4bc22d18f0396867f532db` |
| axiome-front | `a932f05d258809861840a3a7e5898fa68e31b62a` |
| axiome-bio-compute | `d2630c03d8a9ade8f2398408dc3d7b72e3ecda30` |
| axiome-e2e-testing | `fde8536deac77ffbd4c13d291a16d6eae9407e25` |

## Totals: 63 pass · 19 fail · 24 fixme · 111 skip (217 scenarios)

| Spec | pass | fail | fixme | skip |
|---|---|---|---|---|
| setup/auth.setup.ts | 2 | 0 | 0 | 0 |
| AXI-2913/AXI-2933-replication-rules.spec.ts | 0 | 0 | 0 | 5 |
| AXI-2913/AXI-2935-survival-route.spec.ts | 4 | 0 | 0 | 0 |
| AXI-2913/AXI-2936-diagnostic-accuracy.spec.ts | 1 | 2 | 0 | 7 |
| AXI-2913/AXI-2937-two-categorical-route.spec.ts | 8 | 0 | 0 | 0 |
| AXI-2913/AXI-2938-multi-outcome-screen.spec.ts | 1 | 1 | 0 | 2 |
| AXI-2913/AXI-2939-microbiome-community.spec.ts | 9 | 0 | 0 | 0 |
| AXI-2913/AXI-2940-change-trajectory-routes.spec.ts | 1 | 2 | 0 | 12 |
| AXI-2913/AXI-2941-de-holdout-enrichment-routes.spec.ts | 0 | 1 | 0 | 9 |
| AXI-2913/AXI-2942-method-choices.spec.ts | 6 | 0 | 0 | 0 |
| AXI-2913/AXI-2943-classify-and-surfaces.spec.ts | 0 | 1 | 0 | 7 |
| AXI-2913/AXI-2943-derive-classify-latent-steps.spec.ts | 0 | 1 | 0 | 5 |
| AXI-2913/AXI-2945-clinical-questions.spec.ts | 0 | 1 | 14 | 4 |
| AXI-2913/AXI-2945-flow-questions.spec.ts | 0 | 1 | 4 | 4 |
| AXI-2913/AXI-2945-microbiome-questions.spec.ts | 0 | 1 | 1 | 3 |
| AXI-2913/AXI-2945-question-coverage-report.spec.ts | 7 | 0 | 0 | 0 |
| AXI-2913/AXI-2945-rnaseq-questions.spec.ts | 0 | 0 | 4 | 0 |
| AXI-2913/AXI-2945-route-questions.spec.ts | 1 | 1 | 0 | 17 |
| AXI-2913/AXI-3194-spec-rules-in-library.spec.ts | 2 | 0 | 0 | 0 |
| AXI-2913/AXI-3194-usage-events.spec.ts | 5 | 0 | 0 | 0 |
| AXI-2913/AXI-3195-replication-facts.spec.ts | 0 | 0 | 0 | 7 |
| AXI-2913/AXI-3196-b11-workflow-replay.spec.ts | 0 | 1 | 0 | 3 |
| AXI-2913/AXI-3197-b14-ancova-workflow-replay.spec.ts | 0 | 1 | 0 | 3 |
| AXI-2913/AXI-3198-b16-join-workflow.spec.ts | 0 | 1 | 0 | 4 |
| AXI-2913/AXI-3199-guided-tost-mi-bootstrap.spec.ts | 6 | 1 | 0 | 3 |
| AXI-2913/AXI-3200-guided-pc1-variable-selection.spec.ts | 3 | 0 | 0 | 0 |
| AXI-2913/AXI-3202-template-verdict.spec.ts | 3 | 0 | 1 | 1 |
| AXI-2913/AXI-3203-comparability-facts-writer.spec.ts | 0 | 0 | 0 | 7 |
| AXI-2913/AXI-3204-handoff-multiplicity-b6-empty-covariates.spec.ts | 2 | 1 | 0 | 3 |
| AXI-2913/AXI-3205-classify-rules-workspace-scope.spec.ts | 2 | 1 | 0 | 2 |
| AXI-2913/AXI-3213-chart-qc-tenancy.spec.ts | 0 | 1 | 0 | 3 |

## Every scenario

| Spec | Scenario | Result | First error / BLOCKED reason | Question reading |
|---|---|---|---|---|
| auth.setup.ts | authenticate admin | pass |  |  |
| auth.setup.ts | authenticate user | pass |  |  |
| AXI-2933-replication-rules.spec.ts | AXI-2933 A12-8 (FR66) — offers matching published replication rules resolved server-side from the run | skip | AXI-2933 env (credentials, workspace, project, run) not set |  |
| AXI-2933-replication-rules.spec.ts | AXI-2933 A12-9 (FR66, FR63, FR65) — running an offered rule shows the branch taken and its sentence | skip | AXI-2933 env (credentials, workspace, project, run) not set |  |
| AXI-2933-replication-rules.spec.ts | AXI-2933 A12-10 (FR64) — a one-branch rule is offered as always not assessable and records it with its reason | skip | AXI-2933 env (credentials, workspace, project, run) not set |  |
| AXI-2933-replication-rules.spec.ts | AXI-2933 A12-11 (FR64, NFR4) — with no declared alpha the run refuses naming stat_result_alpha | skip | AXI-2933 env (credentials, workspace, project, run) not set |  |
| AXI-2933-replication-rules.spec.ts | AXI-2933 A12-12 (FR35) — a reader without the run permission reads offers but gets no Run button | skip | AXI-2933 env (credentials, workspace, project, run) not set |  |
| AXI-2935-survival-route.spec.ts | AXI-2935.1 AC17 — B6 is offered with a time, event and grouping clarification slot | pass |  |  |
| AXI-2935-survival-route.spec.ts | AXI-2935.2 AC17, FR81 — no covariates: Kaplan-Meier + a chained log-rank, no Cox, and both run green | pass |  |  |
| AXI-2935-survival-route.spec.ts | AXI-2935.3 AC18, FR82 — one or more covariates: adds a Cox sensitivity re-estimate, and it runs green too | pass |  |  |
| AXI-2935-survival-route.spec.ts | AXI-2935.4 EC — a grouping column with fewer than 2 observed levels refuses by name, no plan | pass |  |  |
| AXI-2936-diagnostic-accuracy.spec.ts | AXI-2936.1 (A15-1, FR83) — B8 is offered with marker/grouping/positive-group/method clarification slots | pass |  |  |
| AXI-2936-diagnostic-accuracy.spec.ts | AXI-2936.2 (A15-2, FR83) — each cut-off method compiles its matching stats.cutoff_* operation and runs green | fail | Error: n2: {"nodeId":"GR-522c4e25__n2","status":"FAILED","inputFingerprint":"sha256:fcc7e6d51160247ab695dbbade056d60d1bdce72545cc6413d384ab11ea79153","artifactHash":null,"error":"valueColumns is required to execute a grouped comparison run"} expect(received).toMatch(expected) |  |
| AXI-2936-diagnostic-accuracy.spec.ts | AXI-2936.3 (A15-3, FR85) — a declared second marker adds a paired AUC comparison on the same subjects, and runs green | skip |  |  |
| AXI-2936-diagnostic-accuracy.spec.ts | AXI-2936.4 (A15-5) — "reference" method with no referenceGroup refuses by name, no plan | skip |  |  |
| AXI-2936-diagnostic-accuracy.spec.ts | AXI-2936.5 (A15-5) — a grouping column with fewer than two observed levels refuses by name, no plan | skip |  |  |
| AXI-2936-diagnostic-accuracy.spec.ts | AXI-2936.6 (A15-4, EC28, AC2) — every published same-unit rule for the marker is offered, none preselected | fail | Error: fixture rule must pass the FR9 gate expect(received).toBe(expected) // Object.is equality |  |
| AXI-2936-diagnostic-accuracy.spec.ts | AXI-2936.7 (A15-6) — a rule in a different unit is listed but refused, by name, not applied | skip |  |  |
| AXI-2936-diagnostic-accuracy.spec.ts | AXI-2936.8 (A15-7, FR84) — a strict rule is offered gt, captured gt (gte refused by name), and tallied strict | skip |  |  |
| AXI-2936-diagnostic-accuracy.spec.ts | AXI-2936.9 (A15-8) — no single number means no number; a two-sided rule is two entries | skip |  |  |
| AXI-2936-diagnostic-accuracy.spec.ts | AXI-2936.10 (A15-9, FR84) — stated facts admit the choice on its own dataset; a blank fact or another dataset refuses | skip |  |  |
| AXI-2937-two-categorical-route.spec.ts | AXI-2937.0 FR86 — B10 is served with its operations and clarification slots | pass |  |  |
| AXI-2937-two-categorical-route.spec.ts | AXI-2937.1 AC17, FR86 — a declared 2×2 table compiles Fisher | pass |  |  |
| AXI-2937-two-categorical-route.spec.ts | AXI-2937.2 AC17, FR86 — a larger declared table compiles chi-square, decided by the declared levels | pass |  |  |
| AXI-2937-two-categorical-route.spec.ts | AXI-2937.3 FR87 — the proportion runs per group by default and overall on request | pass |  |  |
| AXI-2937-two-categorical-route.spec.ts | AXI-2937.4 AC18, FR88 — two groups add the risk difference and ratio; three groups add none | pass |  |  |
| AXI-2937-two-categorical-route.spec.ts | AXI-2937.5 AC18, FR89 — declared covariates add the logistic model with the group as a categorical exposure | pass |  |  |
| AXI-2937-two-categorical-route.spec.ts | AXI-2937.6 EC13, NFR6 — no positive level, no reference group, or a multinomial model with no reference, is refused by name | pass |  |  |
| AXI-2937-two-categorical-route.spec.ts | AXI-2937.7 FR86–FR89 — a 2×2 B10 plan with the adjusted model runs through the governed path | pass |  |  |
| AXI-2938-multi-outcome-screen.spec.ts | AXI-2938.1 FR90 — B7 is offered with a grouping and a multi-outcome clarification slot | pass |  |  |
| AXI-2938-multi-outcome-screen.spec.ts | AXI-2938.2 AC, FR90 — several outcomes compile to ONE screen node, family = all selected outcomes, and it runs green | fail | Error: n2: {"nodeId":"GR-a4944ba1__n2","status":"FAILED","inputFingerprint":"sha256:29233581b95922672146d069e18c3bc8f41b0faa37d9e9c2a6179c46f1cd6e98","artifactHash":null,"error":"valueColumns is required to execute a grouped comparison run"} expect(received).toMatch(expected) |  |
| AXI-2938-multi-outcome-screen.spec.ts | AXI-2938.3 FR91 — T1 (single outcome) still compiles with no correction family, unchanged by this story | skip |  |  |
| AXI-2938-multi-outcome-screen.spec.ts | AXI-2938.4 EC — fewer than two outcomes refuses by name, no plan | skip |  |  |
| AXI-2939-microbiome-community.spec.ts | AXI-2939.0 FR92 — B9 is listed with its five operations and clarification slots | pass |  |  |
| AXI-2939-microbiome-community.spec.ts | A18-1 FR92 FR93 — PERMANOVA primary, PERMDISP guardOf it, alpha by group, one DA pair | pass |  |  |
| AXI-2939-microbiome-community.spec.ts | A18-1 FR92 — four groups give one DA node per pair (6) | pass |  |  |
| AXI-2939-microbiome-community.spec.ts | A18-2 FR92 — ANOSIM only when included | pass |  |  |
| AXI-2939-microbiome-community.spec.ts | A18-3 FR94 NFR4 — an undeclared prevalence floor is refused by name | pass |  |  |
| AXI-2939-microbiome-community.spec.ts | A18-4 FR95 — the per-sample alpha step is joined onto the clinical table in the plan; sampleKey is required | pass |  |  |
| AXI-2939-microbiome-community.spec.ts | A18-4b FR95 — the joined diversity goes to T3 by default, to T4 with a covariate | pass |  |  |
| AXI-2939-microbiome-community.spec.ts | A18-5 FR96 — a declared subject column is PERMANOVA strata | pass |  |  |
| AXI-2939-microbiome-community.spec.ts | NFR6 — the same answers compile the same plan | pass |  |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.0 FR97/FR100 — B14 and B15 are offered with their own clarification slots | pass |  |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.1 A19-1 FR97 AC — the per-subject change is compared between two groups, on the change table, and runs green | fail | Error: n2: {"nodeId":"GR-79ce7a21__n2","status":"FAILED","inputFingerprint":"sha256:1af90078f8afdb74cde802d219571cd4e059842527d267824e06e000034f1a68","artifactHash":null,"error":"ordering.levelFrom and ordering.levelTo are required for a delta run"} expect(received).toMatch(expected) |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.2 A19-2 FR97 — the chosen change measure is the change step | skip |  |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.3 A19-3 FR97 — three groups compare the change with Kruskal-Wallis | skip |  |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.4 A19-4 FR99 — the baseline-adjusted comparison runs ANCOVA under the declared reference group | skip |  |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.7 A19-4 FR99 NFR6 — the reference is the declared one (drug flips the contrast) and is never defaulted | skip |  |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.5 A19-5 FR100 AC — the group-by-time term is in the model exactly when declared | skip |  |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.6 EC — a visit selection that is not exactly two visits is refused by name, no plan | skip |  |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.8 A19-7 FR101 — B16 joins a second dataset one-to-one, cross-counts and tests the two columns on the joined table | skip |  |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.9 A19-6 FR98 — the classify step runs on the change table, cites the rule, and the proportions read the classified table | fail | Error: {"success":false,"statusCode":403,"message":"SELF_APPROVAL_WORKSPACE_UNRESOLVED: You authored this rule and its other approvers cannot be determined; another person holding Approve & publish rules must approve it.","error":"Forbidden","path":"/api/v1/rules/2da71048-fb6a-4dbb-820a-cbe21ff60c4a/approve","timestamp":"2026-12-28T06:15:48.639Z"} expect(received).toBe(expected) // Object.is equal |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.10 A19-6 FR98 EC — a rule without its unit is refused by name, no plan | skip |  |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.11 A19-9 FR98 EC28 — plan-step offers list the published rule and advertise B14's change stage; nothing is picked | skip |  |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.12 A19-9 FR98 — the step chosen in the picker, placed after the change, compiles the same classification as the parameter | skip |  |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.13 A19-9 FR98 — the wizard Run carries the placed step; the classified change runs green | skip |  |  |
| AXI-2940-change-trajectory-routes.spec.ts | AXI-2940.14 A19-10 — the B14 analysis saves as a workflow (stage + classify recorded from lineage) and replays the stage byte-identically | skip |  |  |
| AXI-2941-de-holdout-enrichment-routes.spec.ts | AXI-2941.1 AC17 — B11, B12 and B13 are offered with their slots | fail | Error: {"success":false,"statusCode":403,"message":"Permission 'semantic_profile:create' required","error":"Forbidden","path":"/api/v1/semantic-profiles","timestamp":"2026-12-28T06:15:49.671Z"} expect(received).toBe(expected) // Object.is equality |  |
| AXI-2941-de-holdout-enrichment-routes.spec.ts | AXI-2941.2 FR102, AC18 — B11 compiles ONE DESeq2 node over the counts and the declared map, and it runs | skip |  |  |
| AXI-2941-de-holdout-enrichment-routes.spec.ts | AXI-2941.3 FR102 — B11 on the wizard path (no map) records the two columns, and the run builds the map from the rows | skip |  |  |
| AXI-2941-de-holdout-enrichment-routes.spec.ts | AXI-2941.4 FR104, AC18 — B13 compiles ONE gene-set node over the DE table and the gene-set dataset, and it runs | skip |  |  |
| AXI-2941-de-holdout-enrichment-routes.spec.ts | AXI-2941.5 FR104 EC — B13 refuses the DE table as its own gene-set table, no plan | skip |  |  |
| AXI-2941-de-holdout-enrichment-routes.spec.ts | AXI-2941.6 FR104 EC — B13 refuses an undeclared identifier type (no default), no plan | skip |  |  |
| AXI-2941-de-holdout-enrichment-routes.spec.ts | AXI-2941.10 FR102 — B11's sample column must be the dataset's subject-key mapping: any other column is refused by name | skip |  |  |
| AXI-2941-de-holdout-enrichment-routes.spec.ts | AXI-2941.7 FR103 — B12 phase one compiles the split first and ONE cut-off proposal, and both run | skip |  |  |
| AXI-2941-de-holdout-enrichment-routes.spec.ts | AXI-2941.8 FR103 — B12 refuses an undeclared method or holdout fraction (no default), no plan | skip |  |  |
| AXI-2941-de-holdout-enrichment-routes.spec.ts | AXI-2941.9 FR103 — phase two: the captured cut-off, tallied on the published held-out arm, is NOT derived on the same data | skip |  |  |
| AXI-2942-method-choices.spec.ts | FR105 — AXI-2942.1 T1 absent/default method compiles mann_whitney_u, with its one chart preset citing it @SI-045 | pass |  |  |
| AXI-2942-method-choices.spec.ts | FR105 — AXI-2942.2 T1 declares unpaired_ttest: the plan swaps operation, omits mann_whitney_u, still compiles @SI-045 | pass |  |  |
| AXI-2942-method-choices.spec.ts | FR105 — AXI-2942.3 an undeclared T1 method value is GUARD_UNMET before compile, never a 500 @SI-045 | pass |  |  |
| AXI-2942-method-choices.spec.ts | FR105 — AXI-2942.4 T2 declares one_way_anova: the plan swaps the omnibus operation; Dunn stays the post-hoc regardless @SI-045 | pass |  |  |
| AXI-2942-method-choices.spec.ts | FR105 AXI-2942.5 — a T1 run submitted with NO declared method runs mann_whitney_u end to end (the API/SAP declaration path, default respected) @SI-066 | pass |  |  |
| AXI-2942-method-choices.spec.ts | FR105 AXI-2942.6 — a T1 run submitted with method=unpaired_ttest declared runs unpaired_ttest end to end, never mann_whitney_u @SI-066 | pass |  |  |
| AXI-2943-classify-and-surfaces.spec.ts | AXI-2943.7 AC2, FR110 — classify by a bound rule (gathered server-side) groups a T1 comparison end to end | fail | Error: {"success":false,"statusCode":403,"message":"SELF_APPROVAL_WORKSPACE_UNRESOLVED: You authored this rule and its other approvers cannot be determined; another person holding Approve & publish rules must approve it.","error":"Forbidden","path":"/api/v1/rules/3e49a743-ed9b-4754-8b99-f36bd81325aa/approve","timestamp":"2026-12-28T06:16:01.996Z"} expect(received).toBe(expected) // Object.is equal |  |
| AXI-2943-classify-and-surfaces.spec.ts | AXI-2943.8 FR110 — a classify rule named only in the request body is never trusted: an unknown code is refused | skip |  |  |
| AXI-2943-classify-and-surfaces.spec.ts | AXI-2943.9 EC28 — two cutoffs bound to one column are both offered and neither is picked | skip |  |  |
| AXI-2943-classify-and-surfaces.spec.ts | AXI-2943.10 FR112 — the question is read for derive / classify / cluster wording; readings are proposals, never chosen steps | skip |  |  |
| AXI-2943-classify-and-surfaces.spec.ts | AXI-2943.11 FR112 — a template whose route declares no classify step refuses one by name | skip |  |  |
| AXI-2943-classify-and-surfaces.spec.ts | AXI-2943.12 AC17, FR109 — the wizard launch carries the chosen derive step into the plan it runs | skip |  |  |
| AXI-2943-classify-and-surfaces.spec.ts | AXI-2943.13 AC17 — a workflow saved from that analysis records the step and its replay reproduces it byte-identically | skip |  |  |
| AXI-2943-classify-and-surfaces.spec.ts | AXI-2943.14 AC17 — a replay cannot add steps to a recorded workflow | skip |  |  |
| AXI-2943-derive-classify-latent-steps.spec.ts | AXI-2943.1 AC1, FR109 — T1 compares a derived ratio: the derive node runs first and every node succeeds | fail | Error: {"nodeId":"GR-3a1c9de2__n4","status":"FAILED","inputFingerprint":"sha256:7ee15efbb9156aa15c9b58d64dfed499cb7e771b7b9f8770adf91e74d49446bc","artifactHash":null,"error":"rule awaiting approval: IMM-QC-12 (checked) is the QC rule this plan cites but has never been published — a governed plan runs only published rules; a reviewer holding rule:publish must approve it first"} expect(received).toM |  |
| AXI-2943-derive-classify-latent-steps.spec.ts | AXI-2943.2 FR109 — without the step, the same T1 is refused: the derived column does not exist | skip |  |  |
| AXI-2943-derive-classify-latent-steps.spec.ts | AXI-2943.3 FR110 — a classify step is refused by name when no bound rule is resolved for it | skip |  |  |
| AXI-2943-derive-classify-latent-steps.spec.ts | AXI-2943.4 FR111 — a latent class step compiles the fit then the join; T1 groups by classAssignment | skip |  |  |
| AXI-2943-derive-classify-latent-steps.spec.ts | AXI-2943.5 EC24, FR112 — a template whose required roles the table cannot fill is not offered | skip |  |  |
| AXI-2943-derive-classify-latent-steps.spec.ts | AXI-2943.6 FR112 — a derive step makes its column a candidate the matcher offers | skip |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C01 — Is serum IgG4 higher in IgG4-RD than in disease mimickers? | fail | Error: ["SUCCEEDED","FAILED","SUCCEEDED"] expect(received).toBe(expected) // Object.is equality | recording_missing |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C02 — Does serum IgG4 differ across the four clinical phenotype groups (pancreato-hepato-biliary, retroperitoneal/aortic, head and neck-limited, Mikulicz/systemic)? | skip |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C03 — Does baseline serum IgG4 correlate with the IgG4-RD Responder Index? | skip |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C04 — Does plasmablast count correlate with the Responder Index once serum IgG4 is accounted for? | skip |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C05 — What proportion of patients have serum IgG4 above the laboratory upper limit (135 mg/dL), with a 95% CI? | fixme |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C06 — Is elevated serum IgG4 associated with involvement of two or more organs? | fixme |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C07 — Did serum IgG4 fall from baseline to month 6 after rituximab? | fixme |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C08 — What fraction of patients reached a Responder Index response (decline of ≥2 points) at month 6? | fixme |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C09 — Is time to first relapse shorter in patients with elevated baseline serum IgG4? | fixme |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C11 — Do baseline eosinophil count and serum IgE predict relapse (odds ratio)? | fixme |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C13 — What are the sensitivity and specificity of serum IgG4 >135 mg/dL against the ACR/EULAR 2019 classification? | fixme |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C15 — Are complement C3 levels lower in patients with kidney involvement? | skip |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C16 — Is hypocomplementemia more frequent in patients with kidney involvement? | fixme |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C19 — What is the median and IQR of serum IgG4 in each disease group? | fixme |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C20 — How many subjects have baseline, month-6 and month-12 visits? | fixme |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C21 — Is a serum IgG4/IgG ratio above 10% associated with an IgG4-RD diagnosis? | fixme |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C26 — How many serum IgG4 values fall below the assay LLOQ in each group? | fixme |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C27 — Are serum IgG4 values interpretable, i.e. was the prozone effect excluded by dilution? | fixme |  |  |
| AXI-2945-clinical-questions.spec.ts | AC5 FR116 FR117 — C28 — Is the difference in serum IgG4 between groups significant AND large enough to matter, stated as a governed sentence? | fixme |  |  |
| AXI-2945-flow-questions.spec.ts | AC5 FR116 FR117 — F01 — Are circulating plasmablast frequencies higher in active IgG4-RD than in healthy controls? | fail | Error: ["SUCCEEDED","SUCCEEDED","FAILED"] expect(received).toBe(expected) // Object.is equality | recording_missing |
| AXI-2945-flow-questions.spec.ts | AC5 FR116 FR117 — F02 — Do CD4+ cytotoxic T lymphocyte frequencies differ across controls, inactive and active disease? | skip |  |  |
| AXI-2945-flow-questions.spec.ts | AC5 FR116 FR117 — F03 — Do plasmablast frequencies fall after rituximab within the same patients? | fixme |  |  |
| AXI-2945-flow-questions.spec.ts | AC5 FR116 FR117 — F04 — Do Tfh2 frequencies correlate with serum IgG4? | skip |  |  |
| AXI-2945-flow-questions.spec.ts | AC5 FR116 FR117 — F05 — Which of 12 populations correlate with 4 clinical variables, BH across the grid? | skip |  |  |
| AXI-2945-flow-questions.spec.ts | AC5 FR116 FR117 — F06 — Is each population admissible (enough parent events, same panel, same gating)? | fixme |  |  |
| AXI-2945-flow-questions.spec.ts | AC5 FR116 FR117 — F07 — Which patients exceed a cited plasmablast-count cutoff? | fixme |  |  |
| AXI-2945-flow-questions.spec.ts | AC5 FR116 FR117 — F08 — Which of 30 populations differ between groups, controlling FDR across populations? | fixme |  |  |
| AXI-2945-flow-questions.spec.ts | AC5 FR116 FR117 — F10 — Do population frequencies differ by site or batch before pooling? | skip |  |  |
| AXI-2945-microbiome-questions.spec.ts | AC5 FR116 FR117 — M04 — Is the fraction of IgG4-coated bacteria higher in IgG4-RD? | fail | Error: ["SUCCEEDED","SUCCEEDED","FAILED"] expect(received).toBe(expected) // Object.is equality | recording_missing |
| AXI-2945-microbiome-questions.spec.ts | AC5 FR116 FR117 — M05 — Does IgG4 coating of each reference strain differ across groups? | skip |  |  |
| AXI-2945-microbiome-questions.spec.ts | AC5 FR116 FR117 — M06 — Does coating of each reference strain correlate with serum IgG4? | skip |  |  |
| AXI-2945-microbiome-questions.spec.ts | AC5 FR116 FR117 — M10 — Do all samples meet a minimum sequencing depth? | fixme |  |  |
| AXI-2945-microbiome-questions.spec.ts | AC5 FR116 FR117 — M12 — Which taxa correlate with serum IgG4, BH across taxa? | skip |  |  |
| AXI-2945-question-coverage-report.spec.ts | FR119 — a real (non-fixme) test is parsed as state "real" | pass |  |  |
| AXI-2945-question-coverage-report.spec.ts | FR119 — a test.fixme is parsed as state "fixme" | pass |  |  |
| AXI-2945-question-coverage-report.spec.ts | FR119 — a question id with no matching test at all is reported MISSING, not thrown | pass |  |  |
| AXI-2945-question-coverage-report.spec.ts | FR119 — a question covered by at least one real test is "real" even if another spec marks it fixme | pass |  |  |
| AXI-2945-question-coverage-report.spec.ts | FR119 — a question whose only test is fixme is reported "fixme", a distinct state from missing | pass |  |  |
| AXI-2945-question-coverage-report.spec.ts | FR119 — the AXI-2945 authoring wave's own 56 questions resolve to 23 real + 33 fixme + 0 missing | pass |  |  |
| AXI-2945-question-coverage-report.spec.ts | FR119 AC5 — the real AXI-2913 spec directory covers all 56 questions, 33 real + 23 fixme, 0 missing | pass |  |  |
| AXI-2945-rnaseq-questions.spec.ts | AC5 FR116 FR117 — R01 — How many genes pass padj < 0.05 and \|log2FC\| ≥ 1? | fixme |  |  |
| AXI-2945-rnaseq-questions.spec.ts | AC5 FR116 FR117 — R02 — What are the top 20 up-regulated significant genes? | fixme |  |  |
| AXI-2945-rnaseq-questions.spec.ts | AC5 FR116 FR117 — R04 — Is the DE table well-formed (padj in [0,1], no duplicate genes)? | fixme |  |  |
| AXI-2945-rnaseq-questions.spec.ts | AC5 FR116 FR117 — R06 — Which genes are up, down or not significant by padj and log2FC together? | fixme |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — C10 — Is baseline serum IgG4 a predictor of relapse adjusted for age, sex and number of organs involved? | pass |  | recording_missing |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — C12 — Which serum IgG4 cutoff best separates IgG4-RD from mimickers? | fail | Error: ["REUSED","FAILED"] expect(received).toBe(expected) // Object.is equality | recording_missing |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — C14 — Is the AUC of plasmablast count higher than the AUC of serum IgG4 for diagnosis? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — C17 — Does month-6 Responder Index differ between arms after adjusting for baseline RI? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — C18 — Do patients fall into distinct phenotype clusters by organ-involvement pattern? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — C22 — Does the serum IgG4 trajectory over visits differ between treatment arms? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — C23 — Is the change in Responder Index from baseline larger under rituximab than under glucocorticoids? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — C24 — Is the 52-week flare rate lower on the active arm (risk difference or ratio with 95% CI)? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — C25 — Is time to first treated flare longer on the active arm (hazard ratio)? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — F09 — What are the absolute counts per µL, from frequency × lymphocyte count? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — M01 — Is alpha diversity (Shannon) lower in IgG4-RD than in controls? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — M02 — Does community composition differ by disease group, and is that a location effect rather than a dispersion effect? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — M03 — Which taxa are differentially abundant between IgG4-RD and controls? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — M07 — What is the IgG4 coating index per taxon (abundance in IgG4+ over IgG4− fraction)? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — M08 — Which taxa differ after removing taxa present in fewer than 10% of samples? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — M09 — Is alpha diversity associated with glucocorticoid dose after adjusting for age? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — M11 — Does composition change from baseline to post-treatment within subjects? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — R03 — Is an interferon gene set over-represented among significant genes? | skip |  |  |
| AXI-2945-route-questions.spec.ts | AC5 FR116 FR117 — R05 — Do two contrasts agree in direction for shared genes? | skip |  |  |
| AXI-3194-spec-rules-in-library.spec.ts | AXI-3194 A13-1 FR68 — every spec rule is listed under its prefix code, checked or draft, never published | pass |  |  |
| AXI-3194-spec-rules-in-library.spec.ts | AXI-3194 A13-1 FR68 — one acquisition record per cited basis, shown on the rule page | pass |  |  |
| AXI-3194-usage-events.spec.ts | AXI-3194 A25-1 FR125 FR126 — an accepted B6 run emits analysis_route_started (template, B6); a refused one emits nothing | pass |  |  |
| AXI-3194-usage-events.spec.ts | AXI-3194 A25-2 FR126 — plan steps are a route: T1 + derive is plan_steps, B7 + derive is template_with_plan_steps, plain T1 sends nothing | pass |  |  |
| AXI-3194-usage-events.spec.ts | AXI-3194 A25-3 FR125 FR126 — B14 baseline_adjusted emits analysis_method_declared (not_shown); the default compare_change does not | pass |  |  |
| AXI-3194-usage-events.spec.ts | AXI-3194 A25-4 FR125 FR126 — each shown replication reading emits replication_verdict_viewed once per mount; a rule not run sends none | pass |  |  |
| AXI-3194-usage-events.spec.ts | AXI-3194 A25-5 FR126 NFR16 — no PII on the wire: no question text, column name, group level or email in the captured batches | pass |  |  |
| AXI-3195-replication-facts.spec.ts | AXI-3195 A27-1 (FR132, FR134, AC22) — a correlation run carries its measurement columns and comparison kind | skip | AXI-3195 env (credentials, workspace, project, correlation run) not set |  |
| AXI-3195-replication-facts.spec.ts | AXI-3195 A27-1 (FR132, FR134, AC22) — a association run carries its measurement columns and comparison kind | skip | AXI-3195 env (credentials, workspace, project, correlation run) not set |  |
| AXI-3195-replication-facts.spec.ts | AXI-3195 A27-1 (FR132, FR134, AC22) — a hazard run carries its measurement columns and comparison kind | skip | AXI-3195 env (credentials, workspace, project, correlation run) not set |  |
| AXI-3195-replication-facts.spec.ts | AXI-3195 A27-1 (FR132, FR134, AC22) — a discrimination run carries its measurement columns and comparison kind | skip | AXI-3195 env (credentials, workspace, project, correlation run) not set |  |
| AXI-3195-replication-facts.spec.ts | AXI-3195 A27-2 (FR134, AC22) — a correlation finding on a bound column runs Consistent or Contradicts | skip | AXI-3195 env (credentials, workspace, project, correlation run) not set |  |
| AXI-3195-replication-facts.spec.ts | AXI-3195 A27-3 (EC31) — a log-rank or 3x2 chi-square run refuses its rule naming stat_result_direction | skip | AXI-3195 env (credentials, workspace, project, correlation run) not set |  |
| AXI-3195-replication-facts.spec.ts | AXI-3195 A27-4 (EC32) — a Cox run reads the row of the finding covariate, or refuses naming it | skip | AXI-3195 env (credentials, workspace, project, correlation run) not set |  |
| AXI-3196-b11-workflow-replay.spec.ts | AXI-3196.1 A28-1 FR136 — a B11 analysis saves as a workflow: the step carries the four facts and no sample-condition map | fail | Error: {"success":false,"statusCode":403,"message":"Permission 'semantic_profile:create' required","error":"Forbidden","path":"/api/v1/semantic-profiles","timestamp":"2026-12-28T06:18:31.400Z"} expect(received).toBe(expected) // Object.is equality |  |
| AXI-3196-b11-workflow-replay.spec.ts | AXI-3196.2 A28-2 FR137 AC23 — replayed on fixture B, the DESeq2 node equals a fresh B11 compile on B, and the run reads B's own map | skip |  |  |
| AXI-3196-b11-workflow-replay.spec.ts | AXI-3196.3 A28-3 FR138 — a target without the condition column is refused by name before any run | skip |  |  |
| AXI-3196-b11-workflow-replay.spec.ts | AXI-3196.4 A28-4 EC33 — a B11 run on a map the caller declared is refused at save, by name | skip |  |  |
| AXI-3197-b14-ancova-workflow-replay.spec.ts | FR139 AXI-3197.1 A29-1 — the analysis saves; the step carries the design pair the run recorded | fail | Error: an evidence is minted on e9cc8360-5e95-4e9c-b819-3fbfa1c90a02 an evidence is minted on e9cc8360-5e95-4e9c-b819-3fbfa1c90a02 |  |
| AXI-3197-b14-ancova-workflow-replay.spec.ts | FR140 AC23 AXI-3197.2 A29-2 — on fixture B the nodes equal a fresh B14 compile, and the run uses the recorded reference group | skip |  |  |
| AXI-3197-b14-ancova-workflow-replay.spec.ts | FR140 EC34 AXI-3197.3 A29-3 — a target without the recorded reference group is refused by name before any run | skip |  |  |
| AXI-3197-b14-ancova-workflow-replay.spec.ts | NFR6 AXI-3197.4 A29-4 — a B14 workflow that compared the change records no design pair and replays as before | skip |  |  |
| AXI-3198-b16-join-workflow.spec.ts | FR141 AXI-3198.1 A30-1 — the analysis saves: join stage, B16 step, second dataset declared as an input and never as an id | fail | Error: {"ok":false,"code":"ANSWERS_REFUSED","templateId":"B16","ruleIds":["WIZ_VALUE_NOT_IN_VOCABULARY"],"messages":["joinKey: \"patient_id\" is not a continuous column of this dataset","secondDataset: \"037d3900-d373-4c76-922d-1fdc74b599f5\" is not a continuous column of this dataset","secondJoinKey: \"subject\" is not a continuous column of this dataset","secondColumn: \"smoking_status\" is not  |  |
| AXI-3198-b16-join-workflow.spec.ts | FR142 AC23 AXI-3198.2 A30-2 — launched on B with its own second dataset, the nodes equal a fresh B16 compile there | skip |  |  |
| AXI-3198-b16-join-workflow.spec.ts | FR142 AXI-3198.3 A30-3 — a second dataset without the recorded column is refused by name, before any run | skip |  |  |
| AXI-3198-b16-join-workflow.spec.ts | FR142 AXI-3198.4 A30-4 — no second dataset chosen is refused by name; the workflow records none to fall back on | skip |  |  |
| AXI-3198-b16-join-workflow.spec.ts | FR142 AXI-3198.7 A30-7 — Run a workflow offers the second dataset from the project, none chosen, the analysed one excluded; Run waits for it | skip |  |  |
| AXI-3199-guided-tost-mi-bootstrap.spec.ts | FR143 — A31.1 T1 with method equivalence_tost and both margins compiles a stats.equivalence_tost step carrying the margins @SI-045 | pass |  |  |
| AXI-3199-guided-tost-mi-bootstrap.spec.ts | FR143/NFR4 — A31.2 T1 with method equivalence_tost and no margin is refused by name before any plan @SI-045 | pass |  |  |
| AXI-3199-guided-tost-mi-bootstrap.spec.ts | AC15/NFR6 — A31.3 T1 with no method declared compiles the same plan as before (Mann-Whitney) @SI-045 | pass |  |  |
| AXI-3199-guided-tost-mi-bootstrap.spec.ts | FR143 — A31.4 a governed plan with bootstrap validation and no logistic fit upstream is refused 422 by name @SI-002 | pass |  |  |
| AXI-3199-guided-tost-mi-bootstrap.spec.ts | FR144 — A31.5 a separated logistic fit is refused by name, never a validated-looking result | pass |  |  |
| AXI-3199-guided-tost-mi-bootstrap.spec.ts | FR144 — A31.6 a nearly separating fit runs; its summary counts the separated resamples and reports the non-converged count | pass |  |  |
| AXI-3199-guided-tost-mi-bootstrap.spec.ts | FR143/NFR4 — A31.7 Ready offers the equivalence test; both margins start empty, a wrong sign is refused in words, and Run sends what was typed @SI-066 | fail | Error: {"status":"recording_missing","intent":null,"datasetIds":[],"slots":[],"contradictions":[],"callId":null} expect(received).toMatchObject(expected) |  |
| AXI-3199-guided-tost-mi-bootstrap.spec.ts | FR143 — A31.8 an equivalence run asks about equivalence and never answers that the groups differ @SI-045 @SI-048 | skip |  |  |
| AXI-3199-guided-tost-mi-bootstrap.spec.ts | FR143/FR144 — A31.9 a 0/1 model offers both follow-ons; an accepted bootstrap validation runs with the declared count @SI-045 @SI-017 | skip |  |  |
| AXI-3199-guided-tost-mi-bootstrap.spec.ts | FR143 — A31.10 an accepted imputation runs beside the complete-case model, and the page says which is which; a text-coded group is offered neither @SI-045 @SI-048 | skip |  |  |
| AXI-3200-guided-pc1-variable-selection.spec.ts | FR145 (A32-1) a cluster PC1 score with no variable clustering upstream is refused by name @SI-017 @SI-045 | pass |  |  |
| AXI-3200-guided-pc1-variable-selection.spec.ts | FR145 (A32-2, D19) a variable selection with no Cox fit, or over another model than the fit, is refused by name @SI-017 | pass |  |  |
| AXI-3200-guided-pc1-variable-selection.spec.ts | FR145 (A32-3, D19) with the clustering and the standardized Cox fit upstream both steps are accepted @SI-017 @SI-045 | pass |  |  |
| AXI-3202-template-verdict.spec.ts | A34-1 FR150 FR152 — the catalog carries one binding per bound operation, by library identity; T3 is unbound | pass |  |  |
| AXI-3202-template-verdict.spec.ts | A34-2 FR151 AC26 — a T1 run: the bound rule is unpublished, so the panel names its code and "unpublished"; never unbound, no sentence, no Run rule | pass |  |  |
| AXI-3202-template-verdict.spec.ts | A34-3 FR152 — a T3 run (no rule bound): the panel says unbound, as before | pass |  |  |
| AXI-3202-template-verdict.spec.ts | A34-4 FR153 AC26 — a published bound rule: Run rule goes through POST /rule-runs INTERPRET and the panel shows the stored reading | fixme |  |  |
| AXI-3202-template-verdict.spec.ts | A34-5 FR160 AC30 NFR16 — a shown reading emits template_verdict_viewed once, with template id, rule code and branch only | skip | AXI3202_ANALYTICS=1 is required: the served front must have VITE_ANALYTICS_ENABLED=true |  |
| AXI-3203-comparability-facts-writer.spec.ts | A35-1 FR154 FR156 a permitted person states the four facts; who and when are shown @SI-014 | skip | AXI3203_WORKSPACE_ID, AXI3203_DATASET_ID and E2E_TEST_EMAIL/PASSWORD are required |  |
| AXI-3203-comparability-facts-writer.spec.ts | A35-2 FR155 NFR3 a correction is a new row: the newest wins, the first is kept unedited @SI-014 | skip | AXI3203_WORKSPACE_ID, AXI3203_DATASET_ID and E2E_TEST_EMAIL/PASSWORD are required |  |
| AXI-3203-comparability-facts-writer.spec.ts | A35-3 FR155 a dataset of another workspace is refused exactly like a missing one @SI-002 | skip | AXI3203_WORKSPACE_ID, AXI3203_DATASET_ID and E2E_TEST_EMAIL/PASSWORD are required |  |
| AXI-3203-comparability-facts-writer.spec.ts | A35-5 FR154 nothing but the four facts is accepted @SI-002 | skip | AXI3203_WORKSPACE_ID, AXI3203_DATASET_ID and E2E_TEST_EMAIL/PASSWORD are required |  |
| AXI-3203-comparability-facts-writer.spec.ts | A35-7 EC38 a row stated for one dataset is never read for another @SI-014 | skip | AXI3203_WORKSPACE_ID, AXI3203_DATASET_ID and E2E_TEST_EMAIL/PASSWORD are required |  |
| AXI-3203-comparability-facts-writer.spec.ts | A35-4 D21 FR154 without the permission the section is read-only and a POST is 403 @SI-002 | skip | AXI3203_WORKSPACE_ID, AXI3203_DATASET_ID and E2E_TEST_EMAIL/PASSWORD are required |  |
| AXI-3203-comparability-facts-writer.spec.ts | A35-8 FR160 AC30 NFR16 comparability_facts_stated carries the fact count and the actor role only @SI-030 | skip | AXI3203_WORKSPACE_ID, AXI3203_DATASET_ID and E2E_TEST_EMAIL/PASSWORD are required |  |
| AXI-3204-handoff-multiplicity-b6-empty-covariates.spec.ts | A36-1 FR157 AC28 — a covariate and 2 measures compile ONE adjusted correlation matrix, one BH family, narrated | pass |  |  |
| AXI-3204-handoff-multiplicity-b6-empty-covariates.spec.ts | A36-2 FR157 NFR6 — a covariate and ONE measure keep T4's single partial correlation | pass |  |  |
| AXI-3204-handoff-multiplicity-b6-empty-covariates.spec.ts | A36-3 FR157 AC28 — the adjusted family runs: the matrix node settles green on the governed path | fail | Error: [{"nodeId":"GR-c7750947__n1","status":"REUSED","inputFingerprint":"sha256:6cbbbc3cbc5b69326cb5ab6e03b944df3eedf1375d165644da39cfd467ef26c4","artifactHash":"sha256:b017c11f6e0412d1486d9a0ec807ba3b0d4eb2ef398ee5eeffa8d937474ba772","error":null},{"nodeId":"GR-c7750947__n2","status":"FAILED","inputFingerprint":"sha256:6f5d7411171196e74dde1df58e7e3820991eec564e7d2de5b0d64ada50b08ae0","artifactHa |  |
| AXI-3204-handoff-multiplicity-b6-empty-covariates.spec.ts | A36-4 FR158 EC36 — a B6 wizard run with covariates: [] is accepted (never WIZ_VALUE_SHAPE) | skip |  |  |
| AXI-3204-handoff-multiplicity-b6-empty-covariates.spec.ts | A36-5 FR158 EC36 — covariates: [] compiles Kaplan-Meier and log-rank only, the plan of a run that never answered | skip |  |  |
| AXI-3204-handoff-multiplicity-b6-empty-covariates.spec.ts | A36-6 NFR6 — B6 with 2 covariates still compiles the Cox re-estimate over exactly those columns | skip |  |  |
| AXI-3205-classify-rules-workspace-scope.spec.ts | AXI-3205.1 FR159, EC37, AC29 — a rule of another workspace of the same organization is not offered; the own workspace rule is | pass |  |  |
| AXI-3205-classify-rules-workspace-scope.spec.ts | AXI-3205.2 EC37 — a plan step citing the other workspace rule is refused by name at compile | pass |  |  |
| AXI-3205-classify-rules-workspace-scope.spec.ts | AXI-3205.5 EC37 — a submitted plan whose classify node cites the other workspace rule is refused by name at run time | fail | Error: {"ok":false,"templateId":"T1","code":"PLAN_REFUSED","ruleIds":["PLAN_STEP"],"messages":["plan step 0: classify_unit_conflicts_record: 'igg4_g_l' is recorded in 'mg/dL', declared 'g/L'"]} expect(received).toBe(expected) // Object.is equality |  |
| AXI-3205-classify-rules-workspace-scope.spec.ts | AXI-3205.3 FR110 — the other workspace still sees its own rule (the denial is per workspace, not a deletion) | skip |  |  |
| AXI-3205-classify-rules-workspace-scope.spec.ts | AXI-3205.4 FR159 — a system rule the organization is not entitled to is not offered; an entitled one is | skip |  |  |
| AXI-3213-chart-qc-tenancy.spec.ts | AXI-3213.1 — with no workspaceId, a chart with no project lists its own workspace rule and never another organization rule | fail | Error: [servedQcRule:create] creating served fixture rule AXI3213A-1798438912349: {"success":false,"statusCode":400,"message":["property outputFields should not exist","property guardOutput should not exist"],"error":"Bad Request","path":"/api/v1/rules","timestamp":"2026-12-28T06:21:52.792Z"} expect(received).toBeLessThan(expected) |  |
| AXI-3213-chart-qc-tenancy.spec.ts | AXI-3213.2 — a workspaceId that is not the chart workspace changes nothing | skip |  |  |
| AXI-3213-chart-qc-tenancy.spec.ts | AXI-3213.3 — a chart with a project goes through the family gate when projectId is omitted, or names a more permissive project | skip |  |  |
| AXI-3213-chart-qc-tenancy.spec.ts | AXI-3213.4 — a chart that does not exist lists no rule | skip |  |  |

## Governance acts on fixtures (`e2e-fixture`; decision D15 — performed only once ruled yes, throwaway stack only)

- AXI-2935-survival-route.spec.ts — AXI-2935.2 AC17, FR81 — no covariates: Kaplan-Meier + a chained log-rank, no Cox, and both run green: serve the boot-seeded carriers of stats.kaplan_meier, stats.log_rank, stats.cox_proportional_hazards through review (D15 yes, throwaway axi2913acc)
- AXI-2935-survival-route.spec.ts — AXI-2935.3 AC18, FR82 — one or more covariates: adds a Cox sensitivity re-estimate, and it runs green too: serve the boot-seeded carriers of stats.kaplan_meier, stats.log_rank, stats.cox_proportional_hazards through review (D15 yes, throwaway axi2913acc)
- AXI-2936-diagnostic-accuracy.spec.ts — AXI-2936.2 (A15-2, FR83) — each cut-off method compiles its matching stats.cutoff_* operation and runs green: serve the boot-seeded carriers of stats.cutoff_roc_youden, stats.cutoff_maxstat, stats.cutoff_distribution, stats.cutoff_reference, stats.roc_compare_paired through review (D15 yes, throwaway axi2913acc)
- AXI-2936-diagnostic-accuracy.spec.ts — AXI-2936.6 (A15-4, EC28, AC2) — every published same-unit rule for the marker is offered, none preselected: create the review identities (D15 yes, throwaway axi2913acc)
- AXI-2936-diagnostic-accuracy.spec.ts — AXI-2936.6 (A15-4, EC28, AC2) — every published same-unit rule for the marker is offered, none preselected: serve the boot-seeded carriers of stats.cutoff_roc_youden, stats.cutoff_tally through review (D15 yes, throwaway axi2913acc)
- AXI-2936-diagnostic-accuracy.spec.ts — AXI-2936.6 (A15-4, EC28, AC2) — every published same-unit rule for the marker is offered, none preselected: publish the AXI-2936 fixture rule mg-dl-135 (D15 yes, throwaway axi2913acc)
- AXI-2937-two-categorical-route.spec.ts — AXI-2937.7 FR86–FR89 — a 2×2 B10 plan with the adjusted model runs through the governed path: serve the boot-seeded carriers of stats.fisher_exact, stats.chi_square, describe.proportion_with_ci, stats.proportion_contrast, stats.logistic_regression through review (D15 yes, throwaway axi2913acc)
- AXI-2938-multi-outcome-screen.spec.ts — AXI-2938.2 AC, FR90 — several outcomes compile to ONE screen node, family = all selected outcomes, and it runs green: serve the boot-seeded carriers of stats.screen_shortlist through review (D15 yes, throwaway axi2913acc)
- AXI-2940-change-trajectory-routes.spec.ts — AXI-2940.1 A19-1 FR97 AC — the per-subject change is compared between two groups, on the change table, and runs green: serve the boot-seeded carriers of delta.difference, delta.log2fc, stats.mann_whitney_u, stats.kruskal_wallis, stats.ancova_baseline_adjusted, stats.linear_mixed_model, stats.chi_square through review (D15 yes, throwaway axi2913acc)
- AXI-2940-change-trajectory-routes.spec.ts — AXI-2940.9 A19-6 FR98 — the classify step runs on the change table, cites the rule, and the proportions read the classified table: create the review identities (D15 yes, throwaway axi2913acc)
- AXI-2940-change-trajectory-routes.spec.ts — AXI-2940.9 A19-6 FR98 — the classify step runs on the change table, cites the rule, and the proportions read the classified table: publish the AXI-2940 change-classification fixture rule (D15 yes, throwaway axi2913acc)
- AXI-2942-method-choices.spec.ts — FR105 AXI-2942.5 — a T1 run submitted with NO declared method runs mann_whitney_u end to end (the API/SAP declaration path, default respected) @SI-066: serve the boot-seeded carriers of stats.mann_whitney_u, stats.unpaired_ttest, stats.kruskal_wallis, stats.one_way_anova, stats.dunn_posthoc through review (D15 yes, throwaway axi2913acc)
- AXI-2942-method-choices.spec.ts — FR105 AXI-2942.6 — a T1 run submitted with method=unpaired_ttest declared runs unpaired_ttest end to end, never mann_whitney_u @SI-066: serve the boot-seeded carriers of stats.mann_whitney_u, stats.unpaired_ttest, stats.kruskal_wallis, stats.one_way_anova, stats.dunn_posthoc through review (D15 yes, throwaway axi2913acc)
- AXI-2943-classify-and-surfaces.spec.ts — AXI-2943.7 AC2, FR110 — classify by a bound rule (gathered server-side) groups a T1 comparison end to end: create the review identities (D15 yes, throwaway axi2913acc)
- AXI-2943-classify-and-surfaces.spec.ts — AXI-2943.7 AC2, FR110 — classify by a bound rule (gathered server-side) groups a T1 comparison end to end: serve the boot-seeded carriers of derive.row_expression, stats.mann_whitney_u through review (D15 yes, throwaway axi2913acc)
- AXI-2943-classify-and-surfaces.spec.ts — AXI-2943.7 AC2, FR110 — classify by a bound rule (gathered server-side) groups a T1 comparison end to end: publish the AXI-2943 cutoff fixture rule low (D15 yes, throwaway axi2913acc)
- AXI-2943-derive-classify-latent-steps.spec.ts — AXI-2943.1 AC1, FR109 — T1 compares a derived ratio: the derive node runs first and every node succeeds: serve the boot-seeded carriers of derive.row_expression, stratify.latent_class, join.attach, stats.mann_whitney_u through review (D15 yes, throwaway axi2913acc)
- AXI-2945-clinical-questions.spec.ts — AC5 FR116 FR117 — C01 — Is serum IgG4 higher in IgG4-RD than in disease mimickers?: serve the boot-seeded carriers of stats.mann_whitney_u, stats.kruskal_wallis, stats.dunn_posthoc, stats.correlation_matrix, stats.partial_correlation through review (D15 yes, throwaway axi2913acc)
- AXI-2945-flow-questions.spec.ts — AC5 FR116 FR117 — F01 — Are circulating plasmablast frequencies higher in active IgG4-RD than in healthy controls?: serve the boot-seeded carriers of stats.mann_whitney_u, stats.kruskal_wallis, stats.dunn_posthoc, stats.correlation_matrix through review (D15 yes, throwaway axi2913acc)
- AXI-2945-microbiome-questions.spec.ts — AC5 FR116 FR117 — M04 — Is the fraction of IgG4-coated bacteria higher in IgG4-RD?: serve the boot-seeded carriers of stats.mann_whitney_u, stats.screen_shortlist, stats.correlation_matrix through review (D15 yes, throwaway axi2913acc)
- AXI-2945-route-questions.spec.ts — AC5 FR116 FR117 — C10 — Is baseline serum IgG4 a predictor of relapse adjusted for age, sex and number of organs involved?: serve the boot-seeded carriers of stats.kaplan_meier, stats.log_rank, stats.cox_proportional_hazards, stats.cutoff_roc_youden, stats.roc_compare_paired, stats.permanova, stats.permdisp, stats.alpha_diversity, stats.differential_abundance, join.attach, stats.partial_correlation, stats.correlation_matrix, stats.fisher_exact, describe.proportion_with_ci, stats.proportion_contrast, stats.gene_set_overrepresentation, describe.count, stats.chi_square, delta.difference, stats.mann_whitney_u, stats.ancova_baseline_adjusted, stats.linear_mixed_model, derive.row_expression, stratify.latent_class through review (D15 yes, throwaway axi2913acc)
- AXI-2945-route-questions.spec.ts — AC5 FR116 FR117 — C12 — Which serum IgG4 cutoff best separates IgG4-RD from mimickers?: serve the boot-seeded carriers of stats.kaplan_meier, stats.log_rank, stats.cox_proportional_hazards, stats.cutoff_roc_youden, stats.roc_compare_paired, stats.permanova, stats.permdisp, stats.alpha_diversity, stats.differential_abundance, join.attach, stats.partial_correlation, stats.correlation_matrix, stats.fisher_exact, describe.proportion_with_ci, stats.proportion_contrast, stats.gene_set_overrepresentation, describe.count, stats.chi_square, delta.difference, stats.mann_whitney_u, stats.ancova_baseline_adjusted, stats.linear_mixed_model, derive.row_expression, stratify.latent_class through review (D15 yes, throwaway axi2913acc)
- AXI-3194-usage-events.spec.ts — AXI-3194 A25-1 FR125 FR126 — an accepted B6 run emits analysis_route_started (template, B6); a refused one emits nothing: serve the boot-seeded carriers of stats.kaplan_meier, stats.log_rank, stats.cox_proportional_hazards, stats.mann_whitney_u, stats.screen_shortlist, derive.row_expression, stats.ancova_baseline_adjusted through review (D15 yes, throwaway axi2913acc)
- AXI-3194-usage-events.spec.ts — AXI-3194 A25-2 FR126 — plan steps are a route: T1 + derive is plan_steps, B7 + derive is template_with_plan_steps, plain T1 sends nothing: serve the boot-seeded carriers of stats.kaplan_meier, stats.log_rank, stats.cox_proportional_hazards, stats.mann_whitney_u, stats.screen_shortlist, derive.row_expression, stats.ancova_baseline_adjusted through review (D15 yes, throwaway axi2913acc)
- AXI-3194-usage-events.spec.ts — AXI-3194 A25-3 FR125 FR126 — B14 baseline_adjusted emits analysis_method_declared (not_shown); the default compare_change does not: serve the boot-seeded carriers of stats.kaplan_meier, stats.log_rank, stats.cox_proportional_hazards, stats.mann_whitney_u, stats.screen_shortlist, derive.row_expression, stats.ancova_baseline_adjusted through review (D15 yes, throwaway axi2913acc)
- AXI-3194-usage-events.spec.ts — AXI-3194 A25-4 FR125 FR126 — each shown replication reading emits replication_verdict_viewed once per mount; a rule not run sends none: serve the boot-seeded carriers of stats.kaplan_meier, stats.log_rank, stats.cox_proportional_hazards, stats.mann_whitney_u, stats.screen_shortlist, derive.row_expression, stats.ancova_baseline_adjusted through review (D15 yes, throwaway axi2913acc)
- AXI-3194-usage-events.spec.ts — AXI-3194 A25-5 FR126 NFR16 — no PII on the wire: no question text, column name, group level or email in the captured batches: serve the boot-seeded carriers of stats.kaplan_meier, stats.log_rank, stats.cox_proportional_hazards, stats.mann_whitney_u, stats.screen_shortlist, derive.row_expression, stats.ancova_baseline_adjusted through review (D15 yes, throwaway axi2913acc)
- AXI-3197-b14-ancova-workflow-replay.spec.ts — FR139 AXI-3197.1 A29-1 — the analysis saves; the step carries the design pair the run recorded: serve the boot-seeded carriers of delta.difference, stats.ancova_baseline_adjusted, stats.mann_whitney_u through review (D15 yes, throwaway axi2913acc)
- AXI-3198-b16-join-workflow.spec.ts — FR141 AXI-3198.1 A30-1 — the analysis saves: join stage, B16 step, second dataset declared as an input and never as an id: serve the boot-seeded carriers of join.attach, describe.count, stats.chi_square through review (D15 yes, throwaway axi2913acc)
- AXI-3199-guided-tost-mi-bootstrap.spec.ts — FR144 — A31.5 a separated logistic fit is refused by name, never a validated-looking result: serve the boot-seeded carriers of stats.bootstrap_optimism_validation through review (D15 yes, throwaway axi2913acc)
- AXI-3199-guided-tost-mi-bootstrap.spec.ts — FR144 — A31.6 a nearly separating fit runs; its summary counts the separated resamples and reports the non-converged count: serve the boot-seeded carriers of stats.bootstrap_optimism_validation through review (D15 yes, throwaway axi2913acc)
- AXI-3199-guided-tost-mi-bootstrap.spec.ts — FR143/NFR4 — A31.7 Ready offers the equivalence test; both margins start empty, a wrong sign is refused in words, and Run sends what was typed @SI-066: serve the boot-seeded carriers of stats.equivalence_tost, stats.fisher_exact, describe.proportion_with_ci, stats.proportion_contrast, stats.logistic_regression, stats.bootstrap_optimism_validation, stats.multiple_imputation through review (D15 yes, throwaway axi2913acc)
- AXI-3202-template-verdict.spec.ts — A34-1 FR150 FR152 — the catalog carries one binding per bound operation, by library identity; T3 is unbound: serve the boot-seeded carriers of stats.mann_whitney_u, stats.correlation_matrix through review (D15 yes, throwaway axi2913acc)
- AXI-3202-template-verdict.spec.ts — A34-2 FR151 AC26 — a T1 run: the bound rule is unpublished, so the panel names its code and "unpublished"; never unbound, no sentence, no Run rule: serve the boot-seeded carriers of stats.mann_whitney_u, stats.correlation_matrix through review (D15 yes, throwaway axi2913acc)
- AXI-3202-template-verdict.spec.ts — A34-3 FR152 — a T3 run (no rule bound): the panel says unbound, as before: serve the boot-seeded carriers of stats.mann_whitney_u, stats.correlation_matrix through review (D15 yes, throwaway axi2913acc)
- AXI-3202-template-verdict.spec.ts — A34-4 FR153 AC26 — a published bound rule: Run rule goes through POST /rule-runs INTERPRET and the panel shows the stored reading: serve the boot-seeded carriers of stats.mann_whitney_u, stats.correlation_matrix through review (D15 yes, throwaway axi2913acc)
- AXI-3202-template-verdict.spec.ts — A34-5 FR160 AC30 NFR16 — a shown reading emits template_verdict_viewed once, with template id, rule code and branch only: serve the boot-seeded carriers of stats.mann_whitney_u, stats.correlation_matrix through review (D15 yes, throwaway axi2913acc)
- AXI-3204-handoff-multiplicity-b6-empty-covariates.spec.ts — A36-3 FR157 AC28 — the adjusted family runs: the matrix node settles green on the governed path: serve the boot-seeded carriers of stats.alpha_diversity, join.attach, stats.permanova, stats.permdisp, stats.alpha_diversity, stats.differential_abundance, stats.correlation_matrix through review (D15 yes, throwaway axi2913acc)
- AXI-3205-classify-rules-workspace-scope.spec.ts — AXI-3205.1 FR159, EC37, AC29 — a rule of another workspace of the same organization is not offered; the own workspace rule is: create the review identities (D15 yes, throwaway axi2913acc)
- AXI-3205-classify-rules-workspace-scope.spec.ts — AXI-3205.1 FR159, EC37, AC29 — a rule of another workspace of the same organization is not offered; the own workspace rule is: serve the boot-seeded carriers of stats.mann_whitney_u through review (D15 yes, throwaway axi2913acc)
- AXI-3205-classify-rules-workspace-scope.spec.ts — AXI-3205.1 FR159, EC37, AC29 — a rule of another workspace of the same organization is not offered; the own workspace rule is: publish the AXI-3205 classify fixture rule W1 (D15 yes, throwaway axi2913acc)
- AXI-3205-classify-rules-workspace-scope.spec.ts — AXI-3205.1 FR159, EC37, AC29 — a rule of another workspace of the same organization is not offered; the own workspace rule is: publish the AXI-3205 classify fixture rule W2 (D15 yes, throwaway axi2913acc)
- AXI-3205-classify-rules-workspace-scope.spec.ts — AXI-3205.2 EC37 — a plan step citing the other workspace rule is refused by name at compile: create the review identities (D15 yes, throwaway axi2913acc)
- AXI-3205-classify-rules-workspace-scope.spec.ts — AXI-3205.2 EC37 — a plan step citing the other workspace rule is refused by name at compile: serve the boot-seeded carriers of stats.mann_whitney_u through review (D15 yes, throwaway axi2913acc)
- AXI-3205-classify-rules-workspace-scope.spec.ts — AXI-3205.2 EC37 — a plan step citing the other workspace rule is refused by name at compile: publish the AXI-3205 classify fixture rule W1 (D15 yes, throwaway axi2913acc)
- AXI-3205-classify-rules-workspace-scope.spec.ts — AXI-3205.2 EC37 — a plan step citing the other workspace rule is refused by name at compile: publish the AXI-3205 classify fixture rule W2 (D15 yes, throwaway axi2913acc)
- AXI-3205-classify-rules-workspace-scope.spec.ts — AXI-3205.5 EC37 — a submitted plan whose classify node cites the other workspace rule is refused by name at run time: create the review identities (D15 yes, throwaway axi2913acc)
- AXI-3205-classify-rules-workspace-scope.spec.ts — AXI-3205.5 EC37 — a submitted plan whose classify node cites the other workspace rule is refused by name at run time: serve the boot-seeded carriers of stats.mann_whitney_u through review (D15 yes, throwaway axi2913acc)
- AXI-3205-classify-rules-workspace-scope.spec.ts — AXI-3205.5 EC37 — a submitted plan whose classify node cites the other workspace rule is refused by name at run time: publish the AXI-3205 classify fixture rule W1 (D15 yes, throwaway axi2913acc)
- AXI-3205-classify-rules-workspace-scope.spec.ts — AXI-3205.5 EC37 — a submitted plan whose classify node cites the other workspace rule is refused by name at run time: publish the AXI-3205 classify fixture rule W2 (D15 yes, throwaway axi2913acc)
- AXI-3213-chart-qc-tenancy.spec.ts — AXI-3213.1 — with no workspaceId, a chart with no project lists its own workspace rule and never another organization rule: serve the AXI-3213 fixture QC rules through the two-identity review (D15 yes, throwaway axi2913acc)
