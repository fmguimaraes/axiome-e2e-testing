# AXI-3015 — Re-cuts, sign-off and certificates

Requirements: the feature doc of epic AXI-3015 in `axiome-docs`. Automation: `recut-and-signoff.spec.ts`, `requirements.spec.ts`, `signing-identity.spec.ts`.
All data is invented. All scenarios passed on the local agents stack on 2026-12-24.
Not tested here: that an event sent while a page is being left reaches the server. The tests wait for each event on its page.

## Run

`npx playwright test --project=reports-agents-local tests/AXI-3015`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the stack. `BACK_SRC` (a checkout of axiome-back) and `RABBITMQ_URL` are needed for the
agent part of scenario 6 and for scenario 12, which also reads the audit log with `REPORTS_DATABASE_URL`. Scenario 11 needs a web app built with `VITE_ANALYTICS_ENABLED=true`. `pdftotext` must be installed.

Signing needs a password that the holder chose. The project `reports-agents-local-prepare` runs first and lets the seeded
scientist change the password and change it back, by the ordinary route. Don't add `--no-deps` on a fresh stack. No other test
may sign in as the scientist in that moment. Scenarios 13 to 20 make an account of their own each, with an invented password, and delete it.

## Scenarios

| # | What a person sees | Stories | Items | Automation |
| --- | --- | --- | --- | --- |
| 1 | A second delivery is compared with the first: the changed cells, and the sentences whose number is now wrong | AXI-3020, AXI-3021 | SI-088, SI-090 | first test |
| 2 | A changed footnote is reported and touches no sentence | AXI-3020, AXI-3021 | SI-088 | second test |
| 3 | A renumbered table waits for a person to pair it, then the impact is computed again | AXI-3022 | SI-088, SI-093 | third test |
| 4 | A section is signed on the page with address, password and meaning; name, meaning and time stand beside it. A later delivery withdraws only the signature it affects, and the signer is told | AXI-3024, AXI-3029, AXI-3269, AXI-3270 | SI-088, SI-093 | fourth test |
| 5 | New wording withdraws a signature even when no number changed | AXI-3024 | SI-088 | fifth test |
| 6 | Without the right, or as an agent, nobody signs or certifies. The agent's token can read the same space | AXI-3023 | SI-088, SI-090 | sixth test |
| 7 | A finding opened, fixed and opened again keeps its history | AXI-3025 | SI-088 | seventh test |
| 8 | A certificate is issued with address and password, names its issuer and the signers with their meaning on the page, in the PDF and in the JSON, names open and accepted findings, downloads as PDF and JSON, is checked by a link without signing in, ends with a new delivery, and its link can be turned off | AXI-3026, AXI-3027, AXI-3029, AXI-3269, AXI-3270 | SI-088, SI-093 | eighth test |
| 9 | A row that is added, removed or moved is shown as such, with its old and its new values | AXI-3020 | SI-088, SI-090, SI-093 | `requirements.spec.ts`, first test |
| 10 | Two deliveries of 300 tables are compared in under two minutes, twice with the same result | AXI-3020, NFR1 | SI-088, SI-090, SI-093 | `requirements.spec.ts`, second test |
| 11 | Opening an impact, confirming a pair, signing and certifying are counted, with ids and counts only | AXI-3022, AXI-3029 | SI-088, SI-090, SI-093 | `requirements.spec.ts`, third test |
| 12 | An agent that tries to sign or to certify is refused, and the attempt is on record with its run | AXI-3023 | SI-088, SI-090, SI-093 | `requirements.spec.ts`, fourth test |
| 13 | A password that an administrator gave does not sign: the person is sent to change it, and then signs (EC8) | AXI-3269, AXI-3270 | SI-010, SI-011, SI-088, SI-090, SI-093 | `signing-identity.spec.ts`, first test |
| 14 | A wrong password signs nothing and logs nobody out; address, password and meaning are asked for every time and nothing typed is kept (AC10) | AXI-3270 | SI-010, SI-011, SI-088, SI-090, SI-093 | `signing-identity.spec.ts`, second test |
| 15 | Without address or password, or with those of another account, nothing is signed | AXI-3269 | SI-010, SI-011, SI-088, SI-090, SI-093 | `signing-identity.spec.ts`, third test |
| 16 | Five refusals pause signing for the account; signing in and reading go on, and the workspace administrators are told (FR22) | AXI-3269, AXI-3270 | SI-010, SI-011, SI-088, SI-090, SI-093 | `signing-identity.spec.ts`, fourth test; it also checks that the pause lasts 15 minutes |
| 17 | Whoever finds a session open can change neither the address nor the password, a reset link does not help, and nothing is signed | AXI-3273, AXI-3269 | SI-010, SI-011, SI-088, SI-090, SI-093 | `signing-identity.spec.ts`, sixth test |
| 18 | A signature keeps the name the person had when they signed (AC11) | AXI-3269 | SI-010, SI-011, SI-088, SI-090, SI-093 | `signing-identity.spec.ts`, eighth test |
| 19 | An account without a last name is told so, and signs once the profile has one (EC6) | AXI-3269, AXI-3270 | SI-010, SI-011, SI-088, SI-090, SI-093 | `signing-identity.spec.ts`, seventh test |
| 20 | Wrong passwords at a change of password or address count with those of signing; during the pause the profile page refuses both and says until when, while signing in, reading and "Forgot password" go on (FR22) | AXI-3269, AXI-3270 | SI-010, SI-011, SI-088, SI-090, SI-093 | `signing-identity.spec.ts`, fifth test |
| 21 | The counts are shown before a section is signed, have to be acknowledged, and stay as they were when more is confirmed later | AXI-3325 (FR24, AC13) | SI-088, SI-010, SI-090, SI-093 | `unconfirmed-numbers.spec.ts` |
| 22 | A number confirmed while the dialog is open refuses the signature; the new counts are shown and have to be acknowledged again | AXI-3325 (FR24) | SI-088, SI-010, SI-090, SI-093 | `unconfirmed-numbers.spec.ts` |
| 23 | A program that does not know the counts signs and certifies nothing, and is told the counts | AXI-3325 (FR24) | SI-088, SI-010, SI-090, SI-093 | `unconfirmed-numbers.spec.ts` |
| 24 | The certificate holds the counts on the page, in the PDF and in the JSON | AXI-3325 (FR24, FR33, AC13) | SI-088, SI-010, SI-090, SI-093 | `unconfirmed-numbers.spec.ts` |
| 25 | The annotated copy begins with the counts and has one comment for each sentence nobody confirmed; the QC report lists the numbers | AXI-3325 (FR33) | SI-088, SI-010, SI-090, SI-093 | `unconfirmed-numbers.spec.ts` |

Not in a browser: a certificate issued before AXI-3325 (EC11). It needs a row of an older version; the live database test and the unit test
of its page and PDF hold it.
