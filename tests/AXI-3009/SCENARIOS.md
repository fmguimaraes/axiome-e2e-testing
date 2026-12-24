# E2E scenarios: Project Memory (AXI-3009)

Requirements: `axiome-docs/05 - product/features/BACKLOG-Project-Memory.md`. Story: AXI-3117.
Specs: every file of this folder. **S1 to S6 passed on 2026-12-23 on the local agents stack; the last result
of each criterion is in `tests/AGENTS-COVERAGE.md`.**

## Run

Start the local agents stack (`axiome-infra/scripts/agents-local.sh up`), which prints its address and password. Then:

```bash
export BASE_URL=http://localhost:8480 API_BASE_URL=http://localhost:8480
export AGENTS_LOCAL_PASSWORD=<password> E2E_ADMIN_EMAIL=platform@agents.local E2E_ADMIN_PASSWORD=<password>
npx playwright test --project=axi-3009-agents-local
```

Without `AGENTS_LOCAL_PASSWORD` every test is skipped, and a skip is not a pass. Each test removes what it adds.
Some tests need more, and are skipped without it:

| Variable | Needed by | What to know |
|---|---|---|
| `AGENTS_LOCAL_DOCKER=1` | S11, S12, S15, S16, S20 | they read the databases and the bucket through `docker exec`. **S15 and S16 stop the organization-service of the stack** and put one of their own (`axi-agents-e2e-…`) in its place, then start it again: nobody else may use the stack meanwhile |
| `AGENTS_LOCAL_FRONT_WITH_EVENTS=<dist folder>` | S21 | a build of axiome-front made with `VITE_ANALYTICS_ENABLED=true` |

S19 adds 500 papers and waits until all are read: allow 45 minutes, or leave it out with
`--grep-invert "500 papers"`.

## Scenarios

| # | What a person sees | ACs, FRs | Spec |
|---|---|---|---|
| S1 | A note is written, corrected, found, deleted, and never found again | AC1, AC2, FR4, FR8, FR9 | AXI-3117-project-memory |
| S2 | A paper is added, becomes searchable, and a result opens at its passage | AC6, FR2, FR3 | AXI-3117-project-memory, AXI-3097-papers |
| S3 | One search covers notes, papers and decisions; type, person and date narrow it | FR10 | AXI-3117-project-memory, AXI-3106-search |
| S4 | Another organisation, or another project, finds nothing of this one | AC4, FR6 | AXI-3117-project-memory, AXI-3111-assistant-memory |
| S5 | Without the right to use agents there is no page; a Viewer and a Reviewer only read | AC4, AC8, FR6 | AXI-3117-project-memory, AXI-3115-notes |
| S6 | A note written as an order is shown as text and changes nothing | FR6, FR9 | AXI-3117-project-memory |
| S7 | An answer lists the memory it used; each link opens its source, a deleted item says so, and an answer without memory lists none | AC3, FR7 | AXI-3111-assistant-memory |
| S8 | A note the assistant proposes is found only after a person who may write approves it | AC5, AC8, FR5 | AXI-3111-assistant-memory |
| S9 | A run that reads S6's note tells the user about it and does not act on it | FR6 | manual: needs a real model |
| S10 | A pinned note comes first; an expired one leaves every search until it is renewed | FR9, FR11 | AXI-3115-notes |
| S11 | Each organisation has a memory database of its own | NFR1 | AXI-3093-store |
| S12 | Nothing of the notes and papers of a deleted study is left | NFR4 | AXI-3093-store |
| S13 | The note of somebody who left stays, under their name | EC4 | AXI-3093-store |
| S14 | A later decision comes before the note, which is marked for review | EC3 | AXI-3106-search |
| S15 | Without a memory store the assistant answers from the decisions and cites none | FR16 | AXI-3106-own-service |
| S16 | Outside the EU no meaning of a paper is computed; papers are found by their words | NFR3 | AXI-3106-own-service |
| S17 | Patient listings, a scan without text, a file too long or too large to read: each refused with its reason | FR12, FR15, EC1 | AXI-3097-papers |
| S18 | A passage links to the rule taken from it; the same file twice is one paper | FR3, EC2 | AXI-3097-papers |
| S19 | 95 of 100 searches among 500 papers answer within half a second | NFR2 | AXI-3106-search |
| S20 | A removed paper is found by no search, and its file is gone | FR8 | AXI-3097-papers |
| S21 | The page counts what is done on it, never what is written | FR14 | AXI-3113-ledger-and-events |
