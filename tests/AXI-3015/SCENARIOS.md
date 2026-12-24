# AXI-3015 — Re-cuts, sign-off and certificates

Requirements: the feature doc of epic AXI-3015 in `axiome-docs`. Automation: `recut-and-signoff.spec.ts`.
All data is invented. Passed on the local agents stack on 2026-12-24.

## Run

`npx playwright test --project=reports-agents-local tests/AXI-3015`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the stack. `BACK_SRC` (a checkout of axiome-back) and `RABBITMQ_URL` are needed for the
agent part of scenario 6. `pdftotext` must be installed.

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
