# Agent browser tests, stack run 2 (2026-12-24)

Stack from empty, 16:26 to 17:51 Paris. The faults it showed are described in axiome-docs `04 - architecture/agentic-service/reviews/stack-run-2-corrections.md`.

Demo model, no paid call. The commits of every repository are in `commits.txt`. No trace is kept.

| Part | Passed | Failed | Skipped or not run |
| --- | --- | --- | --- |
| s1 | 0 | 2 | 0 |
| s2 | 211 | 19 | 1 |
| s3 | 1 | 0 | 0 |
| s4 | 1 | 0 | 0 |

## Failed

- s1: `AXI-3019/AXI-3071-match-question.spec.ts:36` AXI-3071: a question that fits brings the analyses the platform finds, each with its reason, then the settings still open, and creates nothing
- s1: `AXI-3019/AXI-3071-match-question.spec.ts:65` AXI-3071: a question that no analysis fits is told so, with the closest ones and what the data lacks, and leaves no analysis behind
- s2: `AXI-3009/AXI-3097-papers.spec.ts:68` AXI-3097 AXI-3113: a passage from which a rule was taken links to that rule, for who may see the rule
- s2: `AXI-3009/AXI-3106-own-service.spec.ts:21` AXI-3106 AXI-3111: without a memory store the assistant answers from the decisions, cites none of them, and the platform logs it
- s2: `AXI-3009/AXI-3106-search.spec.ts:54` AXI-3106 AXI-3115: a later decision about the subject of a note comes before the note, which is marked for review
- s2: `AXI-3009/AXI-3111-assistant-memory.spec.ts:24` AXI-3111: an answer lists the note it used, the link opens it, and once deleted the answer says so
- s2: `AXI-3009/AXI-3111-assistant-memory.spec.ts:92` AXI-3109: a note the assistant proposes is found by nobody before a person approves it, and then says who did
- s2: `AXI-3006/AXI-3091-hostile-document.spec.ts:91` NFR3 (AXI-3091) — a run reads the columns and the figures of a dataset, and no value of a subject
- s2: `AXI-3006/AXI-3101-admin-pages.spec.ts:33` FR13 (AXI-3101) — the administrator turns agents off and on again on the page: saved, kept and audited
- s2: `AXI-3006/AXI-3101-admin-pages.spec.ts:82` FR10 FR13 (AXI-3101) — the platform administrator stops all agents on the page with a reason, and releases them; another one has no such button
- s2: `AXI-3006/AXI-3101-admin-pages.spec.ts:130` FR13 (AXI-3101) — without the right to administer agents the pages show nothing and the server answers nothing
- s2: `AGENTS-JOURNEYS/report-check.spec.ts:19` AC2 AC4 (AXI-3014) — a wrong percentage is found, explained by the assistant, corrected by the person, and gone at the next check
- s2: `AGENTS-JOURNEYS/signed-certificate.spec.ts:31` AC4 AC6 (AXI-3015), AC7 (AXI-3018), AC4 (AXI-3008) — the section leaves with the run, its approver and the mark of the assistant, and the certificate with who signed and issued it
- s2: `AXI-3008/AXI-3108-marks-on-pages.spec.ts:60` AXI-3108: the page of a semantic profile names the run that changed it last, once that was approved
- s2: `AXI-3008/AXI-3114-inbox.spec.ts:59` AXI-3114: the inbox leaves out the proposals of a deleted study
- s2: `AXI-3010/AXI-3039-shell.spec.ts:140` AXI-3039: nothing in it casts a shadow, only the marks of the assistant have the accent colour, and labels are in sentence case
- s2: `AXI-3010/AXI-3050-help-link.spec.ts:31` AXI-3050 AXI-3043: the step of a control with a help article links to it, and leaves its control on a page that declares nothing
- s2: `AXI-3019/AXI-3071-match-question.spec.ts:36` AXI-3071: a question that fits brings the analyses the platform finds, each with its reason, then the settings still open, and creates nothing
- s2: `AXI-3019/AXI-3071-match-question.spec.ts:65` AXI-3071: a question that no analysis fits is told so, with the closest ones and what the data lacks, and leaves no analysis behind
- s2: `AXI-3019/AXI-3092-after-a-run.spec.ts:76` AXI-3092: a question without an analysis and one that is changed on the way are each counted for what they are
- s2: `AXI-3019/AXI-3092-after-a-run.spec.ts:99` AXI-3092: a run that loses a right on its way is counted as stopped because it failed
