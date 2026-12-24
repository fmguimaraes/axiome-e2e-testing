# AXI-3018 — Verified drafting

Requirements: the feature doc of epic AXI-3018 in `axiome-docs`. All data is invented. Passed on the local agents stack on 2026-12-24.

## Run

`npx playwright test --project=reports-agents-local --workers=1 --trace off tests/AXI-3018`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the stack. The stack needs `AGENTS_DRAFT_SECTIONS_ENABLED=true` and its demo model. No real model is called.

## Scenarios

| # | What a person sees | Stories and requirements | Items | Automation |
| --- | --- | --- | --- | --- |
| 1 | A copy is edited in versions, the shipped template never changes, and a bad pattern is refused by name | AXI-3135 | SI-089, SI-090, SI-093 | `verified-drafting.spec.ts` |
| 2 | Each shipped section is written from table cells, the same each time, and says what it left out | AXI-3137, AXI-3139 | SI-089, SI-090, SI-093 | `verified-drafting.spec.ts` |
| 3 | A French draft is written, and is never shown because its numbers cannot be checked | AXI-3137, AXI-3141 | SI-089, SI-090, SI-093 | `verified-drafting.spec.ts` |
| 4 | An altered, dropped, added or foreign sentence fails the check, and is never the text of the draft | AXI-3141 | SI-089, SI-090, SI-093 | `verified-drafting.spec.ts` |
| 5 | A draft is written on its page, and every sentence opens the cells of its numbers | AXI-3144 | SI-089, SI-090, SI-093 | `verified-drafting.spec.ts` |
| 6 | The assistant proposes a checked section, the text can be read before, and only an approval stores it | AXI-3142, AXI-3144 | SI-089, SI-090, SI-093 | `verified-drafting.spec.ts` |
| 7 | A person approves the text, Word keeps the link of each sentence, and an edited report shows which still hold | AXI-3145 | SI-089, SI-090, SI-093 | `verified-drafting.spec.ts` |
