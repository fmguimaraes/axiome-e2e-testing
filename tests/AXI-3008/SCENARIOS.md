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
export AGENTS_LOCAL_FRONT_WITH_EVENTS=<dist>   # axiome-front built with VITE_ANALYTICS_ENABLED=true, for AXI-3112-events
# export AGENTS_LOCAL_SLOW=1   # adds AXI-3094-timer, which waits for the ten-minute timer of the platform
npx playwright test --trace off --workers 1 --project=agent-epics-agents-local AXI-3008/
```

One worker only: two tests take a right from the workspace role "Approver" for a moment and give it back.
Each test makes the study it works on and removes it. Proposals and their record cannot be removed, by
design (NFR1); those of a removed study are listed for nobody. AXI-3110 works on the seeded study, whose
published analysis it exports, and puts its description back. It needs `pdftotext` and `unzip`.
AXI-3110-section-draft adds one approved draft to the report of the seeded study at each run: a draft cannot be
deleted. A study whose plan is final cannot be deleted either, and is archived. AXI-3108-marks-on-pages and
AXI-3114-batch-reach use the shared dictionary of the organisation. The aliases one test changes are put back; the
variable "pain_level" stays.
Without the password, one of these settings or these tools, tests are skipped, and a skip is not a pass.
Do not commit `test-results/`: a failure report may hold a sign-in token.

## Scenarios

| Story | ACs | What is shown | Spec | Result on 2026-12-24 |
|---|---|---|---|---|
| AXI-3089 | FR1, FR2, FR4, FR5, FR14, AC3, EC1, EC3, NFR1 | What a proposal holds; both versions after an edit; a rejection with its reason; two approvals at once; who sees it; the database refuses to rewrite it | AXI-3089-proposals | passed |
| AXI-3089, AXI-3114 | FR14 | A deleted study: its proposals open for who could see the study and for nobody else, and neither the list nor the inbox shows them | AXI-3089-proposals, AXI-3114-inbox | written, not run yet |
| AXI-3094 | FR6, FR7, AC2, AC10, AC11, EC2 | Stale, still open, expired, and failed on a cancelled run. The time that ran out is a copy of a proposal written with SQL | AXI-3094-validity | passed |
| AXI-3094 | EC4 | The study is deleted before the approval | AXI-3094-validity | **failed**: nothing can be approved, but the proposal is not marked stale (product fault) |
| AXI-3094 | FR6, EC2 | The timer of the platform itself writes down what expired, and what was approved and not applied in time, and tells the run; what is still in time is left alone. Up to 12 minutes, only with `AGENTS_LOCAL_SLOW=1`. The times are written with SQL | AXI-3094-timer | written, not run yet |
| AXI-3100 | FR3, FR5, FR16, FR17, NFR4, AC1, AC7, AC9 | Applied once; refused without the right and applied by who has it; unchanged; the run is told; an unknown outcome is settled | AXI-3100-application | passed |
| AXI-3100, AXI-3112 | FR17, FR9 | A person names on the page what a lost change created: the entity of another study is refused, the right one is recorded and carries the mark | AXI-3100-lost-creation | written, not run yet |
| AXI-3104 | FR8, NFR1, AC1 | The provenance records of actions, proposal, decision and change, and what they link; read with SQL | AXI-3104-provenance | passed |
| AXI-3108 | FR9, NFR3, AC4 | The mark on the pages of a study and of its protocol, with icon and words, before and after a person edits | AXI-3108-origin-mark | passed |
| AXI-3108 | FR9, NFR3, AC4 | The mark on the pages of a dataset, a semantic profile, a plan with its questions, a version of the plan, and an analysis; none on what a person made | AXI-3108-marks-on-pages | written, not run yet |
| AXI-3108 | FR9, AC4 | The mark on the card of a memory note that the assistant proposed and a person approved | AXI-3009/AXI-3111-assistant-memory | written, not run yet |
| AXI-3100 | FR17 | An analysis of a person, in the same study, is refused as what a lost launch created; the outcome stays unknown and nothing is marked | AXI-3100-lost-creation | written, not run yet |
| AXI-3108, AXI-3110 | FR9, FR10, AC4 | A drafted section: the mark on its page, and the run and the approver in the plain export and in the header of the Word file; nothing is stored after a rejection | AXI-3110-section-draft | written, not run yet |
| AXI-3110 | FR10, AC4 | The mark in the sponsor preview and PDF, and in the audit report (manifest, Markdown, PDF) | AXI-3110-exports | passed |
| AXI-3110 | FR10, AC4 | The export of a view (JSON, PDF), the package (manifest, PDF) and the publication (preview, PDF): before the approval, after it, and after a person edited | AXI-3110-study-exports | written, not run yet |
| AXI-3110 | FR10 | The client report of a run (Markdown, PDF): the mark of the study, and nothing of a rejected proposal | AXI-3110-study-exports | written, not run yet |
| AXI-3112 | FR2, FR4, FR5, FR17, FR18, AC3, AC12, EC1, NFR2 | The review page: difference, edit, refusal beside the field, rejection, settling, reach. For NFR2 the browser gets 1 MB in place of the real texts | AXI-3112-review | passed |
| AXI-3108, AXI-3112, AXI-3114, AXI-3116 | FR15 | The events of the mark, the review, the inbox, a batch and the replay, with identifiers and without the text or the reason | AXI-3112-events | written, not run yet |
| AXI-3114 | FR11, FR12, FR14, AC5 | Filters; a decision in the inbox; a batch of three, one of them stale; two kinds refused | AXI-3114-inbox | passed |
| AXI-3114 | FR12, APR-4 | A batch of two changes of a shared dictionary: each says how many other projects it reaches. It is read, not approved | AXI-3114-batch-reach | written, not run yet |
| AXI-3116 | FR13, AC6 | Every entry in order, step by step; a rejection with its reason; the administrator and who is refused | AXI-3116-replay | passed |

## Not shown

- FR8 (AXI-3104): no public route lists these provenance records; the replay only says that they agree.
- FR10 (AXI-3110): the mark of the analysis itself in the client report. The report is written when the run ends, which
  may be before or after the mark of the analysis; the test therefore marks the study before the run starts.
- FR15 (AXI-3116): the event of an administrator who replays the run of another person. The gateway refuses the role
  "admin" in an event until the correction of AXI-3032 is in the build.
- Found on the way, not a fault of this epic: the export of a view as JSON holds an empty `spec` and an empty `provenance`
  (`exports.service.ts`, `generateFileContent`: the list of keys given to `JSON.stringify` also filters the inner objects;
  so since AXI-549). The mark itself is in it. A repair changes the checksum of what was exported before, so it needs a
  story of its own.
