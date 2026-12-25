# AXI-3348 — The audit log and accounts without a workspace

Requirement: the acceptance criteria of the ticket. Automation: `audit-log-without-workspace.spec.ts`. All data is invented.
Run it on the local agents stack only: `npx playwright test --project=reports-agents-local tests/AXI-3348`, with `BASE_URL`,
`API_BASE_URL` and `AGENTS_LOCAL_PASSWORD` of the stack. The account the test registers is deleted at the end.

| # | What a person sees | Items | Automation |
| --- | --- | --- | --- |
| 1 | Somebody who has just registered belongs to no workspace: the audit log and its export are empty for them | list, export | first test |
| 2 | A member sees the entries of the own workspace, a platform administrator those of every one | list, export | second test |
