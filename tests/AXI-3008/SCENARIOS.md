# E2E scenarios: Agent Action Ledger and Approvals (AXI-3008)

Requirements: `axiome-docs/05 - product/features/BACKLOG-Agent-Action-Ledger-And-Approvals.md`.
Items: SI-092, SI-010, SI-016, SI-018, SI-035, SI-081, SI-089. The model is the demo model of the local
stack: a script, nothing is paid.

## Run

Start the local agents stack (`axiome-infra/scripts/agents-local.sh up`), which prints its password. Then:

```bash
export BASE_URL=http://localhost:8480 API_BASE_URL=http://localhost:8480
export AGENTS_LOCAL_PASSWORD=<password> E2E_ADMIN_EMAIL=platform@agents.local E2E_ADMIN_PASSWORD=<password>
export AGENTS_LOCAL_DOCKER=1   # lets the tests read the databases of the stack on this machine
npx playwright test --trace off --workers 1 --project=agent-epics-agents-local AXI-3008/
```

One worker only: two tests take a right from the workspace role "Approver" for a moment and give it back.
Each test makes the study it works on and removes it. Proposals and their record cannot be removed, by
design (NFR1); those of a removed study are visible to nobody. AXI-3110 works on the seeded study, whose
published analysis it exports, and puts its description back. It needs `pdftotext` and `unzip`.
Without the password, `AGENTS_LOCAL_DOCKER` or these tools, tests are skipped, and a skip is not a pass.
Do not commit `test-results/`: a failure report may hold a sign-in token.

## Scenarios

| Story | ACs | What is shown | Spec | Result on 2026-12-24 |
|---|---|---|---|---|
| AXI-3089 | FR1, FR2, FR4, FR5, FR14, AC3, EC1, EC3, NFR1 | What a proposal holds; both versions after an edit; a rejection with its reason; two approvals at once; who sees it; the database refuses to rewrite it | AXI-3089-proposals | passed |
| AXI-3094 | FR6, FR7, AC2, AC10, AC11, EC2 | Stale, still open, expired, and failed on a cancelled run. The time that ran out is a copy of a proposal written with SQL | AXI-3094-validity | passed |
| AXI-3094 | EC4 | The study is deleted before the approval | AXI-3094-validity | **failed**: nothing can be approved, but the proposal is not marked stale (product fault) |
| AXI-3100 | FR3, FR5, FR16, FR17, NFR4, AC1, AC7, AC9 | Applied once; refused without the right and applied by who has it; unchanged; the run is told; an unknown outcome is settled | AXI-3100-application | passed |
| AXI-3104 | FR8, NFR1, AC1 | The provenance records of actions, proposal, decision and change, and what they link; read with SQL | AXI-3104-provenance | passed |
| AXI-3108 | FR9, NFR3, AC4 | The mark on the pages of a study and of its protocol, with icon and words, before and after a person edits | AXI-3108-origin-mark | passed |
| AXI-3110 | FR10, AC4 | The mark in the sponsor preview and PDF, and in the audit report (manifest, Markdown, PDF) | AXI-3110-exports | passed |
| AXI-3112 | FR2, FR4, FR5, FR17, FR18, AC3, AC12, EC1, NFR2 | The review page: difference, edit, refusal beside the field, rejection, settling, reach. For NFR2 the browser gets 1 MB in place of the real texts | AXI-3112-review | passed |
| AXI-3114 | FR11, FR12, FR14, AC5 | Filters; a decision in the inbox; a batch of three, one of them stale; two kinds refused | AXI-3114-inbox | passed |
| AXI-3116 | FR13, AC6 | Every entry in order, step by step; a rejection with its reason; the administrator and who is refused | AXI-3116-replay | passed |

## Not shown

- FR15 (AXI-3108, AXI-3112, AXI-3114, AXI-3116): the front end of this stack is built without behaviour
  tracking, so it sends no event.
- FR6: the timer that writes down an expiry (AXI-3094) runs every ten minutes; only the state it leads to is shown.
- FR8 (AXI-3104): no public route lists these provenance records; the replay only says that they agree.
- FR9 (AXI-3108): the marks of the kinds other than study and study protocol.
- FR10 (AXI-3110): the client report, because the stack holds no rule run.
- FR17 (AXI-3100): naming the entity that a lost change created.
