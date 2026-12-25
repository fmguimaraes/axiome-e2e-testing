# AXI-3016 — Word add-in and annotated copy

Requirements: the feature doc of epic AXI-3016 in `axiome-docs`. All data is invented. Passed on the local agents stack on 2026-12-24.
Scenarios 10 to 15 are written and not run yet. 13 to 15 need the server's Caddy: the part `word-address` of `agents-local-whole-run.sh` (axiome-infra) runs them.

## Run

`npx playwright test --project=reports-agents-local --workers=1 --trace off tests/AXI-3016`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the stack. `ADDIN_SRC` is a checkout of axiome-word-addin with its dependencies installed; port 3100 must be free, and the gateway must
listen on port 3000 and admit `https://localhost:3100` in `CORS_ORIGINS`. The pane, its sign-in window and the gateway are the real ones.
Word is a stand-in (the add-in's own `FakeWord`), so this does not replace a try in Word for Windows, Mac and the web.

## Scenarios

| # | What a person sees | Stories and requirements | Items | Automation |
| --- | --- | --- | --- | --- |
| 1 | A writer signs in, picks the study and its tables, and nothing is asked of any other address | AXI-3060 | SI-091, SI-093, SI-010 | `word-pane.spec.ts` |
| 2 | Somebody of another company sees nothing of this study, and its ids are unknown to them | AXI-3060 | SI-091, SI-093, SI-010 | `word-pane.spec.ts` |
| 3 | Verify checks the open document, with the coverage and counts of the web Proof Map | AXI-3065 | SI-091, SI-093, SI-010 | `word-pane.spec.ts` |
| 4 | A document with tracked changes is checked as if they were accepted, and the pane says so | AXI-3065 | SI-091, SI-093, SI-010 | `word-pane.spec.ts` |
| 5 | Each finding selects its own sentence in Word and shows its cell, type and rule, and Word is not changed | AXI-3070 | SI-091, SI-093, SI-010 | `word-pane.spec.ts` |
| 6 | An accepted difference keeps its reason, for the web too | AXI-3070 | SI-091, SI-093, SI-010 | `word-pane.spec.ts` |
| 7 | After an edit, Re-check closes the corrected finding and keeps the accepted one | AXI-3076 | SI-091, SI-093, SI-010 | `word-pane.spec.ts` |
| 8 | Without a connection the last results stay, to read only and without their numbers | AXI-3076 | SI-091, SI-093, SI-010 | `word-pane.spec.ts` |
| 9 | The copy holds one comment for each finding, on its own sentence, and the text of the original | AXI-3080 | SI-018, SI-090, SI-093 | `word-pane.spec.ts` |
| 10 | A 300-page report is checked from Word, and a finding of its last pages is selected there | AXI-3065, NFR3 | SI-091, SI-093, SI-010 | `word-pane.spec.ts` |
| 11 | A protected document is checked and its findings are selected, and the pane changes nothing in it | AXI-3070, EC2 | SI-091, SI-093, SI-010 | `word-pane.spec.ts` |
| 12 | Selecting, accepting and checking again are counted, with ids only | AXI-3070, AXI-3076 | SI-091, SI-093, SI-010 | `word-pane.spec.ts` |
| 13 | A page at one of Microsoft's addresses shows the pane from its own address, beside the platform's, and a person signs in from there | AXI-3301, AC14 | SI-041, SI-091 | `AXI-3301-panel-address.spec.ts` |
| 14 | Nobody shows the application, or the page that asks for the password, in a frame | AXI-3301, AC14, AC3 | SI-041, SI-091 | `AXI-3301-panel-address.spec.ts` |
| 15 | An address that is not Microsoft's does not show the pane, also when it looks like one | AXI-3301, AC14 | SI-041, SI-091 | `AXI-3301-panel-address.spec.ts` |
| 16 | A page of the pane's address finds nothing of what the application keeps in the same browser, and the application's address does not serve the pane | AXI-3301, AC14 | SI-041, SI-091 | `AXI-3301-panel-address.spec.ts` |
