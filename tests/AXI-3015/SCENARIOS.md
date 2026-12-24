# AXI-3015 — Re-cuts, sign-off and certificates

Requirements: the feature doc of epic AXI-3015 in `axiome-docs`. Automation: `recut-and-signoff.spec.ts`.
All data is invented. Passed on the local agents stack on 2026-12-24.
Scenarios 9 to 12 are written and not run yet.

## Run

`npx playwright test --project=reports-agents-local tests/AXI-3015`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the stack. `BACK_SRC` (a checkout of axiome-back) and `RABBITMQ_URL` are needed for the
agent part of scenario 6 and for scenario 12, which also reads the audit log with `REPORTS_DATABASE_URL`. Scenario 11 needs a web app built with `VITE_ANALYTICS_ENABLED=true`. `pdftotext` must be installed.

## Scenarios

| # | What a person sees | Stories | Items | Automation |
| --- | --- | --- | --- | --- |
| 1 | A second delivery is compared with the first: the changed cells, and the sentences whose number is now wrong | AXI-3020, AXI-3021 | SI-088, SI-090 | first test |
| 2 | A changed footnote is reported and touches no sentence | AXI-3020, AXI-3021 | SI-088 | second test |
| 3 | A renumbered table waits for a person to pair it, then the impact is computed again | AXI-3022 | SI-088, SI-093 | third test |
| 4 | A section is signed on the page. A later delivery withdraws only the signature it affects, and the signer is told | AXI-3024, AXI-3029 | SI-088, SI-093 | fourth test |
| 5 | New wording withdraws a signature even when no number changed | AXI-3024 | SI-088 | fifth test |
| 6 | Without the right, or as an agent, nobody signs or certifies. The agent's token can read the same space | AXI-3023 | SI-088, SI-090 | sixth test |
| 7 | A finding opened, fixed and opened again keeps its history | AXI-3025 | SI-088 | seventh test |
| 8 | A certificate names open and accepted findings, downloads as PDF and JSON, is checked by a link without signing in, ends with a new delivery, and its link can be turned off | AXI-3026, AXI-3027, AXI-3029 | SI-088, SI-093 | eighth test |
| 9 | A row that is added, removed or moved is shown as such, with its old and its new values | AXI-3020 | SI-088, SI-090, SI-093 | `requirements.spec.ts`, first test |
| 10 | Two deliveries of 300 tables are compared in under two minutes, twice with the same result | AXI-3020, NFR1 | SI-088, SI-090, SI-093 | `requirements.spec.ts`, second test |
| 11 | Opening an impact, confirming a pair, signing and certifying are counted, with ids and counts only | AXI-3022, AXI-3029 | SI-088, SI-090, SI-093 | `requirements.spec.ts`, third test |
| 12 | An agent that tries to sign or to certify is refused, and the attempt is on record with its run | AXI-3023 | SI-088, SI-090, SI-093 | `requirements.spec.ts`, fourth test |
