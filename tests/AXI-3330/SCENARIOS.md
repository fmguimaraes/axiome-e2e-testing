# AXI-3330 — Downloads are recorded in the workspace that owns the report

Requirement: NFR6 of the Number Verifier. Automation: `downloads-in-the-owners-log.spec.ts`. All data is invented.
Run it on the local agents stack only: `npx playwright test --project=reports-agents-local tests/AXI-3330`.

| # | What a person sees | Items | Automation |
| --- | --- | --- | --- |
| 1 | Somebody has another workspace selected and downloads the QC report (PDF, spreadsheet) and the annotated copy: three entries, all in the log of the owner of the report | QC report, annotated copy | the one test |

Not covered here: the draft in Word (unit tests only), and a person who is a member of both workspaces; the test uses the
platform administrator.
