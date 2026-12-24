# E2E scenarios: Agent Skills and Role Packs (AXI-3011)

Requirements: `axiome-docs/05 - product/features/BACKLOG-Agent-Skills-And-Role-Packs.md`.
Stories: AXI-3028, AXI-3030, AXI-3031, AXI-3032, AXI-3033, AXI-3034, AXI-3037. AXI-3035 is postponed.
Items: SI-085, SI-081, SI-083, SI-086, SI-089, SI-010, SI-011, SI-031. The model is the demo model of the local stack: a script, nothing is paid.

## Run

Start the local agents stack (`axiome-infra/scripts/agents-local.sh up`), which prints its password. Then:

```bash
export BASE_URL=http://localhost:8480 API_BASE_URL=http://localhost:8480
export AGENTS_LOCAL_PASSWORD=<password> E2E_ADMIN_EMAIL=platform@agents.local E2E_ADMIN_PASSWORD=<password>
export AGENTS_LOCAL_DOCKER=1   # lets AXI-3031 start containers of its own
npx playwright test --trace off --workers 1 --project=agent-epics-agents-local AXI-3011
```

One worker only: the tests change the role packs of the organisation, and put them back. The writer in these
tests has an account and a role made for the test and removed after it.

A skill is a file of the service, changed by its command and offered after a restart: no address does it. So
`AXI-3031-skill-lifecycle` runs the image of the stack in containers of its own (another network, another
database, a copy of the skill files) and never touches the stack. Its scorecards are invented by
`harness/scorecards.py`: they show the gate, not the quality of a skill.

## Scenarios

| Story | ACs and FRs | What is shown | Spec | Result on 2026-12-24 |
|---|---|---|---|---|
| AXI-3028 | FR1, FR4 | A skill with all it declares; each version by its number; the export; no address changes a skill; an unknown skill starts nothing | skill-api | passed |
| AXI-3028 | FR1, FR4, FR12, FR16, AC4, AC8 | Incomplete manifests are refused by field; a published version cannot change; a draft is in no list; a new file is offered after a restart; a retired one is offered to nobody and stays readable | skill-lifecycle | passed |
| AXI-3030 | FR6 (system part) | Two organisations are offered the same system skills, read only; no scope but system is accepted | skill-api, skill-lifecycle | passed. The workspace part (AC6, EC3) is not built |
| AXI-3031 | FR3, EC2, AC2 | No suite, a low score, a recorded run or another skill's scorecard publish nothing; a passing one does and is linked; a changed tool asks for another evaluation; production refuses to offer unevaluated skills | skill-lifecycle | passed, with invented scorecards |
| AXI-3028, 3034 | FR16 | Staging and production stop with the reason when they are set to offer skills nobody evaluated. Without the setting they start, list the evaluated skill alone and refuse to run another | skill-lifecycle | written, not run yet as a test; its steps were tried by hand and hold |
| AXI-3032 | FR8, AC4 | A pack given to a role on the page, turned off and on with its roles kept, the pack for everyone, unknown packs and roles, a person who does not administer, a role deleted while a pack has it | role-packs | passed, but for one: **failed** |
| AXI-3033 | FR2, FR5, FR14, EC1, AC1 (restriction) | Only the tools of the skill are used; skill and version on the run and in its log; a tool taken away; the stop at a question and at a step to confirm; missing inputs; a pack turned off during a run | skill-runs, skill-lifecycle | passed |
| AXI-3033 | FR2, AC1 | The model asks for a tool that the role may use and the skill does not have: refused with `tool_not_offered`, never called, and the answer says so | skill-runs | written, not run yet |
| AXI-3034 | FR9, FR10, FR12, EC1 | The picker, a skill that is closed with its reason, a run with the chosen skill, the page of a skill and its versions, a past run whose skill is no longer offered, the drawer pushing the application left | skill-picker | passed |
| AXI-3032 | FR15 | Saving roles, turning a pack off and on: one event each, with the number of roles and never which | role-packs | written, not run yet |
| AXI-3034 | FR15 | Opening the picker, choosing, running and reading a skill: one event each, with id, version, scope and counts, and no word of the request | skill-picker | written, not run yet |
| AXI-3037 | FR13, AC5 | The three skills run from the drawer, with the counts of the platform's own verification; their texts in English and French | medical-writer | passed, but for one: **failed** |

Two tests failed in the last recorded run because of the product. It is corrected since; run them again before you
change their result:

- `AXI-3032: a pack can still be turned off after one of its roles was deleted`: the pack kept the deleted
  role, and the gateway then refused each change of the pack that sent it back, "Turn off" included.
- `AXI-3037 AXI-3034: in French, the drawer names the skill a request used in French`: the drawer made the
  name from the identifier of the skill and not from its title.

The two tests of FR15 need the application built with `VITE_ANALYTICS_ENABLED=true`: set
`AGENTS_LOCAL_FRONT_WITH_EVENTS` to its `dist` folder. Without it, they are skipped.

Not shown: the quality of the answers (the demo model is a script).
