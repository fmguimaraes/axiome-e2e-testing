# E2E scenarios: journeys across the agent epics

Each journey is the work of one person from start to end, and crosses several epics. She works in the browser. The API
prepares data, does what a colleague does, and reads back what must be true. What each epic promises by itself is tested
in the folder of that epic (see [`AGENTS-COVERAGE.md`](../AGENTS-COVERAGE.md)).
The model is the demo model of the local stack: a script, nothing is paid. How well a real model writes, it cannot show.

## Run

As in [`tests/AXI-3006/SCENARIOS.md`](../AXI-3006/SCENARIOS.md), with `--project agent-epics-agents-local` and
`tests/AGENTS-JOURNEYS`. One worker; up to ten minutes for each journey.

- Two journeys read PDF and Word files: they need `pdftotext` and `unzip`, and are skipped without them.
- The report and its tables are the invented files of the stack, read from `../axiome-infra/docker/agents-local/report`.
  When that folder is elsewhere, set `AGENTS_LOCAL_REPORT_FILES` to it.
- The stack must run with `REPORT_DRAFTING_ENABLED` on, and its seed must have given the skills of the medical writer
  and the rights to sign and to certify. The compose file and the seed of the stack do both.

Each journey makes its own person and study and removes them. A study that holds a final plan is archived: nobody can
delete it. The methods Kruskal-Wallis and Dunn are approved once, for good.

What is wrong in the first draft: 8 numbers do not agree with the tables and 1 has no source. The second draft corrects
two of them (88.1% to 87.1% of the patients, and one end of an interval), so 6 and 1 remain.

## Journeys

| Journey | Steps | Criteria it touches | Spec | Last result |
|---|---|---|---|---|
| From a question to a signed report | The assistant sets up the study and she approves the protocol, the plan and each question in the drawer; it runs the two planned analyses, each approved; she opens a result from the drawer and signs it; it assembles the report, which holds the signed result only; the report and the audit report name the runs and the approver | AXI-3019 AC4, FR15; AXI-3008 AC1, AC4, FR10; AXI-3010 FR11; AXI-3006 audit | study-to-report | passed 2026-12-24 |
| A report is checked, corrected and checked again | She uploads tables and a draft, has it checked, opens the wrong percentage beside its table, asks the assistant why, uploads the corrected draft and has it checked again: the finding is gone, the number is proven, the assistant no longer names it, and the first check is kept | AXI-3012 AC1, AC2; AXI-3014 AC2, AC4; the skill "Explain a finding" | report-check | passed 2026-12-24 |
| A drafted section, a signature and a certificate | The assistant drafts a section from the tables and she approves it; she approves its text and takes it to Word, which names the run, the approver and the mark; the report is checked; she signs a section and issues the certificate, which lists the open findings, the signature and the issuer; a visitor checks its link; the audit trail holds the run | AXI-3018 AC7, AC11, FR18; AXI-3008 AC4, FR10; AXI-3015 AC4, AC6; AXI-3014 AC9; AXI-3006 audit | signed-certificate | failed 2026-12-24 in the test itself: it counted the 8 mismatches and not the number without a source, which the certificate states too. Corrected; its last three steps (the link, the findings, the audit trail) have not run yet |

Done by the API in the first journey, because it is not her work with the assistant: the method and the variables of each
question are filled in and the plan is made final; a colleague approves the evidence and the interpretation of one result.

## Waiting

No test is written for these, not even a skipped one.

| Part | Waits for | How it was checked on 2026-12-24 |
|---|---|---|
| The same report checked from Word | The Word add-in (AXI-3016). It has a repository of its own, `axiome-word-addin`, which is not among the checkouts of this branch. Its pane, and the routes it calls for the link of a document and the search in the tables, are on the branch of the other team | `git grep` for the add-in, `taskpane` and Office.js in front, back, agents and infra of this branch finds no code of it, and `agents-local-testing.md` says that the stack has none. In `axiome-agents`, `origin/claude/project-thread-mucaa1` (AXI-3210) is not merged here |
| Results that come from SAS runs | The reading of SAS logs, the runs proposed from them and their confirmation (AXI-3216, 3218 to 3221, follow-up of AXI-3017), which are on the branch of the other team | This branch has only runs that a person declares by hand (the tab "External runs"), and keeps the logs of a delivery as files without reading them. The deliveries of the stack hold tables only, no log. In `axiome-agents`, the log reader (AXI-3216) is on `origin/claude/project-thread-4j5wnr`, which is not merged here |
| The mark of the assistant on the certificate itself | A decision: no requirement asks for it. A certificate, the QC report and the annotated copy do not say that a section of the report was drafted by the assistant. The third journey reads the mark where FR10 of AXI-3008 asks for it: on the draft and in its Word file | `agentOrigin` and `assistantOrigin` are read in `report-verification/drafting` only, not in `signoff` or the exports of a check |

## Not shown

- She approves her own request in the drawer, as the workspace allows. That another person can approve it, and who
  cannot, is tested in `tests/AXI-3008`.
- The correction in Word is made beforehand: the second draft is a file of the stack.
