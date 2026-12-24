# E2E scenarios: Platform Tool Registry (AXI-3007)

Requirements: `axiome-docs/05 - product/features/BACKLOG-Platform-Tool-Registry.md`.
Items: SI-083, SI-002, SI-010, SI-030, SI-031. The model is the demo model of the local stack: a script, nothing is paid.

## Run

As in `tests/AXI-3006/SCENARIOS.md` (local agents stack, its password in the environment, one worker), with
`--project=agent-epics-agents-local AXI-3007`. `AGENTS_LOCAL_DOCKER=1` lets AXI-3036, AXI-3038 and one test of AXI-3049 read files
of the running containers, and run the commands of the tool registry on a copy, in a container of their own that is removed.
Without it they are skipped, and a skip is not a pass.

**AXI-3040-page-reach stops the agent service of the stack.** Every skill in use may leave the page, so a service of our own
(`axi-agents-e2e-…`, same image and settings, one more skill) takes its place, and that of the stack is started again at the end:
nobody else may use the stack meanwhile. It needs an image that knows the phrase `rehearse other studies`.
The two last tests of AXI-3036 run the commands of the CI on the source of axiome-back, which must have its packages
installed. They look for it beside this repository; `AXIOME_BACK_DIR` names another place.

## Scenarios

| Story | ACs | What is shown | Spec | Result on 2026-12-24 |
|---|---|---|---|---|
| AXI-3036 | FR2, AC7 | The running gateway serves every operation the tools were generated from; its answers fit the definition of each read tool; an undescribed field is refused | AXI-3036 | passed twice |
| AXI-3036, AXI-3038 | FR2, S1, S2 | The committed definition is what the source gives, and the tools were made from it; a field added to a copy of the source is refused by the comparison of each CI | AXI-3036 | passed |
| AXI-3038 | FR1–FR4, NFR2, NFR4, EC1, AC3, AC4 | The served catalogue is the one its manifests give, with nothing that signs, publishes, deletes or manages people; the build refuses a tool without a tier, with a wrong schema, with internal words or that deletes; a changed operation raises the version and shows in the difference; one more manifest is one more tool | AXI-3038 | passed twice |
| AXI-3040 | FR7, FR8, FR12, FR15, AC1 | One record for each call, without content; a tool taken away during a run is refused before a request; wrong inputs are refused with their reason; Ask and Show me change nothing | AXI-3040 | passed twice, **in part** |
| AXI-3040, AXI-3044 | NFR1, EC3, FR10 | A skill that keeps to the page reads no other study and gets no tool the page does not name; one that may leave it does; the checks take less than 50 ms | AXI-3040-page-reach | passed |
| AXI-3042 | FR5, FR6, AC2 | A proposal with before and after, nothing saved until a person approves, nothing after a rejection, in the API and in the browser; the build refuses a write tool without a dry-run | AXI-3042, AXI-3038 | passed twice |
| AXI-3044 | FR7, FR10, FR11, EC2 | A tool taken from a role leaves the runs of its people, not those of another organisation, and comes back; a page does not bring it back, and an accepted plan that needs it ends as refused; nobody sets a tier | AXI-3044, AXI-3040, AXI-3052 | passed twice, **in part** |
| AXI-3046 | FR9, NFR2, AC5 | Seven kinds of page send what they are about, by identifier; the selection follows; an unknown kind of page works; anything but identifiers is refused | AXI-3046 | passed twice, **in part** |
| AXI-3049 | FR1, FR3 | Runs read the eight entity families; another organisation gets nothing from any read tool; what its user can no longer open, a run cannot either | AXI-3049, AXI-3036 | passed twice, **in part** |
| AXI-3052 | FR11, FR13, NFR3, AC6 | Every tool with version, tier, roles and skills, and filters; take away and give back; the export; no page without the right | AXI-3052 | passed twice, **in part** |

## Not shown here

- AXI-3046: the page of a result, because a fresh stack has no finished analysis run.
- AXI-3049: `results.get`, `results.list_chart_evidence` and `studies.get_plan_draft` have nothing to read on a fresh stack.
