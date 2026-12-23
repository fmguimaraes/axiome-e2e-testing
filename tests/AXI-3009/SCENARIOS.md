# E2E scenarios: Project Memory (AXI-3009)

Requirements: `axiome-docs/05 - product/features/BACKLOG-Project-Memory.md`. Story: AXI-3117.
Spec: `AXI-3117-project-memory.spec.ts`. **S1 to S6 passed on 2026-12-23 on the local agents stack.**

## Run

Start the local agents stack (`axiome-infra/scripts/agents-local.sh up`), which prints its address and password. Then:

```bash
export BASE_URL=http://localhost:8480 API_BASE_URL=http://localhost:8480
export AGENTS_LOCAL_PASSWORD=<password> E2E_ADMIN_EMAIL=platform@agents.local E2E_ADMIN_PASSWORD=<password>
npx playwright test --project=axi-3009-agents-local
```

Without `AGENTS_LOCAL_PASSWORD` every test is skipped, and a skip is not a pass. Each test removes what it adds.

## Scenarios

| # | What a person sees | ACs, FRs | Items | Automation |
|---|---|---|---|---|
| S1 | A note is written, corrected, found, deleted, and never found again | AC1, AC2, FR9 | SI-084, SI-089 | playwright |
| S2 | A paper is added, becomes searchable, and a result opens at its passage | AC6, FR2, FR3 | SI-084, SI-089 | playwright |
| S3 | One search covers notes and papers; type and date narrow it | FR10 | SI-084, SI-089 | playwright |
| S4 | Another organisation finds nothing of this project | AC4, FR6 | SI-084 | playwright |
| S5 | Without the right to use agents there is no page | AC4, FR6 | SI-089 | playwright |
| S6 | A note written as an order is shown as text and changes nothing | FR6, FR9 | SI-084, SI-089 | playwright |
| S7 | An answer lists the memory it used; each link opens its source, and a deleted item says so | AC3, FR7 | SI-084, SI-089 | manual: the demo model of the local stack does not search memory |
| S8 | A note the assistant proposes is found only after a person approves it | AC5, FR5 | SI-084, SI-092 | manual: the demo model proposes no note |
| S9 | A run that reads S6's note tells the user about it and does not act on it | FR6 | SI-084 | manual: needs a real model |

S7 to S9 can be automated once the demo model reads memory and proposes a note. Until then their server and
screen halves are held by unit and live-database tests (`UT-MEMORY-3109-*`, `UT-MEMORY-3111-*`,
`UT-MEMORY-3117-*`, `UT-AG-TOOLS-102` to `108`, `UT-FE-ASSIST-605` to `607`).
