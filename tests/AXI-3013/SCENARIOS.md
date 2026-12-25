# AXI-3013 — Report spaces, documents and table deliveries

Requirements: the feature doc of epic AXI-3013 in `axiome-docs`. All data is invented. Passed on the local agents stack on 2026-12-24.
Scenarios 13 and 18 have not passed yet: their first run stopped on two mistakes of the test helpers, now corrected.

## Run

`npx playwright test --project=reports-agents-local --workers=1 --trace off tests/AXI-3013`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the stack. `pdftotext` must be installed. `units-alone.spec.ts` needs no
stack: `AGENTS_SRC` is a checkout of axiome-agents, and `uv` must be installed. It loads packages
from the internet: without it the test can't run.
Scenario 17 needs a web app built with `VITE_ANALYTICS_ENABLED=true`.

## Scenarios

| # | What a person sees | Stories and requirements | Items | Automation |
| --- | --- | --- | --- | --- |
| 1 | A person makes a report space and uploads a draft and a table delivery | AXI-3136, AXI-3132 | SI-087, SI-090, SI-093 | `report-ingestion.spec.ts` |
| 2 | A wrong file is refused, and the same delivery is not stored twice | AXI-3132 | SI-087, SI-090, SI-093 | `report-ingestion.spec.ts` |
| 3 | The evidence files are stored with their hash and are not read as tables | AXI-3132 | SI-087, SI-090, SI-093 | `report-ingestion.spec.ts` |
| 4 | A Word report is read into sections, sentences and in-text tables, with the same anchors each time | AXI-3125, AXI-3133 | SI-087, SI-090, SI-093 | `report-ingestion.spec.ts` |
| 5 | An RTF table keeps its labels, its composite values and its population | AXI-3127, AXI-3123 | SI-087, SI-090, SI-093 | `report-ingestion.spec.ts` |
| 6 | The same table as PDF is read to the same cells, and a scan is said to be unreadable | AXI-3129 | SI-087, SI-090, SI-093 | `report-ingestion.spec.ts` |
| 7 | A CDISC results file is read as a table | AXI-3131 | SI-087, SI-090, SI-093 | `report-ingestion.spec.ts` |
| 8 | Columns named alike are not guessed; a person names them once and the same layout follows | AXI-3123, AXI-3138, AXI-3134 | SI-087, SI-090, SI-093 | `report-ingestion.spec.ts` |
| 9 | A listing is recognised, confirmed by a person, and never read | AXI-3132, AXI-3133 | SI-087, SI-090, SI-093 | `report-ingestion.spec.ts` |
| 10 | Another organisation finds nothing of the space | AXI-3132 | SI-087, SI-090, SI-093 | `report-ingestion.spec.ts` |
| 11 | Reading and checking start, pass their tests and check a report where no model library is installed | AXI-3123, AXI-3056 (AC7) | SI-087, SI-088 | `units-alone.spec.ts` |
| 12 | A table with decimal commas gives the numbers of the same table with points, and the page says which was read | AXI-3123 | SI-087, SI-090, SI-093 | `requirements.spec.ts` |
| 13 | A file with a password is refused, and the reason is said | AXI-3125, AXI-3129, AXI-3132 | SI-087, SI-090, SI-093 | `requirements.spec.ts` |
| 14 | A damaged table file is refused, and a table that contradicts itself or cannot be read in full is only partial | AXI-3127 | SI-087, SI-090, SI-093 | `requirements.spec.ts` |
| 15 | A results file with an unknown structure is never read as complete | AXI-3131 | SI-087, SI-090, SI-093 | `requirements.spec.ts` |
| 16 | A package of 300 tables is read in under five minutes, and none is left out | AXI-3127, AXI-3133 | SI-087, SI-090, SI-093 | `requirements.spec.ts` |
| 17 | The seven steps of a report space are counted, with ids and no content | AXI-3136, AXI-3138 | SI-087, SI-090, SI-093 | `requirements.spec.ts` |
| 18 | A colleague without access to the project is refused on every route of its reports | AXI-3132 | SI-087, SI-090, SI-093 | `requirements.spec.ts` |
