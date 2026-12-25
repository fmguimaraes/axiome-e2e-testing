# AXI-3223 — Validation pack: the product changes and the open OQ cases

Requirements: `axiome-docs`, the feature docs named below. All data is invented.

## Run

`npx playwright test --project=reports-agents-local tests/AXI-3223`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the local agents stack. `FRONT_COMMIT` is the full commit the pages were built from, given at
build time as `BUILD_SHA`, or `unknown` when it was not given. Without it, the tests of the version are skipped.
`FRONT_VERSION` is the version given as `APP_VERSION`; leave it out when none was given.
`AGENTS_LOCAL_DOCKER=1` and `AGENTS_LOCAL_COMPOSE_PROJECT` allow the tests that stop the agents service or read its store.
The older signatures and certificates of scenarios 36, 38 and 39 are written straight into the database of the stack, because no
route makes them any more; the tests say so where they do it. They differ from real ones in this: no provenance event, the old
signature is dated before its report, and the old certificate is dated today. Without `AGENTS_LOCAL_DOCKER` these three are skipped,
and scenario 37 without `MAILS_URL`: a skipped test shows nothing. The password tests leave accounts behind in the stack. `email-change.spec.ts` needs a server that sends its mail to a local
catcher: `MAILS_URL` answers with the messages as JSON, and `SQL_COMMAND` runs one query on the database of the user service.
Without them these tests are skipped. No real mail is sent. The last of them uses up the rate limit of one minute.

## Scenarios

| # | What a person sees | Story | Requirement | Automation |
| --- | --- | --- | --- | --- |
| 1 | An uploaded report and an uploaded delivery are in the audit log: who, when, project, ids and hash, never the file name | AXI-3264 | Report-Document-Ingestion FR21, AC11 | `audit-entries.spec.ts` |
| 2 | A certificate downloaded as PDF and as JSON is in the audit log, with the hash of the file that left | AXI-3264 | Report-Certificate FR18, AC9 | `audit-entries.spec.ts` |
| 3 | A person of two workspaces downloads a certificate from the other one: only the log of the owning workspace has the entry | AXI-3264 | Report-Certificate FR18, AC9 | `audit-entries.spec.ts` |
| 4 | An upload sent from another workspace is refused and leaves no entry in either log | AXI-3264 | Report-Document-Ingestion FR21, AC11 | `audit-entries.spec.ts` |
| 5 | An administrator cannot create an account with a weak password, and nothing is made | AXI-3265 | Authentication FR16 | `password-rule.spec.ts` |
| 6 | An account created with a password that follows the rule can sign in with it | AXI-3265 | Authentication FR16 | `password-rule.spec.ts` |
| 7 | The first page and About Axiome name the commit the pages were built from, or say that it is unknown | AXI-3267 | Validation-Pack FR19, AC11 | `page-version.spec.ts` |
| 8 | Somebody at an open session without the password cannot take the account over by a new email address | AXI-3273 | Authentication FR17, AC1 | `email-change.spec.ts` |
| 9 | Until the link is opened the old address signs in and gets the reset links; afterwards the new one does, and old links and sessions are gone | AXI-3273 | Authentication FR18, FR20, AC2, AC3 | `email-change.spec.ts` |
| 10 | The old address is told; an address already in use gets the same answer and no mail | AXI-3273 | Authentication FR19, FR21, AC4, AC5 | `email-change.spec.ts` |
| 11 | The audit log has the request and the change, by account id, without an address | AXI-3273 | Authentication FR22, AC6 | `email-change.spec.ts` |
| 12 | A new name alone needs no password | AXI-3273 | Authentication FR23, AC7 | `email-change.spec.ts` |
| 13 | An unknown, used, replaced, cancelled or expired link gets one and the same answer, too many tries are refused, and the database holds no link | AXI-3273 | Authentication FR24, NFR9, AC8, AC9 | `email-change.spec.ts` |
| 14 | On the pages: the profile asks for the password, and the link changes nothing until the button is clicked | AXI-3273 | Authentication AC2, AC3, AC7 | `email-change.spec.ts` |
| 15 | A person who changes the password, registers, or uses a reset link is held to the same rule; the refused password does not count | AXI-3265 | Authentication FR16 | `password-rule.spec.ts` |
| 16 | A request for a new address that is sent while the password is being changed does not survive the change | AXI-3273 | Authentication FR18 | `email-change.spec.ts` |
| 17 | The address of another account in capitals gets the same answer and no link | AXI-3273 | Authentication FR21, AC5 | `email-change.spec.ts` |
| 18 | Two people ask for the same free address, the account is suspended, or the mail cannot be sent: the old address stays | AXI-3273 | Authentication FR18, EC2, EC3, EC4 | `email-change.spec.ts` |
| 19 | A delivery is registered with version, hashes, person and date | AXI-3132, AXI-3136 | Report-Document-Ingestion FR11 (OQ-01) | `oq-reading.spec.ts` |
| 20 | A Viewer reads a space and cannot write in it | AXI-3132 | Report-Document-Ingestion FR16 (OQ-01, OQ-08) | `oq-reading.spec.ts` |
| 21 | A cell carries unit, footnote and position; a person can say that a column holds row labels; the words of a listing are not in the search | AXI-3123, AXI-3131, AXI-3133, AXI-3134 | Report-Document-Ingestion FR6, FR9, FR15 (OQ-05, OQ-06, OQ-07) | `oq-reading.spec.ts` |
| 22 | What the checker leaves out, what a number carries, its status, its rule and the cells it looked at | AXI-3056, AXI-3062, AXI-3077 | verifier FR1, FR2, FR4, FR10 (OQ-09, OQ-11) | `oq-checking.spec.ts` |
| 23 | A check gives the same result while the service that talks to a language model is stopped | AXI-3062 | verifier FR3 (OQ-10) | `oq-checking.spec.ts` |
| 24 | Mismatches of population and unit; decimal sign and names of populations; a number in two tables; counts of each type | AXI-3062, AXI-3067, AXI-3090 | verifier FR5, FR7, FR8, FR12 (OQ-10, OQ-12, OQ-13, OQ-15) | `oq-checking.spec.ts` |
| 25 | An accepted finding keeps person, date and reason; a corrected number is judged again; the QC report has every part and is refused after a new reading | AXI-3086, AXI-3099, AXI-3025 | verifier FR15, FR16, FR18 and Report-Certificate FR9 (OQ-16, OQ-17, OQ-23) | `oq-findings.spec.ts` |
| 26 | A certificate holds all its parts, and ends with a new version of the report or another reading of its tables | AXI-3026, AXI-3027 | Report-Certificate FR11, FR13 (OQ-24) | `oq-findings.spec.ts` |
| 27 | A table whose totals, columns or percentages do not agree is only partly read, and the failed check is named | AXI-3347 | Report-Document-Ingestion FR17 | `reading-requirements.spec.ts` |
| 28 | A table over three pages with repeated headers is one table; a merged header names each column below it | AXI-3347 | Report-Document-Ingestion EC1, EC3 | `reading-requirements.spec.ts` |
| 29 | A package of 200 MB is stored and read, a larger one is refused | AXI-3347 | Report-Document-Ingestion NFR2 | `reading-requirements.spec.ts` |
| 30 | Tables too large for the memory of the service are not read, the page says to split them, and a part of them is read | AXI-3347 | Report-Document-Ingestion EC7 | `reading-requirements.spec.ts` |
| 31 | While a switch is off its routes do not exist, for a person, an agent run and a public link | AXI-3347 | Report-Document-Ingestion FR19 | `reading-requirements.spec.ts` |
| 32 | Rows in another order with the same values are moved, and no sentence is affected | AXI-3347 | Report-Certificate EC2 | `record-requirements.spec.ts` |
| 33 | Copying the link of a certificate and opening it are counted, with ids and an outcome only | AXI-3347 | Report-Certificate FR17 | `record-requirements.spec.ts` |
| 34 | A signature and a certificate name their person, and the database refuses to change or remove them | AXI-3347 | Report-Certificate NFR2 | `record-requirements.spec.ts` |
| 35 | Opening an impact, confirming a pair of tables, signing and certifying are counted, with ids and counts only | AXI-3347 | Report-Certificate FR17 | `record-requirements.spec.ts` |
| 36 | An account is deleted and its address given to a new one: the new account has none of the old signatures, on the pages, in the certificate and in the API, and the old ones keep their name | AXI-3363 | Report-Certificate EC9 | `old-records.spec.ts` Needs axiome-back 859ca0a8 or later: before it, the lookup of a deleted account ended with 500 and not 404. |
| 37 | A person who changes their own address keeps their signatures and signs with the new one | AXI-3363 | Report-Certificate EC9 | `old-records.spec.ts` |
| 38 | A signature from before names and meanings were kept stays valid and says “not recorded”, also after its person signed again and took another name. The row is written after the update of the database, so the update itself is not tried: UT-REPORT-3269-004 reads its text | AXI-3363 | Report-Certificate EC7 | `old-records.spec.ts` |
| 39 | A certificate of an earlier version keeps its content, its statement of scope, its hash and its JSON file, and page and PDF say “not recorded”. The PDF is laid out by today's version and names the account as it is called today, so it is not the file of that time. The line on what “verified” then meant is not built yet (AXI-3325) and not tested | AXI-3363 | Report-Certificate EC7, EC11 | `old-records.spec.ts` |

AXI-3266, the deployment check, is a script of `axiome-infra`. Its end-to-end tests are there, in
`tests/generate-qualification-record-e2e.bats`: the real command against servers that answer 200, 503 and a redirect.
