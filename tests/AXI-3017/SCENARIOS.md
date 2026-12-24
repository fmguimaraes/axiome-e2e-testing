# AXI-3017 — Number Passport

Requirements: the feature doc of epic AXI-3017 in `axiome-docs`. All data is invented.
Scenarios 11 to 15 are written and not run yet.

## Results

Local agents stack, 2026-12-24, axiome-back d06e0548, axiome-front d1cf9d78. The preparation step (the signer's own password) passed in both runs and is not counted.

| bio-compute | Validation record | Run | Passed | Failed | Skipped |
| --- | --- | --- | --- | --- | --- |
| c60725fd | the published record of that version | scenarios 1 to 10 | 9 (1 to 9) | 1 (10) | 0 |
| b40148e, without `BUILD_SHA` | none for that version | scenario 10 only | 1 | 0 | 0 |

**No single version of bio-compute passes the whole file with a really published record.** c60725fd has one, but sends no hash of a run's output (that came with
AXI-2961), and without it an identical result cannot be told from a new one: scenario 10 fails. The other version with a
published record, d202fe85, is older and sends no hash either (read in the code, not run). The later code sends the hash, but has no published record, which scenarios 1, 4, 5, 6, 7 and 14 need.

## Run

`npx playwright test --project=reports-agents-local --workers=1 --trace off tests/AXI-3017`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the stack. A reviewer approves the rule STAT-MANN-WHITNEY-U once on a new stack (Rules page); the tests launch the plan of the study themselves.
bio-compute needs `BUILD_SHA`, or no run can name the version that made it. c60725fd takes the key of the job tokens as `BIO_COMPUTE_JWT_SECRET`.
Scenario 14 changes the published records that the web server gives: `WEB_CONTAINER` is the name of its container.

## Scenarios

| # | What a person sees | Stories and requirements | Items | Automation |
| --- | --- | --- | --- | --- |
| 1 | A number of an Axiome table leads to its cell, run, data and validation record | AXI-3118, AXI-3119, AXI-3122 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 2 | A wrong number shows its cell and nothing beyond it, and the figures are the same twice | AXI-3118 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 3 | A table changed after its export loses its run and its data | AXI-3119 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 4 | The plan of the study is used, an item is mapped with its departure, and the number is proven end to end | AXI-3120 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 5 | The card shows five verified steps within a second, and the header the three figures | AXI-3126, AXI-3124 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 6 | The passports of chosen numbers become a PDF, and a certificate carries the three figures | AXI-3130 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 7 | A frozen version keeps its chain when the plan changes afterwards | AXI-3118 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 8 | A run outside Axiome is declared, and is never shown as verified | AXI-3121 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 9 | A reader who may not open the study of a run sees that the step is verified and nothing of the run | AXI-3124 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 10 | A newer result of the same analysis puts a banner on the draft, an identical one does not | AXI-3128 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 11 | A table that rests on an Axiome run and on a declared one lists both, and the step reads “Declared”. **Passes only with axiome-back branch `claude/project-thread-4j5wnr` (e374a2ec, 04c5964f) or the joined branch; it fails on `claude/project-thread-skw5t6`. Not counted as passed** | AXI-3118 (EC1) | SI-088, SI-091, SI-093 | `requirements.spec.ts` |
| 12 | The chain of a frozen version is refused a change, and the next version takes it | AXI-3118 | SI-088, SI-091, SI-093 | `requirements.spec.ts` |
| 13 | A person splits a plan document into items, and an item answered by two analyses lists both with the departure | AXI-3120 | SI-088, SI-091, SI-093 | `requirements.spec.ts` |
| 14 | A method without a published record and records that cannot be read are two different gaps, and neither counts | AXI-3122 | SI-088, SI-091, SI-093 | `requirements.spec.ts` |
| 15 | The PDF gives each step its status and its hash, and a declared run reads as declared | AXI-3130, AXI-3121 | SI-088, SI-091, SI-093 | `requirements.spec.ts` |
