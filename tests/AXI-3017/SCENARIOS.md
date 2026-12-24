# AXI-3017 — Number Passport

Requirements: the feature doc of epic AXI-3017 in `axiome-docs`. All data is invented. Passed on the local agents stack on 2026-12-24.

## Run

`npx playwright test --project=reports-agents-local --workers=1 --trace off tests/AXI-3017`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the stack. A reviewer approves the rule STAT-MANN-WHITNEY-U once on a new stack (Rules page); the tests launch the plan of the study themselves.
bio-compute needs `BUILD_SHA`, or no run can name the version that made it.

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
