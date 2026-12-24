# E2E scenarios: Platform Tool Registry (AXI-3007)

Requirements: `axiome-docs/05 - product/features/BACKLOG-Platform-Tool-Registry.md`.
Items: SI-083, SI-002, SI-010, SI-030, SI-031. The model is the demo model of the local stack: a script, nothing is paid.

## Run

As in `tests/AXI-3006/SCENARIOS.md` (local agents stack, its password in the environment, one worker), with
`--project=agent-epics-agents-local AXI-3007`. `AGENTS_LOCAL_DOCKER=1` lets AXI-3036, AXI-3038 and one test of AXI-3049 read files
of the running containers, and run the commands of the tool registry on a copy, in a container of their own that is removed.
Without it they are skipped, and a skip is not a pass. No test stops a container of the stack.

## Scenarios

| Story | ACs | What is shown | Spec | Result on 2026-12-24 |
|---|---|---|---|---|
| AXI-3036 | FR2, AC7 | The running gateway serves every operation the tools were generated from; its answers fit the definition of each read tool; an undescribed field is refused | AXI-3036 | passed twice |
| AXI-3038 | FR1–FR4, NFR2, NFR4, EC1, AC3, AC4 | The served catalogue is the one its manifests give, with nothing that signs, publishes, deletes or manages people; the build refuses a tool without a tier, with a wrong schema, with internal words or that deletes; a changed operation raises the version and shows in the difference; one more manifest is one more tool | AXI-3038 | passed twice |
| AXI-3040 | FR7, FR8, FR12, FR15, AC1 | One record for each call, without content; a tool taken away during a run is refused before a request; wrong inputs are refused with their reason; Ask and Show me change nothing | AXI-3040 | passed twice, **in part** |
| AXI-3042 | FR5, FR6, AC2 | A proposal with before and after, nothing saved until a person approves, nothing after a rejection, in the API and in the browser; the build refuses a write tool without a dry-run | AXI-3042, AXI-3038 | passed twice |
| AXI-3044 | FR7, FR10, FR11, EC2 | A tool taken from a role leaves the runs of its people, not those of another organisation, and comes back; a page or an accepted plan does not bring it back; nobody sets a tier | AXI-3044, AXI-3040, AXI-3052 | passed twice, **in part** |
| AXI-3046 | FR9, NFR2, AC5 | Seven kinds of page send what they are about, by identifier; the selection follows; an unknown kind of page works; anything but identifiers is refused | AXI-3046 | passed twice, **in part** |
| AXI-3049 | FR1, FR3 | Runs read the eight entity families; another organisation gets nothing from any read tool; what its user can no longer open, a run cannot either | AXI-3049, AXI-3036 | passed twice, **in part** |
| AXI-3052 | FR11, FR13, NFR3, AC6 | Every tool with version, tier, roles and skills, and filters; take away and give back; the export; no page without the right | AXI-3052 | passed twice, **in part** |

## Not shown here

- AXI-3036: the drift check of the committed definition is a CI job of `axiome-back`.
- AXI-3040: NFR1 (the log has the time of a whole call, not of the checks); EC3 (every skill in use may leave the page);
  FR16 and AC8 (they need a model that misquotes a shortened list). A script asks for no unknown tool, so only a
  tool taken away in the middle of a run is refused at the call.
- AXI-3044: FR10, the narrowing to the tools of the page, for the same reason as EC3.
- AXI-3046: the page of a result, because a fresh stack has no finished analysis run.
- AXI-3049: `results.get`, `results.list_chart_evidence` and `studies.get_plan_draft` have nothing to read on a fresh stack.
- AXI-3052: FR14. The local stack is built with behaviour tracking off, so no event leaves the browser.
