# AXI-3014 — Number verifier and Proof Map

Requirements: the feature doc of epic AXI-3014 in `axiome-docs`. All data is invented. Passed on the local agents stack on 2026-12-24.
Scenarios 17 to 29 are written and not run yet.

## Run

`npx playwright test --project=reports-agents-local --workers=1 --trace off tests/AXI-3014`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the stack. `pdftotext` must be installed. FR22 needs a web app built with `VITE_ANALYTICS_ENABLED=true`. For NFR1 and NFR4, serve a
production build: the development server is slower than what a customer gets.

## Scenarios

| # | What a person sees | Stories and requirements | Items | Automation |
| --- | --- | --- | --- | --- |
| 1 | A synopsis and a report that disagree are reported together, with both places | AXI-3072 | SI-088 | `across-documents.spec.ts` |
| 2 | Every number of the report is a claim with its place, or is left out for a stated reason | AXI-3056 | SI-087, SI-091, SI-093 | `number-verifier.spec.ts` |
| 3 | Each planted error is found with its type and the value of the tables, and nothing else is called wrong | AXI-3062 | SI-087, SI-091, SI-093 | `number-verifier.spec.ts` |
| 4 | The same report and tables give the same result file, with the rule of each number | AXI-3077 | SI-087, SI-091, SI-093 | `number-verifier.spec.ts` |
| 5 | Verify pins its inputs, Prove it answers for any sentence, and a stranger is refused | AXI-3081 | SI-087, SI-091, SI-093 | `number-verifier.spec.ts` |
| 6 | A convention declared once is applied by the next run, which records it | AXI-3067 | SI-087, SI-091, SI-093 | `number-verifier.spec.ts` |
| 7 | A result quoted with two values is listed with every place | AXI-3072 | SI-087, SI-091, SI-093 | `number-verifier.spec.ts` |
| 8 | The Proof Map shows each number by its status, the coverage, and filters | AXI-3090 | SI-087, SI-091, SI-093 | `number-verifier.spec.ts` |
| 9 | A number is shown beside its cell in the table, and Prove it answers for the whole sentence | AXI-3095 | SI-087, SI-091, SI-093 | `number-verifier.spec.ts` |
| 10 | A finding is accepted with a reason only, a match can be corrected, and a new draft keeps what still holds | AXI-3086 | SI-087, SI-091, SI-093 | `number-verifier.spec.ts` |
| 11 | The QC report lists every finding, as PDF and as a spreadsheet | AXI-3099 | SI-087, SI-091, SI-093 | `number-verifier.spec.ts` |
| 12 | A number that two tables give differently is flagged as ambiguous, and no table is picked | FR8 | SI-088, SI-090, SI-093 | `requirements.spec.ts` |
| 13 | A number whose only cell could not be read is not called wrong, and says why | FR19 | SI-088, SI-090, SI-093 | `requirements.spec.ts` |
| 14 | A computed difference, a coarser synopsis and a threshold p-value are read as the study means them | EC3, EC4, EC5 | SI-088, SI-090, SI-093 | `requirements.spec.ts` |
| 15 | The steps of a verification are counted, with ids and counts only | FR22 | SI-088, SI-090, SI-093 | `requirements.spec.ts` |
| 16 | A 300-page report is checked in under five minutes, and its Proof Map answers at once | NFR1, NFR4 | SI-088, SI-090, SI-093 | `requirements.spec.ts` |
| 17 | A number in words is one number, and a report written with another tool is checked just the same | AXI-3056 (AC8) | SI-088, SI-090, SI-093 | `requirements.spec.ts` |
| 18 | Right numbers that cite the wrong table are wrong, and the page says where they stand | AXI-3062 (EC6) | SI-088, SI-090, SI-093 | `requirements.spec.ts` |
| 19 | Accepting, moving and exporting are counted, and the QC report names who decided | AXI-3086, AXI-3099 | SI-088, SI-090, SI-093 | `requirements.spec.ts` |
| 20 | A 300-page report is checked against 300 tables in under five minutes | NFR1, AXI-3077 | SI-088, SI-090, SI-093 | `requirements.spec.ts` |
| 21 | A synopsis is compared with the report on the pages; the report, its sign-off and its certificate stay as they were | AXI-3072 (Report Document Ingestion FR20, EC8, AC10) | SI-088, SI-090, SI-093 | `across-documents.spec.ts` |
| 22 | A second synopsis is a version of the first, and leaves the numbering of the report alone | AXI-3072 (Report Document Ingestion FR20, EC8) | SI-088, SI-090, SI-093 | `across-documents.spec.ts` |
| 23 | A study document that could not be read is named with the reason, alone and beside one that was compared | AXI-3072 (FR9) | SI-088, SI-090, SI-093 | `across-documents.spec.ts` |
| 24 | A sentence that is asked for its proof and a finding that is marked as fixed are counted, with ids only | FR22 | SI-088, SI-090, SI-093 | `requirements.spec.ts` |
| 25 | Both bounds of an interval belong to its result: exchanged or wrong ones are reported, the right one beside them is found | EC2 | SI-088, SI-090, SI-093 | `requirements.spec.ts` |
| 26 | An open number asks about its likely cell, the differing one first; it still counts as open until a person answers | AXI-3308 (FR28, AC14) | SI-088, SI-010, SI-090, SI-093 | `requirements.spec.ts` |
| 27 | A checked report without a click shows no number as verified; confirming one sentence verifies exactly its numbers, by keyboard, with name and date, and can be taken back | AXI-3323 (FR31, FR32, FR33, AC17) | SI-088, SI-010, SI-090, SI-093 | `requirements.spec.ts` |
| 28 | A sentence that turns the direction of a result round shows its cell and what speaks against it, before the button | AXI-3323 (FR31, AC18) | SI-088, SI-010, SI-090, SI-093 | `requirements.spec.ts` |
| 29 | The second of two people is told who decided first and nothing of theirs is stored; the page speaks French | AXI-3323 (EC10) | SI-088, SI-010, SI-090, SI-093 | `requirements.spec.ts` |
