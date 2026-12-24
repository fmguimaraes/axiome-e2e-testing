# Agent browser tests, stack run 3 (2026-12-24)

Stack from empty, 18:00 to 18:45 Paris, files that run 2 or later corrections touched (r1, r2). r3 repeats four files after the seeded report had been checked once by hand. ec2 ran on a stack with AGENTS_LOCAL_RUN_ACCESS_SECONDS=15.

Demo model, no paid call. The commits of every repository are in `commits.txt`. No trace is kept.

| Part | Passed | Failed | Skipped or not run |
| --- | --- | --- | --- |
| ec2 | 1 | 0 | 0 |
| r1 | 63 | 4 | 0 |
| r2 | 109 | 8 | 10 |
| r3 | 30 | 0 | 0 |

## Failed

- r1: `AGENTS-JOURNEYS/report-check.spec.ts:19` AC2 AC4 (AXI-3014) — a wrong percentage is found, explained by the assistant, corrected by the person, and gone at the next check
- r1: `AGENTS-JOURNEYS/signed-certificate.spec.ts:31` AC4 AC6 (AXI-3015), AC7 (AXI-3018), AC4 (AXI-3008) — the section leaves with the run, its approver and the mark of the assistant, and the certificate with who signed and issued it
- r1: `AXI-3010/AXI-3050-help-link.spec.ts:31` AXI-3050 AXI-3043: the step of a control with a help article links to it, and leaves its control on a page that declares nothing
- r1: `AXI-3019/AXI-3071-match-question.spec.ts:35` AXI-3071: a question that fits brings the analyses the platform finds, each with its reason, then the settings still open, and creates nothing
- r2: `AXI-3007/AXI-3046-page-context.spec.ts:75` AXI-3046: the project page sends what it is about, by identifier only
- r2: `AXI-3007/AXI-3049-read-tools.spec.ts:39` AXI-3049: each read tool gives a person of another organisation nothing of this one
- r2: `AXI-3011/AXI-3033-skill-runs.spec.ts:82` AXI-3033: a run stops where its skill wants a person, reads nothing more until she approves, and nobody else can approve
- r2: `AXI-3011/AXI-3033-skill-runs.spec.ts:101` AXI-3033: a run that is not approved ends there, without the step that would have followed
- r2: `AXI-3011/AXI-3033-skill-runs.spec.ts:117` AXI-3033: when its pack is turned off, a run in progress finishes and a new one is refused
- r2: `AXI-3011/AXI-3037-medical-writer.spec.ts:55` AXI-3037: “Verify a report” asks before it uses a verification, and then gives the counts of that verification
- r2: `AXI-3011/AXI-3037-medical-writer.spec.ts:67` AXI-3037: “Explain a finding” answers from the verification, and changes nothing in it
- r2: `AXI-3011/AXI-3037-medical-writer.spec.ts:77` AXI-3037: “Prepare the QC report” asks before it uses a verification, and then gives its findings
