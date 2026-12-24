# AXI-3018 — Verified drafting

Requirements: the feature doc of epic AXI-3018 in `axiome-docs`. All data is invented. Passed on the local agents stack on 2026-12-24.
Scenarios 12 to 18 are written and not run yet.

## Run

`npx playwright test --project=reports-agents-local --workers=1 --trace off tests/AXI-3018`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the stack. The stack needs `AGENTS_DRAFT_SECTIONS_ENABLED=true` and its demo model. No real model is called.
`recorded-drafting.spec.ts` needs no stack: `AGENTS_SRC` is a checkout of axiome-agents with its `.venv`, and each test works on a copy of it.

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
| 8 | A number that the model alters twice is refused twice, nothing is proposed, and the answer says why | AXI-3142 | SI-085, SI-086, SI-092 | `recorded-drafting.spec.ts` |
| 9 | The model is told no value of a table outside the written sentences | AXI-3142 | SI-085, SI-086, SI-092 | `recorded-drafting.spec.ts` |
| 10 | Two runs on the same tables state the same numbers, also when the model gives its order another way | AXI-3142 | SI-085, SI-086, SI-092 | `recorded-drafting.spec.ts` |
| 11 | The drafting suite passes, and a suite that fails stops the publication and is named | AXI-3143 | SI-085, SI-086, SI-092 | `recorded-drafting.spec.ts` |
| 12 | A copy is worded on its page: conditions are kept with the version, only its own sentence types are listed, and the events hold ids and counts only | AXI-3135 | SI-089, SI-090, SI-093 | `requirements.spec.ts` |
| 13 | An arm without patients gives no sentence, and the list says that it does not apply | AXI-3137 | SI-089, SI-090, SI-093 | `requirements.spec.ts` |
| 14 | A template without French offers English only | AXI-3137 | SI-089, SI-090, SI-093 | `requirements.spec.ts` |
| 15 | One cell that cannot be read leaves its sentence out by name, and every other sentence stands | AXI-3139 | SI-089, SI-090, SI-093 | `requirements.spec.ts` |
| 16 | A section written from forty tables is drafted and checked within five minutes | AXI-3139, AXI-3142 | SI-089, SI-090, SI-093 | `requirements.spec.ts` |
| 17 | A run whose text fails its check is tried once more, then stops: no text, no proposal, and the check is named | AXI-3142, AXI-3144 | SI-089, SI-090, SI-093 | `requirements.spec.ts` |
| 18 | The second upload of a drafted report says how many sentences still hold their link | AXI-3145 | SI-089, SI-090, SI-093 | `requirements.spec.ts` |
