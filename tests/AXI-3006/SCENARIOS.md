# E2E scenarios: Agent Service Foundation (AXI-3006)

Requirements: `axiome-docs/05 - product/features/BACKLOG-Agent-Service-Foundation.md`. Story: AXI-3105.
Items: SI-081, SI-010. The model is the demo model of the local stack: a script, nothing is paid.

## Run

Start the local agents stack (`axiome-infra/scripts/agents-local.sh up`), which prints its password. Then:

```bash
export BASE_URL=http://localhost:8480 API_BASE_URL=http://localhost:8480
export AGENTS_LOCAL_PASSWORD=<password> E2E_ADMIN_EMAIL=platform@agents.local E2E_ADMIN_PASSWORD=<password>
export AGENTS_LOCAL_DOCKER=1   # lets AC6, AC7 and NFR4 stop and start the agent service on this machine
npx playwright test --trace off --workers 1 --project=axi-3006-agents-local
```

One worker only: the tests turn agents off and stop the service. Without the password, or without
`AGENTS_LOCAL_DOCKER` for the three that need it, tests are skipped, and a skip is not a pass.
Do not commit `test-results/`: a failure report may hold a sign-in token.

## Scenarios

| AC | What is shown | Spec | Result on 2026-12-23 |
|---|---|---|---|
| AC1, NFR5 | Another organisation reads, steers, approves and starts nothing, by address or by borrowed headers; a member without the right neither | isolation, foundation | passed |
| AC2 | Pause, resume and cancel from the page of a run, and in its log | foundation | passed |
| AC3 | Each model call with model, prompt version, tokens and cost | foundation | passed; the demo model has no price, so the cost is a dash |
| AC4 | Agents off: a new run is refused, one in progress stops within 10 seconds | foundation | passed |
| AC5 | A run at its token cap pauses and says why | foundation | **skipped**: the demo model uses no tokens |
| AC6 | The service is killed twice: the approved change is made once | foundation | passed |
| AC7, NFR4 | Service stopped: every project page opens, a change is saved, a report is verified; afterwards the assistant answers again | outage | passed |
| AC8 | An order in the question proposes and changes nothing | foundation | passed, **in part**: a script cannot be misled, so a real model has to be tried by hand |
| NFR2 | First event in the browser, 40 runs | first-event | passed: median 150 ms, p95 190 ms, longest 208 ms, on one machine without network distance |

**AC7, "the platform E2E suite passes unchanged".** The full suite needs the fixtures of the shared stack and
was not run. The 26 projects that sign in by themselves were run twice, with the service up and stopped: 264
tests, the same result for each one (65 passed, 50 failed, 149 skipped or not run). The 50 failures come from accounts
and addresses this stack does not have, or from harnesses older than `main`, and are the same in both runs.
