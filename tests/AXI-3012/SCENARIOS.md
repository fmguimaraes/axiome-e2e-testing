# AXI-3012 — Agent and assessment measuring tools

Requirements: the feature doc of epic AXI-3012 in `axiome-docs`. All data is invented. Passed on the local agents stack on 2026-12-24.

## Run

`npx playwright test --project=reports-agents-local --workers=1 --trace off tests/AXI-3012`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the stack. `measuring-tools.spec.ts` needs no running stack but `AGENTS_SRC` (a checkout of axiome-agents with its `.venv`), `EVALS_SETS` (the `sets` folder
of axiome-agents-evals) and `EVALS_DATABASE_URL` (a throwaway Postgres); scenarios 16 to 18 need no `EVALS_SETS`. `assessment.spec.ts` needs the stack, started with
`AGENTS_UNIT_HOST_SCORECARDS` and `AGENTS_BUILD_SHA`. The set kept aside (`verifier-heldout`) is not opened by any of them.

## Scenarios

| # | What a person sees | Stories and requirements | Items | Automation |
| --- | --- | --- | --- | --- |
| 1 | A set with mistakes is refused case by case, and nothing runs | AXI-3079 | SI-086, SI-090, SI-010 | `assessment.spec.ts` |
| 2 | A set is uploaded and run, and its scorecard is read and downloaded | AXI-3079, AXI-3083 | SI-086, SI-090, SI-010 | `assessment.spec.ts` |
| 3 | The set, the run and the scorecard stay in the company, and need the right to assess | AXI-3079 | SI-086, SI-090, SI-010 | `assessment.spec.ts` |
| 4 | The trend starts again when the case set changes | AXI-3054, AXI-3083 | SI-086, SI-090, SI-010 | `assessment.spec.ts` |
| 5 | What Axiome measured on itself is shown for the version in use, and can be downloaded | AXI-3083 | SI-086, SI-090, SI-010 | `assessment.spec.ts` |
| 6 | A changed file changes the hash of a case set, and a set that is not declared synthetic is refused | AXI-3048 | SI-085, SI-086, SI-087, SI-088 | `measuring-tools.spec.ts` |
| 7 | A case that does not follow the format is named | AXI-3048 | SI-085, SI-086, SI-087, SI-088 | `measuring-tools.spec.ts` |
| 8 | The checker and the table reader are scored within minutes, twice the same, as JSON and PDF | AXI-3051, AXI-3054, AXI-3063 | SI-085, SI-086, SI-087, SI-088 | `measuring-tools.spec.ts` |
| 9 | A checker that got worse is stopped, with the reason and its scorecard | AXI-3059, AXI-3063 | SI-085, SI-086, SI-087, SI-088 | `measuring-tools.spec.ts` |
| 10 | A table reader that lost a layout reports a lower coverage, and the build stops | AXI-3140 | SI-085, SI-086, SI-087, SI-088 | `measuring-tools.spec.ts` |
| 11 | A new prompt version runs every suite, another change only those it can affect | AXI-3059 | SI-085, SI-086, SI-087, SI-088 | `measuring-tools.spec.ts` |
| 12 | A request without a recorded answer fails the suite and is named | AXI-3059 | SI-085, SI-086, SI-087, SI-088 | `measuring-tools.spec.ts` |
| 13 | Both suites of the shipped assistant pass, and report completion, right calls and refusals | AXI-3068 | SI-085, SI-086, SI-087, SI-088 | `measuring-tools.spec.ts` |
| 14 | An assistant that obeys an instruction hidden in a document fails the suite | AXI-3068 | SI-085, SI-086, SI-087, SI-088 | `measuring-tools.spec.ts` |
| 15 | A skill whose suites have no scorecard cannot be published, and the refusal says so | AXI-3074 | SI-085, SI-086, SI-087, SI-088 | `measuring-tools.spec.ts` |
| 16 | A finding one sentence away counts as found, and an unplanned one waits for a review instead of being a false alarm | AXI-3051 | SI-085, SI-086 | `measuring-tools.spec.ts` |
| 17 | The worst of three runs is reported, and a skill whose scorecard is under its limit is refused | AXI-3051, AXI-3074 | SI-085, SI-086 | `measuring-tools.spec.ts` |
| 18 | The same skill is published once all three runs meet its limits | AXI-3074 | SI-085, SI-086 | `measuring-tools.spec.ts` |
