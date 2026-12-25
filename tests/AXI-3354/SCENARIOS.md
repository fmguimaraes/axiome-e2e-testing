# AXI-3354 and AXI-3355 — The period of the audit log, and whom a list of users shows

Requirement: the acceptance criteria of the two tickets. Automation: `period-and-visible-users.spec.ts`. All data is invented.
Run it on the local agents stack only: `npx playwright test --project=reports-agents-local tests/AXI-3354`, with `BASE_URL`,
`API_BASE_URL` and `AGENTS_LOCAL_PASSWORD` of the stack. The account the test registers is deleted at the end.

| # | What a person sees | Items | Automation |
| --- | --- | --- | --- |
| 1 | The audit log for a period holds the entries of that period; a last day counts whole, in UTC | both lists, export | first test |
| 2 | A text that is no date is refused with a reason that names the field | both lists, export | second test |
| 3 | Somebody without a workspace sees no other user; a platform administrator sees them all | both user lists | third test |

No page or public route sends an empty list of users, `null` or an empty text, nor asks for the events of a period. Unit tests
of the services cover these: UT-USER-3355-001, UT-EVENT-3355-001 and 002, UT-EVENT-3354-001 to 003.
