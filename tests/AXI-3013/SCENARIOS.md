# AXI-3013 — Report spaces, documents and table deliveries

Requirements: the feature doc of epic AXI-3013 in `axiome-docs`. All data is invented. Passed on the local agents stack on 2026-12-24.

## Run

`npx playwright test --project=reports-agents-local --workers=1 --trace off tests/AXI-3013`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the stack. `pdftotext` must be installed. `units-alone.spec.ts` needs no
stack: `AGENTS_SRC` is a checkout of axiome-agents, and `uv` must be installed.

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
