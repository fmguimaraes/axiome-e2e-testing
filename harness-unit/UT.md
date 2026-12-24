# Harness Unit Tests (SI-042, tag `SHADOW`)

First `UT.md` for `harness-unit/**`. Unit coverage for pure functions inside
`tests/**/harness/*.ts` that Playwright's own `tests/` `testDir` cannot host
(a `node:test` file under `tests/` would be picked up by Playwright's
`*.spec.ts` glob and fail to import). Run via `npm run harness:unit`
(`node:test` + `tsx --test`, same runner as `staging/steps/UT.md` and
`capture/**`, zero new dependencies).

## AXI-1462/shadow.spec.ts

AXI-1631 (epic AXI-1603 — FR28/FR31 join, follow-up to AXI-1624). Covers
`correlationIdOf` (`tests/AXI-1462/harness/shadow.ts`), the extraction that
lets the FR28 shadow harness stop writing `ShadowRunRow`s with no join key
against the FR31 attempt-telemetry log stream.

| ID | Description | Status |
|----|-------------|--------|
| UT-SHADOW-1631-1 | `correlationIdOf` reads a string `correlationId` off the plan API response body | Pass |
| UT-SHADOW-1631-2 | `correlationIdOf` returns `undefined`, never a fabricated value, when the response carries none | Pass |
| UT-SHADOW-1631-3 | `correlationIdOf` rejects a non-string `correlationId` rather than coercing it | Pass |
| UT-SHADOW-1631-4 | `correlationIdOf` treats an empty-string `correlationId` as "no id", not a real join key | Pass |

AXI-1837 (epic AXI-1825). Covers `shapeOf`/`rowOf` after they stopped writing
`ruleIdsPerAttempt: []` and a `nodeType`-coarsened `shape` — both now prefer
the plan response's own `ruleIdsPerAttempt`/`shape` fields (stamped by the
`axiome-back` compiled arm, AXI-1837's backend half), falling back to the old
inference/`[]`/`1` only for a response that never carries them.

| ID | Description | Status |
|----|-------------|--------|
| UT-SHADOW-1837-1 | `shapeOf` prefers `plan.shape` over the node-type inference | Pass |
| UT-SHADOW-1837-2 | `shapeOf` falls back to node-type inference when `plan.shape` is absent | Pass |
| UT-SHADOW-1837-3 | `shapeOf` returns `'unknown'` for an undefined plan with no shape and no nodes | Pass |
| UT-SHADOW-1837-4 | `rowOf` reads `ruleIdsPerAttempt` straight off the plan response, never coarsened to `[]` | Pass |
| UT-SHADOW-1837-5 | `rowOf` prefers the TOP-LEVEL `attemptCount` over the nested `plan.attemptCount` | Pass |
| UT-SHADOW-1837-6 | `rowOf` defaults `ruleIdsPerAttempt` to `[]` for a response with no `plan.ruleIdsPerAttempt` (a non-compiled arm) | Pass |

## AXI-1604/anchor-dataset.spec.ts

AXI-1661 + AXI-1662 (epic AXI-1604 — FR28/FR30). Covers `anchorDataset`, which
resolves the dataset identity and schema every planner envelope in the shadow run
is built from. AXI-1662 moved it — and this spec — to the ONE shared module
`tests/AXI-1604/harness/anchor-dataset.ts`; it was `harness-unit/AXI-1462/governed.spec.ts`
against `tests/AXI-1462/harness/governed.ts`. Until AXI-1661
it read `columns`/`versionHash` off the workspace dataset **list** row, which
carries neither, and degraded silently to `[]` and the literal
`'sha256:unknown'` — so the 2026-09-25 FR28/FR30 shadow run asked all 46 Grados
questions of both planner arms against a dataset with no schema and measured
nothing. UT-ANCHOR-1661-1/2/3 are the tests that would have caught that: an
undescribable dataset must throw, naming the dataset and what was missing.
The live half (that the real endpoints do return a real schema) is
`tests/AXI-1604/AXI-1661-anchor-dataset-schema.spec.ts` — a unit test alone
would have been green before the fix too.

**And why eight tests were not enough (AXI-1662).** They bound ONE of two copies.
`tests/AXI-1603/harness/planner.ts` carried a near-duplicate that kept every
defect above and emitted no `categories` at all, and nothing failed, because
nothing imported it. UT-ANCHOR-1662-1 is therefore a STRUCTURAL guard over the
harness sources: a second `anchorDataset` implementation, or either degradation
literal in any envelope-building harness, fails the suite. A duplicate no test
imports is invisible to every live scenario by construction, so it has to be
decided on the source. The live half of the collapse — both harnesses building
the same envelope from the same real dataset — is
`tests/AXI-1604/AXI-1662-shared-anchor-resolver.spec.ts`.

| ID | Description | Status |
|----|-------------|--------|
| UT-ANCHOR-1661-1 | A dataset whose schema resolves to ZERO columns throws — it never yields a `columns: []` envelope | Pass |
| UT-ANCHOR-1661-2 | A dataset with no sha256 content hash throws — it never substitutes the literal `sha256:unknown` | Pass |
| UT-ANCHOR-1661-3 | A version hash that is not `sha256:<64 hex>` is refused, not forwarded | Pass |
| UT-ANCHOR-1661-4 | A dataset that profiles to ZERO variables throws rather than anchoring untyped columns | Pass |
| UT-ANCHOR-1661-5 | A non-2xx from the schema endpoint throws with the status, never a silent empty schema | Pass |
| UT-ANCHOR-1661-6 | An empty workspace returns `null` (an honest "nothing to anchor on"), not a throw | Pass |
| UT-ANCHOR-1661-7 | A dataset that is not ingested yet is never anchored on — no parquet, no schema, no hash | Pass |
| UT-ANCHOR-1661-8 | A described dataset carries real column names, profiler types, categories and the real hash | Pass |
| UT-ANCHOR-1662-1 | Exactly ONE harness implements `anchorDataset`, and no envelope-building harness can degrade one | Pass |
| UT-ANCHOR-1662-2 | The AXI-1462 and AXI-1603 harnesses build their envelopes from the SAME anchor, categories and all | Pass |
| UT-ANCHOR-1662-3 | The anchored dataset names itself with `displayName`, not the deprecated `name` | Pass |
| UT-ANCHOR-1662-4 | The shared resolver contains no silent catch and no substituted hash — every degraded path throws | Pass |

## AXI-1604/gate-readiness.spec.ts

AXI-1677 (epic AXI-1604 — FR28/FR30). The three offline halves of gate
readiness: the refusal classifier, the arm selector, and the run loop's 401
policy.

**The defect UT-SHADOW-1677-1..8 pin.** `outcomeOf` scored ANY response carrying
a `body.plan` as `planned` unless `intentUnsupported`/`plannerFallback` was set.
A legacy-arm response of one `profile` node, every inferential analysis in
`declined[]` and `datasetsUsed: []` satisfied that — so on 2026-09-25 six
questions read `planned` on the legacy arm and `unsupported` on the compiled arm
when both arms had given the same answer ("this envelope has no schema; nothing
can be planned"). The FR30 report names it the single most misleading thing in
the table. The fixtures are not invented: they are the plan shapes that occurred,
transcribed from `reports/artifacts/2026-09-25-compiled-planner-shadow-run/db-plan-rows.md`.
A plan is now `refused` when it used no dataset AND contains no node that
analyses one — both halves required, because either alone libels the other
direction. `refused` was already a member of FR28's outcome vocabulary and of
`ShadowRunOutcome` in `axiome-back`; nothing downstream needed changing.

**The defect UT-SHADOW-1677-13..15 pin.** The same run's access token expired at
Q8 of the legacy arm and 39 of 46 rows were 4-13 ms `401 Invalid token`
responses written as the outcome `unavailable` — a harness artefact in the gate
evidence, indistinguishable in the table from a planner that failed to answer,
and de-contaminated afterwards by hand from row latencies. A 401 is now either
recovered from or fatal, never a row.

| ID | Description | Status |
|----|-------------|--------|
| UT-SHADOW-1677-1 | The recorded legacy Q1 plan PL-ac2885c4 scores `refused`, not `planned` | Pass |
| UT-SHADOW-1677-2 | All seven recorded legacy plans of the 2026-09-25 run score `refused` | Pass |
| UT-SHADOW-1677-3 | A plan that used a dataset and carries an analysis node is `planned` | Pass |
| UT-SHADOW-1677-4 | A genuine profiling plan that DID use a dataset is not libelled as a refusal | Pass |
| UT-SHADOW-1677-5 | A plan that used no dataset and declined nothing is still a refusal — it analysed nothing | Pass |
| UT-SHADOW-1677-6 | The planner's own `intentUnsupported` outranks the inferred refusal (FR30(a) counts it) | Pass |
| UT-SHADOW-1677-7 | The planner's own `plannerFallback` outranks the inferred refusal (FR30(b) counts it) | Pass |
| UT-SHADOW-1677-8 | A non-2xx or plan-less body stays `unavailable`; a plan carrying neither field is not invented into a refusal | Pass |
| UT-SHADOW-1677-9 | `SHADOW_RUN_ARMS` unset or empty runs every arm — the default is unchanged | Pass |
| UT-SHADOW-1677-10 | `SHADOW_RUN_ARMS=compiled` runs the compiled arm alone (FR30(c) v0.5 dropped the legacy comparison) | Pass |
| UT-SHADOW-1677-11 | `SHADOW_RUN_ARMS` accepts a list and tolerates spacing and case | Pass |
| UT-SHADOW-1677-12 | An arm not named in `SHADOW_RUN_ARMS` never runs by accident | Pass |
| UT-SHADOW-1677-13 | A 401 that survives re-authentication FAILS the run — it is never written as a row | Pass |
| UT-SHADOW-1677-14 | A 401 followed by a successful refresh is retried and recorded normally | Pass |
| UT-SHADOW-1677-15 | The token is re-minted proactively every N questions, before it can expire | Pass |

## AXI-1604/synthetic-grados-cohort.spec.ts

AXI-1677 (epic AXI-1604 — FR28/FR29/FR30). The synthetic Grados-shaped fixture
the FR30 gate run is measured on.

**The data is synthetic.** No cohort-level Grados dataset exists anywhere — the
paper published summary tables only. The COLUMN SCHEMA is transcribed from
`GRADOS_DATASET` (`axiome-back/.../compile/__fixtures__/grados-golden-intents.ts`),
the `PlannerDatasetSchema` all 46 golden `AnalysisIntent`s were hand-authored
against; the VALUES are fixed-seed PRNG output. It exists so the compiled planner
can be MEASURED on questions that have a matching column, and it is **not**
evidence about IgG4-RD. The categorical levels are written as TEXT because the
profiler types a numerically-coded column `numeric` with no categories at all,
which would put the live envelope in direct contradiction with the declaration.

UT-GRADOS-1677-5 is a DRIFT guard: `synthetic-grados-schema.ts` is a copy of a
declaration in another repo (the two share no package), and a column renamed or a
domain changed on the `axiome-back` side would otherwise leave the seeded dataset
quietly seating the old schema. It skips — loudly, never silently — where no
sibling `axiome-back` checkout exists.

| ID | Description | Status |
|----|-------------|--------|
| UT-GRADOS-1677-1 | The CSV header is exactly the declared `GRADOS_DATASET` columns, in declaration order | Pass |
| UT-GRADOS-1677-2 | Every categorical column observes its declared domain exactly — no stray level, no missing level | Pass |
| UT-GRADOS-1677-3 | The cohort and longitudinal structure the bank asks about is present (3 groups, 2 timepoints for treated subjects, both representation levels) | Pass |
| UT-GRADOS-1677-4 | The committed CSV regenerates byte-identically from its generator | Pass |
| UT-GRADOS-1677-5 | The copied schema still matches `GRADOS_DATASET` in `axiome-back` | Pass |

## AXI-1604/synthetic-grados-seed-fidelity.spec.ts

AXI-1694 (epic AXI-1687 — FR56/FR57, SI-044). Before this story `absolute_count`
was `pct × the subject's ONE total lymphocyte count`, applied FLAT to every
column regardless of nesting; lymphocyte count was one draw per subject, same
distribution in every disease group; timepoints were independent draws with no
shared subject term. So the two unit readings could never disagree for a fixed
subject, pSS lymphopenia could not exist, and pairing baseline against
post-treatment could not show a real subject effect. This story fixes all
three (see the provenance block in `generate-synthetic-grados-cohort.ts`) and
these tests pin the fix, read off the regenerated committed CSV. Bank intents
are unchanged (FR57) — nothing here alters `GRADOS_DATASET`, `grados-golden-
intents.ts` or `synthetic-grados-schema.ts`'s column contract.

**Not covered here (FR58, recorded not hidden).** "Pairing changes a paired
result" (AC57) is a property of the STATISTIC that consumes paired rows, not
of the seed — it is asserted where that statistic runs. UT-GRADOS-1694-5
proves the seed now carries the subject effect (`r(baseline, post) > 0`) a
paired statistic needs in order to differ from its unpaired twin; it does not
run that statistic itself.

| ID | Description | Status |
|----|-------------|--------|
| UT-GRADOS-1694-1 | The TFH-compartment triad (`tfh1+tfh2+tfh17`) stays within its declared 100% total except on the declared `n % 17 === 0` overflow rows, which exceed it by a guaranteed margin | Pass |
| UT-GRADOS-1694-2 | Every nested `absolute_count` child (`foxp3_pct` of CD4, `plasmablast_pct` of B cells) is at most its real parent's absolute value — the parent chain, not the flat lymphocyte count | Pass |
| UT-GRADOS-1694-3 | Baseline total lymphocyte count is lower for pSS than for the other two disease groups (pSS lymphopenia) | Pass |
| UT-GRADOS-1694-4 | Post-rituximab lymphocyte count is lower than the same subjects' own baseline | Pass |
| UT-GRADOS-1694-5 | Baseline and post-treatment lymphocyte counts are positively correlated within a subject — the subject effect is real, not accidental | Pass |
| UT-GRADOS-1694-6 | The two unit readings of a nested measure (`foxp3_pct`) can disagree — a subject pair can rank differently under `pct_of_parent` than under `absolute_count` | Pass |

## AXI-1687/shadow-subset.spec.ts

AXI-1689 (epic AXI-1687 — FR50, FR51, FR53, FR55, NFR1, EC23–EC25). Covers the
harness half of the ONE live-spend guard (`decideHarnessLiveSpend`), the bank
subset (`selectQuestions`), the FR51 `not_answered: deadline` outcome
(`outcomeOf`/`notAnsweredReasonOf`), the FR50 abort-on-400 loop
(`runShadowBankGuarded`), the run sidecar (`writeShadowRunSummary`) and the
STRUCTURAL PIN of the row shape against `axiome-back`'s
`libs/contracts/src/guided-analysis/shadow-run-row.contract.ts` — all in
`tests/AXI-1462/harness/shadow.ts`. The backend half of the guard is
`provider/live-spend-guard.spec.ts` on the back side; nothing here can spend.

| ID | Description | Status |
|----|-------------|--------|
| UT-SUBSET-1689-1 | An unset or blank `SHADOW_RUN_QUESTIONS` selects the whole bank, in bank order | Pass |
| UT-SUBSET-1689-2 | A comma-separated subset is returned in BANK order, deduplicated, whitespace-tolerant | Pass |
| UT-SUBSET-1689-3 | An id the bank does not carry THROWS naming it — never a silent whole-bank run | Pass |
| UT-HGUARD-1689-1 | Unset ⇒ refused `not_configured` — the default spends nothing (EC23) | Pass |
| UT-HGUARD-1689-2 | A value that is not a registry row id is refused `invalid_row_id` (EC25) | Pass |
| UT-HGUARD-1689-3 | A valid row id with no readable registry is refused `no_registry` | Pass |
| UT-HGUARD-1689-4 | A row the registry does not carry is refused `row_not_registered` | Pass |
| UT-HGUARD-1689-5 | A registered row with no written go is refused `row_not_go` | Pass |
| UT-HGUARD-1689-6 | A registered row with a written go is allowed and the row id is echoed | Pass |
| UT-HGUARD-1689-7 | `E2E_LIVE_LLM` is NOT a go — the older opt-in never unlocks a paid bank (NFR1) | Pass |
| UT-OUTCOME-1689-1 | A deadline is `not_answered: deadline`, never an honest `unsupported` and never a plan (FR51) | Pass |
| UT-OUTCOME-1689-2 | Every other unsupported reason stays `unsupported`; an answered row carries NO reason key | Pass |
| UT-ROWKEYS-1689-1 | The harness row key set is byte-identical to the axiome-back contract (structural pin, FR55) | Pass |
| UT-ABORT-1689-1 | An unconfigured guard refuses BEFORE any call — one `not_answered: guard` row per selected question, zero requests | Pass |
| UT-ABORT-1689-2 | With a go, the first HTTP 400 aborts the run — the 400 question and every later one are `not_answered: aborted`, status `INVALID` | Pass |
| UT-ABORT-1689-3 | With a go and no 400 the subset completes and the rows are the ordinary ones | Pass |
| UT-SIDECAR-1689-1 | The run summary sidecar records status, guard decision, subset and abort point beside the rows | Pass |
| UT-GRADOS-1700-1 | The staged seed filename carries a 12-hex content digest and keeps the .csv suffix | Pass |
| UT-GRADOS-1700-2 | Identical bytes stage under the same name (idempotent re-run) | Pass |
| UT-GRADOS-1700-3 | Changed bytes stage under a NEW name (a new dataset version, never the old one served stale) | Pass |

## AXI-1811/shadow-recorded-transport.spec.ts

**AXI-1857 (2026-09-28): the `SHADOW_RUN_TRANSPORT` axis described next is
DELETED** — the harness's own env could buy a free run against a `live`
backend. 001–005 are retired; 006–013 now drive the transport through the
backend's statement (AXI-1716), never env.

AXI-1811 (epic AXI-1687 — R-LLM-1, FR113–FR115). The recorded-transport axis
of `decideHarnessLiveSpend` (`SHADOW_RUN_TRANSPORT=recorded`, no spend-go
needed, refused as `ambiguous_transport` alongside a spend-go), the ONE
`transportLabelFor` mapping to the `transport` row label (`'live'` |
`'claude-code'`, present only on a row an actual call was attempted under),
and the loud `recording_missing` miss (`not_answered: recording_missing`,
never an honest `unsupported` verdict, pending sha named via
`pendingRecordingShaOf` and logged to stderr). Extends AXI-1689's
`shadow-subset.spec.ts` coverage of the same decision function; no second
gate was added. No live backend; nothing here can spend.

| ID | Description | Status |
|----|-------------|--------|
| UT-HGUARD-1811-001 | ~~`SHADOW_RUN_TRANSPORT=recorded` is allowed with NO spend-go and no registry~~ | Retired (AXI-1857) |
| UT-HGUARD-1811-002 | ~~`SHADOW_RUN_TRANSPORT=recorded` is case/whitespace tolerant~~ | Retired (AXI-1857) |
| UT-HGUARD-1811-003 | ~~`SHADOW_RUN_TRANSPORT=recorded` together with a spend-go is refused `ambiguous_transport`~~ | Retired (AXI-1857) |
| UT-HGUARD-1811-004 | ~~An unset or non-"recorded" `SHADOW_RUN_TRANSPORT` leaves the live-spend decision byte-for-byte unchanged~~ | Retired (AXI-1857) |
| UT-HGUARD-1811-005 | ~~`E2E_LIVE_LLM` is still NOT a go on the recorded axis either (NFR1, one knob)~~ | Retired (AXI-1857) |
| UT-HGUARD-1811-006 | `transportLabelFor` maps `spendMode` free_recorded→claude-code, registered_live→live, refusal or no spend mode→undefined (AXI-1857) | Pass |
| UT-HGUARD-1811-007 | A run against a backend stating `recorded` labels every answered row `claude-code`, never `live` | Pass |
| UT-HGUARD-1811-008 | A live-go run labels every answered row `live` | Pass |
| UT-HGUARD-1811-009 | A guard-refused run carries no transport label — no call was made to label | Pass |
| UT-HGUARD-1811-010 | Every row key stays within the closed `SHADOW_RUN_ROW_KEYS` set (`transport` included) | Pass |
| UT-HGUARD-1811-011 | A `recording_missing` response is `not_answered`, never an honest `unsupported` verdict | Pass |
| UT-HGUARD-1811-012 | `pendingRecordingShaOf` names the pending payload sha from the miss detail | Pass |
| UT-HGUARD-1811-013 | A `recording_missing` row from a guarded run is scored `not_answered` and named in the result, never counted as an answer | Pass |
| UT-HGUARD-1857-001 | `SHADOW_RUN_TRANSPORT=recorded` against a LIVE backend is refused before any call; no row is labelled free | Pass |
| UT-HGUARD-1857-002 | `SHADOW_RUN_TRANSPORT=recorded` + a registered go against a LIVE backend is a paid run labelled `live`, never `claude-code` | Pass |
| UT-HGUARD-1857-003 | `shadowRunProvenanceOf` labels an allowed decision `live` only when it states `registered_live`; an unstated spend mode is `none`, never presumed free (Opus advisory B) | Pass |

## AXI-1687/recorded-bank-run.spec.ts

AXI-1716 (epic AXI-1687, area P re-scope). Covers the blocker that made a FREE
recorded bank run impossible: `runShadowBankGuarded` gated every run on the FR116
paid-run go, with no transport awareness, so a run against a `recorded` backend —
which reads no key and spends nothing — was refused and every row scored
`not_answered` at the gate, failing condition (a).

The rule this file holds: a run is free **only** when the backend that will serve
the calls says so (`GET /api/v1/guided-analysis/llm-transport`, answered by
`organization-service`). Nothing in the harness's own environment can make a run
free — a self-asserted `SHADOW_RUN_TRANSPORT=recorded` would be a straight bypass
of FR116 — and the paid procedure is byte-for-byte unchanged. Nothing here can
spend; no backend is contacted.

| ID | Description | Status |
|----|-------------|--------|
| UT-SHADOW-1716-001 | A 200 naming `organization-service` with a legal mode IS the statement | Pass |
| UT-SHADOW-1716-002 | A non-200 probe is `unknown`, never a mode | Pass |
| UT-SHADOW-1716-003 | A reply not naming `organization-service` is `unknown`, even when it says `recorded` | Pass |
| UT-SHADOW-1716-004 | An unrecognised or absent mode is `unknown`, never defaulted to `recorded` | Pass |
| UT-SHADOW-1716-005 | A `live` statement reads as live — a paid backend is never mistaken for a free one | Pass |
| UT-SHADOW-1716-006 | The probe reads the documented route and passes the workspace header | Pass |
| UT-SHADOW-1716-007 | A backend that cannot be asked yields `unknown` and does not throw the run | Pass |
| UT-SHADOW-1716-008 | A RECORDED backend is allowed with NO registry, NO go and NO row id (the blocker) | Pass |
| UT-SHADOW-1716-009 | A LIVE backend keeps FR116 exactly — all five refusal reasons still reachable | Pass |
| UT-SHADOW-1716-010 | A LIVE backend with a registered written go is allowed, `registered_live`, row id echoed | Pass |
| UT-SHADOW-1716-011 | An UNKNOWN transport never buys a free run, and never breaks a registered live one | Pass |
| UT-SHADOW-1716-012 | BYPASS — a harness claiming `recorded` in its OWN env against a LIVE backend is REFUSED | Pass |
| UT-SHADOW-1716-013 | BYPASS — a `recorded` claim made by something other than `organization-service` is refused | Pass |
| UT-SHADOW-1716-014 | `decideHarnessLiveSpend` itself is untouched — it states no transport and no spend mode | Pass |
| UT-SHADOW-1716-015 | A recorded run is labelled `claude-code` at `0 USD (claude-code, blind)`, never `live` | Pass |
| UT-SHADOW-1716-016 | A registered live run is labelled `live` and points at its registry row for the budget | Pass |
| UT-SHADOW-1716-017 | A refused run is labelled `none` and names the refusal — no call, no claim | Pass |
| UT-SHADOW-1716-018 | Against a RECORDED backend the bank actually runs with no go — the blocker is gone | Pass |
| UT-SHADOW-1716-019 | Against a LIVE backend with no go the run is still refused before any call | Pass |
| UT-SHADOW-1716-020 | An unreachable probe is `unknown` and the run is refused, not crashed | Pass |
| UT-SHADOW-1716-021 | The run sidecar records the transport statement and the provenance beside the guard | Pass |

## AXI-1825/shadow-evidence-verdict.spec.ts

AXI-1830 (epic AXI-1825). The AXI-1614 shadow-run spec asserted only one row per
selected question, so the FR113 recorded first pass (2026-09-28: 9 of 9
`fallback` / `provider_not_configured` in ~70 ms) passed green. Its pass/fail is
now `shadowRunEvidenceVerdict` (`tests/AXI-1462/harness/shadow.ts`), fed by a
per-question `responseFacts` side table (`planner`, `plannerFallback`,
`fallbackReason`) that `runShadowBankGuarded` collects beside the rows — never
on them, since the row key set is a closed contract with `axiome-back`. A run
fails when it is guard-refused, INVALID, served (even once) by a
`provider_not_configured` fallback, planned by a different arm than
`SHADOW_RUN_PROVIDER`, or answered by the provider zero times. Driven through
`runShadowBankGuarded` against a stubbed backend; nothing here can spend.

| ID | Description | Status |
|----|-------------|--------|
| UT-SHADOW-1830-001 | The FR113 first pass (9/9 `provider_not_configured`) FAILS, though it still satisfies the old one-row-per-question check | Pass |
| UT-SHADOW-1830-002 | ONE `provider_not_configured` fallback fails the run even when the provider answered the rest | Pass |
| UT-SHADOW-1830-003 | A guard-refused run fails as `guard_refused`; no call is made and no response facts exist | Pass |
| UT-SHADOW-1830-004 | A run aborted on a 400 fails as `run_invalid` even after answered questions, naming the aborted question | Pass |
| UT-SHADOW-1830-005 | A recorded run of nothing but `recording_missing` fails as `no_provider_answer`, pointing at `llm-debug:record` | Pass |
| UT-SHADOW-1830-006 | A run of nothing but HTTP 5xx and `provider_unavailable` fallbacks fails as `no_provider_answer` | Pass |
| UT-SHADOW-1830-007 | A backend configured with the deterministic arm (every row `planned`, `plannerFallback: false`) fails as `arm_mismatch` | Pass |
| UT-SHADOW-1830-008 | A run labelled `compiled` against a backend serving `anthropic` fails as `arm_mismatch` | Pass |
| UT-SHADOW-1830-009 | A run the provider answered in full is ok | Pass |
| UT-SHADOW-1830-010 | One provider answer among recording misses and `provider_unavailable` fallbacks is ok — scoring is the gate's job | Pass |
| UT-SHADOW-1830-011 | An all-`attempts_exhausted` run is ok — the provider answered and was rejected every time | Pass |
| UT-SHADOW-1830-012 | `providerAnswered` counts a fallback only for `attempts_exhausted`, never another or an absent reason | Pass |
| UT-SHADOW-1830-013 | A fallback that refused its declared scope (AXI-1730) reads `unsupported` but is NOT a provider answer | Pass |
| UT-SHADOW-1830-014 | `unavailable` / `not_answered` rows and rows with no response facts are never a provider answer; an absent `planner` is not evidence against the arm | Pass |
| UT-SHADOW-1830-015 | `responseFactsOf` reads `planner`/`plannerFallback`/`fallbackReason` and drops non-string values | Pass |
| UT-SHADOW-1830-016 | `tallyShadowRunOutcomes` qualifies each outcome and counts in first-seen order | Pass |
| UT-SHADOW-1830-017 | Precedence — guard beats INVALID beats `provider_not_configured` beats `arm_mismatch` beats no answer | Pass |
| UT-SHADOW-1830-018 | The provider label is matched case-insensitively, as `shouldRunArm` reads `SHADOW_RUN_PROVIDER` | Pass |

## AXI-1865/riaz-live-wiring.spec.ts

AXI-1865 (epic AXI-1825). `SHADOW_RUN_BANK=riaz` swaps the Grados bank for the
10 Riaz 2017 catalog questions Q2–Q11 (`tests/AXI-1865/fixtures/riaz-questions.json`),
and `decideBudgetCap` (`tests/AXI-1462/harness/shadow.ts`) refuses a run up front
when `SHADOW_RUN_MAX_USD_PER_QUESTION` × questions exceeds `SHADOW_RUN_BUDGET_USD`.
The cap is OR-ed into the existing FR116 guard: it can only refuse spend, never
enable it. A per-question ceiling set without a budget is inert (`no_cap`). Used
for the owner-authorised live run RUN-2026-10-05-02; nothing here can spend.

| ID | Description | Status |
|----|-------------|--------|
| UT-SHADOW-1865-001 | The Riaz bank is exactly the 10 catalog questions Q2..Q11 | Pass |
| UT-SHADOW-1865-002 | No cap set means no cap | Pass |
| UT-SHADOW-1865-003 | 10 × 0.103 USD fits exactly within 1.03 USD (integer micro-USD) | Pass |
| UT-SHADOW-1865-004 | 11 questions at 0.103 USD abort over a 1.03 USD cap | Pass |
| UT-SHADOW-1865-005 | A cap without a per-question ceiling fails closed | Pass |
| UT-SHADOW-1865-006 | A non-numeric or non-positive cap fails closed | Pass |
| UT-SHADOW-1865-007 | An over-cap live selection the guard would allow is refused before any call | Pass |
| UT-SHADOW-1865-008 | An unknown bank name throws before any call | Pass |

## AXI-1911/comparator.spec.ts

AXI-1921 (epic AXI-1911 — FR5, AC5, D8, SI-042; review bounce #1 rework). A
TypeScript PORT of axiome-bio-compute's own decided tolerance comparator +
non-finite envelope (`tests/validation/fixtures/comparator.py`/`encoding.py`,
AXI-1919), used by the release round-trip runner
(`tests/AXI-1911/AXI-1921-round-trip-runner.spec.ts`) so a real governed
run's stored result is judged by the SAME numerical rules the Python parity
harness already uses. Covers the same edge cases as the Python suite's own
`test_comparator.py`/`test_encoding.py` one-for-one, read directly from
bio-compute `origin/main` for this rework rather than from memory
(near-zero relative floor, inclusive boundary, `log_p` domain-before-clamp,
NaN==NaN, infinite sign handling, `exact`'s bool-is-distinct rule,
missing-vs-null-vs-value, the real `{"__float__": ...}` envelope round-trip
and its strict rejection, array/record recursion, refusal-fixture
comparison with mandatory `message_contains` (AXI-1957), an unrecognised
fixture shape erroring loudly, and a mutation check). No network, no
browser.

| ID | Description | Status |
|----|-------------|--------|
| UT-RTT-1 | Relative tolerance near zero is floored by ABS_FLOOR (1e-12), never collapsing to zero | Pass |
| UT-RTT-2 | Relative boundary exactly at tolerance is inclusive (passes) | Pass |
| UT-RTT-3 | Relative boundary just outside tolerance fails | Pass |
| UT-RTT-4 | log_p domain check runs BEFORE any clamp — an out-of-[0,1] value fails, never passes via clamping | Pass |
| UT-RTT-5 | log_p in-domain underflow values are floored to LOG_P_EPS (1e-300) and compared by log difference | Pass |
| UT-RTT-6 | log_p an infinite value is out of domain (fails), never a clamp target | Pass |
| UT-RTT-7 | NaN vs NaN passes for every numeric/exact kind | Pass |
| UT-RTT-8 | NaN vs a number fails for every numeric kind | Pass |
| UT-RTT-9 | +Infinity vs +Infinity and -Infinity vs -Infinity pass | Pass |
| UT-RTT-10 | +Infinity vs -Infinity fails | Pass |
| UT-RTT-11 | Signed zero (0 vs -0) passes under absolute/relative (IEEE equality) | Pass |
| UT-RTT-12 | exact — bool is a distinct type: true vs 1 fails in both directions | Pass |
| UT-RTT-13 | exact — bool vs bool, equal values pass | Pass |
| UT-RTT-14 | exact — int/float are one numeric class: 20 vs 20.0 passes | Pass |
| UT-RTT-15 | exact — a different number fails | Pass |
| UT-RTT-16 | exact — type AND value must match for non-numeric, non-bool values | Pass |
| UT-RTT-17 | monte_carlo is treated as an absolute band around expected | Pass |
| UT-RTT-18 | A field missing from actual fails, distinct from "actual is null" | Pass |
| UT-RTT-19 | Expected null (NA) + actual null on a NULLABLE field passes | Pass |
| UT-RTT-20 | Expected null (NA) + actual null on a NON-nullable field fails | Pass |
| UT-RTT-21 | Expected a value, actual is null fails distinctly from "missing" | Pass |
| UT-RTT-22a | NaN round-trips through the real `{"__float__": "nan"}` envelope (replaces bounce #1's invented bare-string scheme) | Pass |
| UT-RTT-22b | +Infinity round-trips through the envelope | Pass |
| UT-RTT-22c | -Infinity round-trips through the envelope | Pass |
| UT-RTT-22d | The envelope decode recurses into nested lists and dicts | Pass |
| UT-RTT-22e | An envelope with an extra sibling key is rejected ("malformed non-finite envelope") | Pass |
| UT-RTT-22f | An unrecognised envelope token is rejected ("unknown non-finite token") | Pass |
| UT-RTT-23 | compareFixture passes only when every field passes, and names the first failing field | Pass |
| UT-RTT-24 | A mutated expected value makes compareFixture fail, naming the field (mutation check, AC5) | Pass |
| UT-RTT-25 | Matching arrays pass | Pass |
| UT-RTT-26 | An array element mismatch names the failing index (`x[2]`) | Pass |
| UT-RTT-27 | Array length mismatch fails, naming both lengths | Pass |
| UT-RTT-28 | Matching nested records pass | Pass |
| UT-RTT-29 | A record missing a key fails, naming it | Pass |
| UT-RTT-30 | A matching refusal fixture passes (code/severity/message_contains all match) | Pass |
| UT-RTT-31 | A wrong refusal code fails | Pass |
| UT-RTT-32 | An unrecognised `case_kind` makes compareFixture throw "unsupported fixture shape," never a silent pass | Pass |
| UT-RTT-33 | A refusal fixture missing the mandatory `message_contains` (AXI-1957, FR16) throws rather than silently skipping the message check | Pass |
| UT-RTT-34 | A refusal with the right code/severity but a non-matching message substring fails | Pass |

## AXI-2318/prod-suite.spec.ts

AXI-2318 (epic AXI-2309 — FR28–FR30, FR32, FR33, NFR5, NFR6, EC9; SI-042). The
prod E2E daily-suite harness (`tests/AXI-2309/harness/prod-suite/`): configuration,
the EC9 isolation guard and the forbidden-org request tripwire, fixtures resolved by
ID and verified by content hash (FR29), the FR30 run order (Paul's methods first,
then the full active catalogue), the case seam AXI-2319 plugs its pass rule into,
the deterministic report (FR33/NFR6) and its publication (S3 key layout, secret
scan, 2-file staging). 6039–6045 (review bounce #1): `PROD_E2E_FORBIDDEN_ORG_IDS` is
required and fails closed (missing, blank, separator-only or any non-UUID entry),
the client and the guard refuse an empty list, and the executor result contract
(known outcome, scalar facts only) is enforced at runtime. HTTP is a scripted fake
transport — no network, no browser.

| ID | Description | Status |
|----|-------------|--------|
| UT-PRODE2E-6000 | a config with nothing set names EVERY missing variable at once | Pass |
| UT-PRODE2E-6001 | a full config parses, trims the API origin and splits the forbidden-id list | Pass |
| UT-PRODE2E-6002 | a run id that is not a safe path segment is refused; an empty one gets a local id | Pass |
| UT-PRODE2E-6003 | the daily suite is enabled only by PROD_E2E_SUITE=1\|true | Pass |
| UT-PRODE2E-6004 | a request whose path names a forbidden org id is refused BEFORE the transport is called | Pass |
| UT-PRODE2E-6005 | a request whose BODY names a forbidden org id is refused before sending | Pass |
| UT-PRODE2E-6006 | the client sends the bearer + workspace headers, and no Authorization header without a token | Pass |
| UT-PRODE2E-6007 | exactly one visible org, the configured one, passes the confinement check | Pass |
| UT-PRODE2E-6008 | a visible CeRAINOM-IgG4 org is FORBIDDEN_ORG_VISIBLE, even when it is the configured one | Pass |
| UT-PRODE2E-6009 | an identity seeing more than one org is IDENTITY_NOT_CONFINED | Pass |
| UT-PRODE2E-6010 | an identity seeing no org at all is IDENTITY_NOT_CONFINED, never a pass | Pass |
| UT-PRODE2E-6011 | one visible org that is not PROD_E2E_ORG_ID is ORG_MISMATCH | Pass |
| UT-PRODE2E-6012 | a configured org on the forbidden-id list aborts before ANY request is made | Pass |
| UT-PRODE2E-6013 | a workspace owned by another org is WORKSPACE_OUTSIDE_TEST_ORG | Pass |
| UT-PRODE2E-6014 | forbidden-org matching is normalized over name AND slug, and exact on id | Pass |
| UT-PRODE2E-6015 | PROD_E2E_FIXTURE_IDS that is not JSON is FIXTURE_IDS_MALFORMED | Pass |
| UT-PRODE2E-6016 | a manifest key with no id, or a non-UUID id, is FIXTURE_ID_MISSING | Pass |
| UT-PRODE2E-6017 | a fixture id that does not resolve is FIXTURE_NOT_FOUND and nothing is uploaded | Pass |
| UT-PRODE2E-6018 | a dataset whose rawFileHash differs from the committed bytes is FIXTURE_HASH_MISMATCH | Pass |
| UT-PRODE2E-6019 | a fixture dataset outside the test workspace, or deleted, is refused | Pass |
| UT-PRODE2E-6020 | the committed fixtures are byte-identical to the Microbiote final reference set inputs | Pass |
| UT-PRODE2E-6021 | provisioning REUSES a dataset already holding the same bytes — no upload | Pass |
| UT-PRODE2E-6022 | provisioning uploads a missing fixture once: initiate -> presigned PUT -> finalize | Pass |
| UT-PRODE2E-6023 | Paul's methods come first in PAUL_OPERATIONS order, then the rest by code | Pass |
| UT-PRODE2E-6024 | an empty catalogue is CATALOGUE_EMPTY — never a vacuous "full catalogue" pass | Pass |
| UT-PRODE2E-6025 | duplicate rows collapse by id; every rule carrying a Paul operation runs; missing ones are listed | Pass |
| UT-PRODE2E-6026 | the catalogue read pages through and keeps only published SYSTEM rules | Pass |
| UT-PRODE2E-6027 | cases run sequentially in plan order; a throwing case is recorded as error and the run continues | Pass |
| UT-PRODE2E-6028 | the placeholder executor records not-evaluated with a reason — never pass | Pass |
| UT-PRODE2E-6029 | the report summarizes outcomes/phases and is aborted exactly when an abort is recorded | Pass |
| UT-PRODE2E-6030 | serialization is deterministic (fixtures sorted, facts key-sorted) and the Markdown derives from it | Pass |
| UT-PRODE2E-6031 | a report built by the suite carries no URL, hostname or credential (NFR3) | Pass |
| UT-PRODE2E-6032 | the secret scanner names every token / credential shape and passes a clean report | Pass |
| UT-PRODE2E-6033 | publication refuses a report carrying a secret, a wrong schema version or an unsafe run id | Pass |
| UT-PRODE2E-6034 | S3 keys are <prefix>/<date>/<runId>/<file>, repo dir is reports/AXI-2318/<date>-prod-daily-<runId> | Pass |
| UT-PRODE2E-6035 | a login failure is recorded as an aborted report (config/LOGIN_FAILED), not a missing one | Pass |
| UT-PRODE2E-6036 | an isolation abort stops the run before any fixture or catalogue read | Pass |
| UT-PRODE2E-6037 | a run that cannot read its configuration still yields a report naming what is missing | Pass |
| UT-PRODE2E-6038 | staging copies ONLY report.json + report.md and the plan lists exactly those two | Pass |
| UT-PRODE2E-6039 | a missing, blank or separator-only PROD_E2E_FORBIDDEN_ORG_IDS fails the config, naming it | Pass |
| UT-PRODE2E-6040 | any non-UUID entry rejects the WHOLE forbidden list — a typo never quietly shrinks it | Pass |
| UT-PRODE2E-6041 | an API client cannot be built with an empty or blank forbidden list | Pass |
| UT-PRODE2E-6042 | the isolation guard refuses an empty forbidden list (FORBIDDEN_IDS_MISSING) before any request | Pass |
| UT-PRODE2E-6043 | a visible org whose NAME is innocuous but whose id is forbidden is FORBIDDEN_ORG_VISIBLE | Pass |
| UT-PRODE2E-6044 | an executor returning nested facts or an unknown outcome is recorded as error, never trusted | Pass |
| UT-PRODE2E-6045 | the executor contract rejects a non-finite number fact and a non-string reason | Pass |

## AXI-2319/pass-rule.spec.ts

AXI-2319 (epic AXI-2309 — FR31, FR14, AC12; SI-042 + SI-053). The prod E2E PASS
RULE plugged into AXI-2318's case seam (`dailyExecutor` =
`createPassRuleExecutor()`): Paul's methods judged on his slide targets (printed
precision) AND R parity (statistic relative 1e-9, p-value |Δ ln p| ≤ 1e-6) from the
committed, freshness-guarded `paul-r-reference.json`; every other rule on run
SUCCEEDED + its default chart rendered; the run driver's dedup re-execution,
bounded waits and refusal detail; the workbench's reuse-by-name; the recipes; and
`not-evaluated` (never `pass`) for what the suite cannot judge — including a run
answered from the dedup cache that could not be re-executed (engine did not run today). HTTP is a scripted
fake platform — no network, no browser, no Docker.

| ID | Description | Status |
|----|-------------|--------|
| UT-PRODE2E-6046 | Paul's target is checked at the precision the slide prints it | Pass |
| UT-PRODE2E-6047 | 'ns' means the adjusted p is above 0.05 — 0.05 itself and below are significant | Pass |
| UT-PRODE2E-6048 | an unparseable target is a failure, never a pass | Pass |
| UT-PRODE2E-6049 | a p-value agrees with R within \|Δ ln p\| ≤ 1e-6, and a non-positive p never passes loosely | Pass |
| UT-PRODE2E-6050 | a statistic agrees with R within relative 1e-9; a sign flip or a 1e-8 drift fails | Pass |
| UT-PRODE2E-6051 | a check reads exactly ONE result row — none or two matching rows is a failure | Pass |
| UT-PRODE2E-6052 | a missing, null or string value is a failure, never coerced | Pass |
| UT-PRODE2E-6053 | a value must satisfy BOTH Paul's slide and R — either alone is not a pass | Pass |
| UT-PRODE2E-6054 | the committed R reference is fresh, complete, and itself reproduces every one of Paul's slide targets | Pass |
| UT-PRODE2E-6055 | a reference generated from other probes, another R script or other fixture bytes is refused as stale | Pass |
| UT-PRODE2E-6056 | a probe with no R entry, or a checked row R never computed, is refused at load | Pass |
| UT-PRODE2E-6057 | every one of Paul's operations has at least one probe, and probes bind only real fixture columns | Pass |
| UT-PRODE2E-6058 | every catalogue recipe binds only real fixture columns | Pass |
| UT-PRODE2E-6059 | a chart payload passes only with data and no error (an object of empty series is not data) | Pass |
| UT-PRODE2E-6060 | only SUCCEEDED passes the run check; FAILED, refused, timed-out and un-replayed DEDUPED all fail | Pass |
| UT-PRODE2E-6061 | a DEDUPED STATISTICAL run is re-executed from its canonical record and the FRESH run is judged | Pass |
| UT-PRODE2E-6062 | a DEDUPED non-STATISTICAL run is NOT fresh evidence — reported deduped, not re-executed, and refused by the freshness verdict; a replay that dedups again never passes (inverted in review round 1, B1) | Pass |
| UT-PRODE2E-6063 | a refused submission is REFUSED with its status, code and message — never the rest of the response body | Pass |
| UT-PRODE2E-6064 | a run that never leaves QUEUED is a TIMEOUT within the bounded wait | Pass |
| UT-PRODE2E-6065 | the chart check finds the recommended spec of THIS run and waits for a ready payload | Pass |
| UT-PRODE2E-6066 | a render that never becomes ready fails with the lineage diagnostic — the stale artifact never passes it | Pass |
| UT-PRODE2E-6067 | a ready render whose payload is an error or empty is a failure | Pass |
| UT-PRODE2E-6068 | the workbench reuses the project and SAP of the same name in THIS workspace, ignoring look-alikes | Pass |
| UT-PRODE2E-6069 | the workbench creates what is missing, and a scope is created once then reused | Pass |
| UT-PRODE2E-6070 | a non-runnable rule and an operation with no recipe are not-evaluated with a reason, never pass | Pass |
| UT-PRODE2E-6071 | a catalogue rule passes on SUCCEEDED + default chart rendered, and fails when the run FAILED | Pass |
| UT-PRODE2E-6072 | a default chart that is undeclared, or declared for the result surface only, is not-evaluated even when the run SUCCEEDED | Pass |
| UT-PRODE2E-6073 | a Paul case passes when every probe reproduces the slide and R, each probe running the case's own rule | Pass |
| UT-PRODE2E-6074 | a Paul case with one value off R, or one probe run FAILED, FAILS and names it; the chart is not part of Paul's verdict | Pass |
| UT-PRODE2E-6075 | after 3 consecutive never-ready renders later cases stop waiting (breaker) but still FAIL; the daily executor is no longer the placeholder | Pass |
| UT-PRODE2E-6076 | a field-level submission refusal names its fields (bounded), and still never echoes other body content | Pass |
| UT-PRODE2E-6077 | every split rule asks its own question per run (unique questionKey), and contingency recipes bind categorical columns only | Pass |
| UT-PRODE2E-6078 | a run the identity cannot read (403/404) is UNREADABLE at once — never a wait-out, never a pass from the dedup cache | Pass |
| UT-PRODE2E-6079 | a catalogue DESCRIBE case answered from the dedup cache is not-evaluated — never pass, and its cached chart is never judged | Pass |
| UT-PRODE2E-6080 | a Paul case whose probes came from the dedup cache without re-execution is not-evaluated, never pass; the same probes re-executed fresh pass | Pass |
| UT-PRODE2E-6081 | a render that ends in error fails with its own message (bounded, no body echo); a breaker-tripped fail says so | Pass |

## AXI-2357/token-refresh.spec.ts

AXI-2357 (epic AXI-2358 — restores FR28–FR30, FR32, FR33; SI-042, SI-041). The prod-suite
API client (`tests/AXI-2309/harness/prod-suite/api-client.ts`) keeps the confined
identity's access token valid for the daily suite's 60-min budget although the token
lives 15 min (user-service `jwt.expiresIn` = `JWT_EXPIRES_IN || '15m'`):
`createTokenProvider` renews PROACTIVELY at `receivedAt + (exp − iat) − margin` (default
margin 2 min, capped at half the lifetime), the client retries EXACTLY ONCE after a
`401 {message: 'Invalid token'}` (any other refusal, and a second 401, surface as-is),
renewal is single-flight across parallel requests, and a failed re-login rejects naming
the HTTP status only. `connectApiClient` logs in up front (a bad credential still aborts
the run as LOGIN_FAILED). A fake clock and a fake gateway enforcing `exp` — no network.

| ID | Description | Status |
|----|-------------|--------|
| UT-PRODE2E-6100 | the token lifetime is read as exp − iat; a non-JWT or claim-less token has none | Pass |
| UT-PRODE2E-6101 | the token is renewed proactively at lifetime − margin, never earlier, with one login | Pass |
| UT-PRODE2E-6102 | the margin is capped at half a short lifetime, so a short token never means a login per request | Pass |
| UT-PRODE2E-6103 | a token whose lifetime cannot be read is renewed only reactively | Pass |
| UT-PRODE2E-6104 | a 401 "Invalid token" is retried exactly once with a freshly logged-in token | Pass |
| UT-PRODE2E-6105 | a second 401 after the re-login is returned as-is — one login, two sends, never a loop | Pass |
| UT-PRODE2E-6106 | only the expired-token refusal is retried — another 401, a 403 or a 404 surface untouched | Pass |
| UT-PRODE2E-6107 | parallel requests refused on the same expired token share ONE re-login, each retried once | Pass |
| UT-PRODE2E-6108 | parallel requests past the proactive deadline share ONE re-login | Pass |
| UT-PRODE2E-6109 | a late 401 on a token another request already renewed reuses the new token — no second login | Pass |
| UT-PRODE2E-6110 | a failed re-login rejects naming the status only (no token, no credential) and is not cached | Pass |
| UT-PRODE2E-6111 | connecting with a bad credential fails at once (the suite aborts LOGIN_FAILED), before any request | Pass |
| UT-PRODE2E-6112 | the EC9 tripwire still refuses a forbidden reference before any login or send | Pass |
| UT-PRODE2E-6113 | a 60-min run against a gateway enforcing the 15-min exp never sees a 401 (bug reproduction; the static-token client goes 401 at 15 min) | Pass |

## AXI-2601/handover.spec.ts

AXI-2601 (epic AXI-2598 — SI-042, SI-044). Pure coverage of the investigator handover suite
harness (`tests/AXI-2598/harness/`): the preset check against the data file (FR12, EC6, EC7),
env-only configuration and the evidence verdict (FR2, FR31, EC20), the bounded poll, the
file-type checks (FR5, FR25), the known-defect registry and the secret-refusing report (FR7, NFR4).

| ID | Description | Status |
|----|-------------|--------|
| UT-HANDOVER-2601-1 | the committed preset matches the committed data file with no problem | Pass |
| UT-HANDOVER-2601-2 | a field whose name differs by case is refused, naming the near column (EC2) | Pass |
| UT-HANDOVER-2601-3 | a grouping level not equal to the file values is refused (FR12) | Pass |
| UT-HANDOVER-2601-4 | T5 or T3 pinned at 0.4 is refused whatever the role (EC6) | Pass |
| UT-HANDOVER-2601-5 | a multi-cell correlation at 0.3 that is not exploratory is refused (EC7) | Pass |
| UT-HANDOVER-2601-6 | a binding to an undeclared field, a duplicate key and a wrong sha are all refused at once | Pass |
| UT-HANDOVER-2601-7 | csvFacts reads quoted cells, CRLF and per-column blanks | Pass |
| UT-HANDOVER-2601-8 | the data file blanks are the ones the report states (EC4) | Pass |
| UT-HANDOVER-2601-9 | cellCount multiplies the many-slots; the heatmap question is 7 × 6 | Pass |
| UT-HANDOVER-2601-10 | questionBody binds by server fieldId and refuses an unknown name | Pass |
| UT-HANDOVER-2601-11 | the salted fallback keeps every preset column and value and changes the hash | Pass |
| UT-HANDOVER-2601-12 | every missing variable is named at once, a credential never echoed | Pass |
| UT-HANDOVER-2601-13 | the investigator role defaults its email; the provisioner is null unless both halves are set | Pass |
| UT-HANDOVER-2601-14 | parseCommits needs all three services as short or full shas | Pass |
| UT-HANDOVER-2601-15 | a run counts as evidence only with commits recorded AND stated equal to main (FR31, EC20) | Pass |
| UT-HANDOVER-2601-16 | pollUntil returns the settled value with elapsed time and observation count | Pass |
| UT-HANDOVER-2601-17 | pollUntil stops at the deadline with the last observation | Pass |
| UT-HANDOVER-2601-18 | pollUntil fails fast on a fatal observation | Pass |
| UT-HANDOVER-2601-19 | pngDpi reads pHYs; a PNG is valid only at 300 dpi (FR25) | Pass |
| UT-HANDOVER-2601-20 | checkFile trusts bytes, not the content type: PDF, ZIP, SVG, CSV, MD, empty | Pass |
| UT-HANDOVER-2601-21 | a step is an expected failure only when every defect is registered | Pass |
| UT-HANDOVER-2601-22 | defects get run-local ids and land on their step; a step is reused by id | Pass |
| UT-HANDOVER-2601-23 | the report is written as run-<token>.json + REPORT-<token>.md under the dated slug | Pass |
| UT-HANDOVER-2601-24 | a report carrying a bearer token is refused, nothing written (NFR4, AC20) | Pass |
| UT-HANDOVER-2601-25 | step verdict: every registered defect of the step still observed → expected failure; nothing registered/observed → pass | Pass |
| UT-HANDOVER-2601-26 | step verdict: a registered defect no longer observed is red (fixed — remove the entry), even when another registered one of the step remains | Pass |
| UT-HANDOVER-2601-27 | step verdict: an unregistered code (or one registered for another step) is red; continue mode expects every observed code | Pass |
| UT-HANDOVER-2601-28 | step verdict: a wildcard entry counts as present while any code of its family is observed | Pass |
| UT-HANDOVER-2601-29 | the shipped known-defect registry pins every entry to a step S0..S12 | Pass |
| UT-HANDOVER-2601-30 | FR8 fail closed: `isLocalTarget`; a non-local target with no forbidden-org list is refused before any request | Pass |

## AXI-2648/new-model-preset.spec.ts, section-20.spec.ts

AXI-2648 (epic AXI-2630 — feature BACKLOG-Investigator-On-Shared-Principles §8.14/§20, FR58,
FR59, FR60, AC37, AC38; SI-042). Pure coverage of the handover preset re-expressed on the new
model (`tests/AXI-2630/harness/new-model-preset.ts`, `section-20.ts`): the plan shape (one
study, two files T1_LONG/T2, four questions — FR58), the image-1 single stratified Dunn run
over exactly 3 §20 strata (FR59, L11, AC37), the CC18/CC19 canonicalField obligation on every
declared field, the per-file canonical-field duplicate gate and the required-field cross-file
cohesion gate (review round 2 — mirrors `question-data.resolver.ts#outcomeOf`/`neededFieldsOf`),
the preset-to-both-data-files match, the v2 provisioning bodies gated on a live `configVersion`
(FR5), and the §20 value/element assertion AXI-2647 calls against each launched question's
result (FR60, AC38). No network; preset data is never run against the live stack (this story's
constraint — AXI-2647 runs it).

**Review round 1 bounce fix (2026-11-18):** IDs 016-025 are owned by `section-20.spec.ts`;
the new canonicalField/profilePin tests added to `new-model-preset.spec.ts` continue at 026
rather than colliding with them.

**Review round 2 bounce fix (2026-11-18):** the round-1 fix was internally consistent but not
launchable on the real `question-data.resolver.ts`/CC18 path. `PresetField` no longer carries a
static `profilePin` (it is a live fact, gated by `specificationBody`'s `assertLiveConfigVersion`);
9 of T2's columns moved to `canonicalFieldSource: 'extension'` with distinct local keys (they
shared a platform canonical field with a sibling, which `outcomeOf` would see as `matched_twice`);
and every field is now `required: false` (a cross-file `required` field broke `neededFieldsOf`
for every question). Tests 026-037 replace the old profilePin-era 026-030.

| ID | Description | Status |
|----|-------------|--------|
| UT-PRESET-2648-001 | the committed preset is one study, two files and four questions | Pass |
| UT-PRESET-2648-002 | a third file is refused as not matching FR58 (exactly two) | Pass |
| UT-PRESET-2648-003 | a missing T1_LONG file is named explicitly | Pass |
| UT-PRESET-2648-004 | a fifth question is refused as not matching FR58 (exactly four) | Pass |
| UT-PRESET-2648-005 | the four questions cover images 1 to 4 exactly once | Pass |
| UT-PRESET-2648-006 | the image-1 question is a single stratified Dunn run over exactly 3 strata on T1_LONG | Pass |
| UT-PRESET-2648-007 | the image-1 strata spell the §20 reference names byte for byte against the T1_LONG CSV | Pass |
| UT-PRESET-2648-008 | a stratifyBy with no explicit strata subset fails the gate (would draw 7 panels, §20 wants 3) | Pass |
| UT-PRESET-2648-009 | dropping stratifyBy entirely turns image 1 into a plain (non-stratified) run | Pass |
| UT-PRESET-2648-010 | image 1 restricts the comparison to exactly HD, IgG4-RD, SD | Pass |
| UT-PRESET-2648-011 | narrowing image-1 groups to two levels is no longer the HD/IgG4-RD/SD restriction | Pass |
| UT-PRESET-2648-012 | the committed preset matches both committed data files with no problem | Pass |
| UT-PRESET-2648-013 | a field whose levels differ from the file values is refused | Pass |
| UT-PRESET-2648-014 | a field declared against the wrong file is refused as not a column of it | Pass |
| UT-PRESET-2648-015 | a question binding an undeclared field is refused | Pass |
| UT-PRESET-2648-016 | image 1 reproducing every §20 reference value and element passes with no problem | Pass |
| UT-PRESET-2648-017 | image 1 with a wrong ENT-059 adjusted p is refused by name | Pass |
| UT-PRESET-2648-018 | image 1 missing a reference entirely is refused by name | Pass |
| UT-PRESET-2648-019 | image 1 with the wrong panel count is refused on the element | Pass |
| UT-PRESET-2648-020 | image 2 reproducing H, p and every element passes with no problem | Pass |
| UT-PRESET-2648-021 | image 2 with a wrong H statistic is refused | Pass |
| UT-PRESET-2648-022 | image 3 reproducing U, p, n and every element passes with no problem | Pass |
| UT-PRESET-2648-023 | image 3 with a mismatched group order is refused on the element | Pass |
| UT-PRESET-2648-024 | image 4 reproducing the cell counts and elements passes with no problem | Pass |
| UT-PRESET-2648-025 | image 4 with the wrong significant-cell count is refused | Pass |
| UT-PRESET-2648-026 | a field with no canonicalField is refused, mirroring CC19 | Pass |
| UT-PRESET-2648-027 | a platform field naming an unknown canonical field is refused, mirroring CC18 | Pass |
| UT-PRESET-2648-028 | two fields in the SAME file sharing one canonical field are refused, mirroring outcomeOf matched_twice | Pass |
| UT-PRESET-2648-029 | the SAME platform canonical field repeated across DIFFERENT files is not a duplicate | Pass |
| UT-PRESET-2648-030 | the committed preset declares a distinct canonical field per field within each file | Pass |
| UT-PRESET-2648-031 | marking a field required across two files is refused, mirroring neededFieldsOf | Pass |
| UT-PRESET-2648-032 | no field in the committed preset is required (every question would otherwise span two files) | Pass |
| UT-PRESET-2648-033 | extensionFieldsOf lists exactly the 9 T2 columns that share a platform canonical field with a sibling | Pass |
| UT-PRESET-2648-034 | provisioningPlan reads the live configVersion AFTER adding the extension (L3) | Pass |
| UT-PRESET-2648-035 | specificationBody refuses a configVersion with no +sha256 suffix, and namespaces extension fields when it is well-formed | Pass |
| UT-PRESET-2648-036 | questionBody resolves field names to server ids and throws on an unknown one | Pass |
| UT-PRESET-2648-037 | csvFacts/sha256Hex are reused, not re-implemented, from the AXI-2598 harness | Pass |

## AXI-2665/declared-field-aliases.spec.ts

AXI-2665 (epic AXI-2630, FR76, AC57). Covers `tests/AXI-2630/harness/declared-field-aliases.ts`,
the semantic declaration body that states which file column carries each extension field.

| ID | Description | Status |
|----|-------------|--------|
| UT-PRESET-2665-001 | the wide file declares one alias for each of the nine extension fields | Pass |
| UT-PRESET-2665-002 | every declared column is a column of the reference file, spelled exactly | Pass |
| UT-PRESET-2665-003 | every term is the namespaced field the plan binds | Pass |
| UT-PRESET-2665-004 | the long file carries no extension field, so it declares nothing | Pass |
| UT-PRESET-2665-005 | a dataset with no declaration gets a minimal admissible body | Pass |
| UT-PRESET-2665-006 | an existing declaration keeps its members and another project's aliases | Pass |

## AXI-2663/reproduction.spec.ts

AXI-2663 (epic AXI-2630, FR73, FR74, AC54, AC55). Stack-free proof of the MAG4 API reproduction
script (`tests/AXI-2630/reproduction/`). `recomputed-heatmap.json` is an independent scipy
recomputation of the 42 cells from the two reference files, used by these tests only.

| ID | Description | Status |
|----|-------------|--------|
| UT-REPRO-2663-001 | Matching values pass and the run ends with exit 0 | Pass |
| UT-REPRO-2663-002 | One altered value stops the run and names the value, expected and actual | Pass |
| UT-REPRO-2663-003 | Nothing after the first mismatch is reported as compared | Pass |
| UT-REPRO-2663-004 | Mann-Whitney p 0.37051 passes: the Reference check reads the unrounded result | Pass |
| UT-REPRO-2663-005 | p 0.37049 equals 0.3705 at 4 decimals but rounds to 0.370, so it stops | Pass |
| UT-REPRO-2663-006 | H is compared at the 3 decimals section 20 gives, with no Reference check | Pass |
| UT-REPRO-2663-007 | The known residual is reported as such, not as a match | Pass |
| UT-REPRO-2663-008 | The residual cell at any other value stops the run | Pass |
| UT-REPRO-2663-009 | The residual allowance is not granted to any other cell | Pass |
| UT-REPRO-2663-010 | A run adjusted across all 42 cells stops at the family scope it recorded | Pass |
| UT-REPRO-2663-011 | With no recorded scope, q-values adjusted across all cells stop at the lost star | Pass |
| UT-REPRO-2663-012 | A value the result does not carry stops the run as absent | Pass |
| UT-REPRO-2663-013 | Result pages are read into the compared values, numeric strings included | Pass |
| UT-REPRO-2663-014 | A test result with several rows is not read as a single value | Pass |
| UT-REPRO-2663-015 | A complete environment starts, with reports under reports/AXI-2630 | Pass |
| UT-REPRO-2663-016 | Each credential has no default: without it the run does not start (3 cases) | Pass |
| UT-REPRO-2663-017 | A target on the shared demo ports :3000 or :5173 is refused (2 cases) | Pass |
| UT-REPRO-2663-018 | A transport other than recorded is refused | Pass |
| UT-REPRO-2663-019 | An empty environment exits 2 with a clear message and writes no report | Pass |
| UT-REPRO-2663-020 | The script calls no approval, sign-off, signing or publication route | Pass |
| UT-REPRO-2663-021 | The script loads no env file, salts no upload and writes no database | Pass |
| UT-REPRO-2663-022 | The trace is written under its slug, as text, and never as trace.zip | Pass |
| UT-REPRO-2663-023 | A trace holding a bearer token is refused before anything is written | Pass |
| UT-REPRO-2663-024 | The variables step stops as blocked by AXI-2587 when its route is not served | Pass |
| UT-REPRO-2663-025 | Question planning stops as blocked by AXI-2590 when no workflow is served | Pass |
| UT-REPRO-2663-026 | The golden table holds 42 cells, 15 stars and one residual | Pass |

### AXI-2664 — image-4 declared correction family (`harness-unit/AXI-2664/image-4-correction-scope.spec.ts`, FR75, AC56)

| ID | Behaviour | Status |
|----|-----------|--------|
| UT-PRESET-2664-001 | the image-4 question declares `familyScope: per_reference` | Pass |
| UT-PRESET-2664-002 | the image-4 estimand states the within-reference family, never "across all cells" | Pass |
| UT-PRESET-2664-003 | no other preset question declares a correction family | Pass |

## AXI-2665/reproduction-declaration.spec.ts

AXI-2665 (epic AXI-2630, FR76, AC57). The step of the MAG4 API reproduction that declares which file
column carries each extension field (`tests/AXI-2630/reproduction/procedure.ts`). No network.

| ID | Description | Status |
|----|-------------|--------|
| UT-REPRO-2665-001 | The provisioning identity reads the declaration, then sends the nine aliases | Pass |
| UT-REPRO-2665-002 | An existing declaration keeps its other members and other terms | Pass |
| UT-REPRO-2665-003 | A term already declared is replaced, never duplicated | Pass |
| UT-REPRO-2665-004 | A file with no extension field sends nothing | Pass |
| UT-REPRO-2665-005 | A 403 on the PUT stops the run as blocked and names the permission | Pass |
| UT-REPRO-2665-006 | A 403 on the read stops the run before anything is sent | Pass |
| UT-REPRO-2665-007 | A 400 on the PUT stops the run and carries the server's refusal | Pass |
| UT-REPRO-2665-008 | A response that does not hold the aliases stops the run | Pass |
| UT-REPRO-2665-009 | Step 7 declares after the wide file is ready and before reading question data | Pass |
| UT-REPRO-2665-010 | A question still without data after the declaration is a mismatch, not a blocked step | Pass |

## AXI-2667/preset-chart-display.spec.ts

AXI-2667 (epic AXI-2630, FR77, AC58): the preset's chart declarations name levels the data files hold.

| ID | Description | Status |
|---|---|---|
| UT-PRESET-2667-001 | Image 1 declares median bars, no box and brackets against IgG4-RD only | Pass |
| UT-PRESET-2667-002 | Image 1 orders exactly the groups and the panels the question compares | Pass |
| UT-PRESET-2667-003 | Image 1 axis limits contain every drawn value | Pass |
| UT-PRESET-2667-004 | Image 2 declares a log axis and labels every cluster of the file, in order | Pass |
| UT-PRESET-2667-005 | Image 3 declares a log axis and labels the raw levels 0 and 1 | Pass |
| UT-PRESET-2667-006 | Image 4 declares no chart display | Pass |

## AXI-1305/count-parity-gate.spec.ts

AXI-1305 (epic AXI-1292 Wave 2 — FR22, NFR3, AC10; SI-042). Pure coverage of
`evaluateCountParityGate`/`canActivateTenant`
(`tests/AXI-1292/harness/count-parity-gate.ts`) — the count-parity gate the
feature doc's FR20 live-DB harness judges a migration report against. No
database, no fixture: the shape (`ParityReport`) is defined here so the real
migration engine's report (AXI-1303, not merged yet) can be handed to this
same function unchanged once it lands (Part B). The live, Postgres-backed
half of this story's harness is
`tests/AXI-1292/AXI-1305-tenant-isolation.spec.ts` (Playwright project
`axi-1305-tenant-harness`, opt-in via `RUN_TENANT_HARNESS=1`).

| ID | Description | Status |
|----|-------------|--------|
| UT-TENANT-130500 | `evaluateCountParityGate` passes when Σ tenant copies + quarantine + platform equals the source total and there are no orphans | Pass |
| UT-TENANT-130501 | `evaluateCountParityGate` fails when the accounted total is short of the source total | Pass |
| UT-TENANT-130502 | `evaluateCountParityGate` fails when the accounted total exceeds the source total | Pass |
| UT-TENANT-130503 | `evaluateCountParityGate` fails on any silently-migrated orphan, even when the arithmetic identity balances | Pass |
| UT-TENANT-130504 | `evaluateCountParityGate` rejects a negative `tenantCopies.copiedCount` rather than letting it offset the sum | Pass |
| UT-TENANT-130505 | `evaluateCountParityGate` rejects a negative `quarantineCount` | Pass |
| UT-TENANT-130506 | `evaluateCountParityGate` rejects a negative `platformCount` | Pass |
| UT-TENANT-130507 | `evaluateCountParityGate` rejects a negative `sourceTotal` | Pass |
| UT-TENANT-130508 | `evaluateCountParityGate` handles zero tenants (platform/quarantine-only migration) without dividing by anything | Pass |
| UT-TENANT-130509 | `canActivateTenant` mirrors the gate result (FR22 — a tenant activates only when the gate passed) | Pass |

## AXI-1305/tenant-migration-parity-adapter.spec.ts

AXI-1305 Part B (epic AXI-1292 — FR22, NFR3, AC10; SI-042). Wires the gate to
the REAL migration engine's report shape: `evaluateMigrationParityGate`
(`tests/AXI-1292/harness/tenant-migration-parity-adapter.ts`), a structural
mirror of `axiome-back`'s `scripts/tenant-migration/parity.ts` `ParityReport`
(AXI-1303, merged `cb115c0c`), landed once the lead reported the merge —
superseding this story's earlier invented interface wherever they differ.
Independently recomputes the FR22 identity from the report's own totals,
checks every table the engine itself flagged unbalanced, and cross-checks
the engine's own `balanced` flag as a third signal — never trusting one
field alone. `dangling_reference`-quarantined rows (FR16's orphan case) are
reported via `orphanReasonCounts` for visibility; they are not themselves a
failure, because quarantining an orphan IS it being caught, not migrated.

| ID | Description | Status |
|----|-------------|--------|
| UT-TENANT-130510 | `evaluateMigrationParityGate` passes a balanced real-shape report with no unbalanced tables | Pass |
| UT-TENANT-130511 | `evaluateMigrationParityGate` fails when the engine itself reports `balanced=false`, even if the totals happen to sum | Pass |
| UT-TENANT-130512 | `evaluateMigrationParityGate` fails when a table is in `unbalancedTables`, naming it | Pass |
| UT-TENANT-130513 | `evaluateMigrationParityGate` fails when the independently recomputed total disagrees with `totals.sourceCount` | Pass |
| UT-TENANT-130514 | `evaluateMigrationParityGate` reports `dangling_reference`-quarantined rows as `orphanReasonCounts`, never as a failure on its own | Pass |
| UT-TENANT-130515 | `evaluateMigrationParityGate` reports zero for `dangling_reference` when the run quarantined none for that reason | Pass |
| UT-TENANT-130516 | `evaluateMigrationParityGate` folds `copiedByTenant` per tenant into the generic `accountedTotal` (matches the `computeParity` fixture totals) | Pass |
| UT-TENANT-130517 | `evaluateMigrationParityGate` collects every reason at once (unbalanced table AND engine-reported false), never short-circuiting on the first | Pass |

## AXI-2605/target-config.spec.ts, write-guard.spec.ts, target-world.spec.ts, platform-version.spec.ts

AXI-2605/AXI-2606 (epic AXI-2598 — "make the headless handover suite runnable on production").
Pure coverage of the `provision`/`verify` config reader (`tests/AXI-2598/harness/target-config.ts`,
env-only, no client identifier default — EC14), the structural "never bind or run" write guard
(`write-guard.ts`), the named-target request tripwire's forbid-list computation
(`target-world.ts`'s `armTargetTripwire`), and the live `GET /api/v1/version` reader used to
satisfy FR33/AC16 (`platform-version.ts`). No network, no live endpoint call.

| ID | Description | Status |
|----|-------------|--------|
| UT-TARGET-2605-001 | `readTargetConfig` resolves with every required var set | Pass |
| UT-TARGET-2605-002 | `readTargetConfig` reports every missing var at once (preflight doctrine) | Pass |
| UT-TARGET-2605-003 | a non-uuid `HANDOVER_TARGET_ORG_ID` is refused, never coerced | Pass |
| UT-TARGET-2605-004 | an empty `HANDOVER_TARGET_STUDY_NAME` is refused (EC14: no client identifier default) | Pass |
| UT-TARGET-2605-005 | FR8 symmetry: a non-local API target with no org/workspace pin fails closed | Pass |
| UT-TARGET-2605-006 | the provisioner identity is optional (null when unset, verify-only runs still configure) | Pass |
| UT-TARGET-2605-007 | the provisioner identity resolves when both env vars are set | Pass |
| UT-TARGET-2605-008 | no client identifier is ever a literal default: targetStudyName/org/workspace come only from env | Pass |
| UT-TARGETWORLD-2605-001 | `armTargetTripwire` forbids every OTHER project when the target already exists | Pass |
| UT-TARGETWORLD-2605-002 | `armTargetTripwire` forbids EVERY existing project when the target does not exist yet | Pass |
| UT-TARGETWORLD-2605-003 | `armTargetTripwire` arms the provisioner identity too, when configured | Pass |
| UT-WRITEGUARD-2605-001 | `isForbiddenWrite` blocks a dataset upload init path | Pass |
| UT-WRITEGUARD-2605-002 | `isForbiddenWrite` blocks a dataset finalize path | Pass |
| UT-WRITEGUARD-2605-003 | `isForbiddenWrite` blocks the mapping/normalisation recompute trigger (`/normalize`, ADR-002) | Pass |
| UT-WRITEGUARD-2605-004 | `isForbiddenWrite` blocks "Start run" — the real per-version question `/launch` (ADR-002 has no `/saps/:id/runs`) | Pass |
| UT-WRITEGUARD-2605-005 | `isForbiddenWrite` blocks a project-level run sub-resource (e.g. sign-off) | Pass |
| UT-WRITEGUARD-2605-006 | `isForbiddenWrite` does NOT block the plan/protocol/draft/question-stubs/finalise/additions-profile paths provisioning needs | Pass |
| UT-WRITEGUARD-2605-007 | `noBindNoRun` lets a GET to a forbidden-looking path (`/launch`) through (read-only is never blocked) | Pass |
| UT-WRITEGUARD-2605-008 | `noBindNoRun` throws on POST to a run-launch path, never reaching the wrapped client | Pass |
| UT-WRITEGUARD-2605-009 | `noBindNoRun` throws on DELETE to a forbidden path | Pass |
| UT-WRITEGUARD-2605-010 | `noBindNoRun` lets a POST to an allowed provisioning path through | Pass |
| UT-WRITEGUARD-2605-011 | `isForbiddenWrite` blocks ADR-002's real "bind": `POST /projects/:id/datasets` (link) | Pass |
| UT-WRITEGUARD-2605-012 | `isForbiddenWrite` does NOT block a plan question edit (`PUT …/draft/questions/:id`) — no false positive against `/launch` | Pass |
| UT-PLATVER-2605-001 | `fetchPlatformVersion` reports the composed version and hash on 200 | Pass |
| UT-PLATVER-2605-002 | `fetchPlatformVersion` names the HTTP status when the endpoint answers non-200 | Pass |
| UT-PLATVER-2605-003 | `fetchPlatformVersion` names the cause when the target is unreachable, never throws | Pass |
| UT-PLATVER-2605-004 | `fetchPlatformVersion` always names the frontend-build gap (FR33 scope) | Pass |
| UT-EVENTS-3018-001 | `saidIn` leaves out random ids, the moment of sending and the hash of the build, and keeps the rest | Pass |
| UT-EVENTS-3018-002 | `saidIn` still shows a number in every other field, and in an id field that holds no id | Pass |

## AXI-3105/agents-coverage-check.spec.ts

AXI-3105 (epic AXI-3006). Covers `scripts/agents-coverage-check.ts`, the offline check of
`tests/AGENTS-COVERAGE.md` against the epic docs of axiome-docs and the titles of the specs. One small
epic doc and one small spec in the test file; the last test runs the command in a temporary folder.

| ID | Description | Status |
|----|-------------|--------|
| UT-AGCOV-3105-001 | the criteria of a story are the union of its row, its text and the traceability table | Pass |
| UT-AGCOV-3105-002 | a range of IDs is written out, and a story text in a file of its own is read | Pass |
| UT-AGCOV-3105-003 | a whole and true table passes, with its counts | Pass |
| UT-AGCOV-3105-004 | a criterion without a row fails | Pass |
| UT-AGCOV-3105-005 | a row that names an unknown epic, story or criterion fails | Pass |
| UT-AGCOV-3105-006 | a row of an epic or story kept elsewhere fails | Pass |
| UT-AGCOV-3105-007 | a criterion with two rows fails | Pass |
| UT-AGCOV-3105-008 | a spec that does not exist fails | Pass |
| UT-AGCOV-3105-009 | a title that does not exist fails, also beside one that does | Pass |
| UT-AGCOV-3105-010 | a test that is switched off proves nothing | Pass |
| UT-AGCOV-3105-011 | a row with neither a test nor a reason fails, and so does a reason left empty | Pass |
| UT-AGCOV-3105-012 | a last result that is no result fails | Pass |
| UT-AGCOV-3105-013 | a row with tests and a missing part counts as what is missing | Pass |
| UT-AGCOV-3105-014 | a row that rests on the others is what the worst of them is | Pass |
| UT-AGCOV-3105-015 | the titles of a loop are those of each pass | Pass |
| UT-AGCOV-3105-016 | a row may name one pass or the title as it is written, and not a pass there is not | Pass |
| UT-AGCOV-3105-017 | a value the file does not hold matches any text, a title of nothing else matches none | Pass |
| UT-AGCOV-3105-018 | the command fails on an error, and on a GAP only when strict | Pass |
