# AXI-3223 — Validation pack: the five product changes

Requirements: `axiome-docs`, the feature docs named below. All data is invented.

## Run

`npx playwright test --project=reports-agents-local tests/AXI-3223`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the local agents stack. `FRONT_COMMIT` is the full commit the pages were built from, given at
build time as `BUILD_SHA`, or `unknown` when it was not given. Without it, the tests of the version are skipped.
The password tests leave accounts behind in the stack. `email-change.spec.ts` needs a server that sends its mail to a local
catcher: `MAILS_URL` answers with the messages as JSON, and `SQL_COMMAND` runs one query on the database of the user service.
Without them these tests are skipped. No real mail is sent. The last of them uses up the rate limit of one minute.

## Scenarios

| # | What a person sees | Story | Requirement | Automation |
| --- | --- | --- | --- | --- |
| 1 | An uploaded report and an uploaded delivery are in the audit log: who, when, project, ids and hash, never the file name | AXI-3264 | Report-Document-Ingestion FR20, AC10 | `audit-entries.spec.ts` |
| 2 | A certificate downloaded as PDF and as JSON is in the audit log, with the hash of the file that left | AXI-3264 | Report-Certificate FR18, AC9 | `audit-entries.spec.ts` |
| 3 | A person of two workspaces downloads a certificate from the other one: only the log of the owning workspace has the entry | AXI-3264 | Report-Certificate FR18, AC9 | `audit-entries.spec.ts` |
| 4 | An upload sent from another workspace is refused and leaves no entry in either log | AXI-3264 | Report-Document-Ingestion FR20, AC10 | `audit-entries.spec.ts` |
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

AXI-3266, the deployment check, is a script of `axiome-infra`. Its end-to-end tests are there, in
`tests/generate-qualification-record-e2e.bats`: the real command against servers that answer 200, 503 and a redirect.
