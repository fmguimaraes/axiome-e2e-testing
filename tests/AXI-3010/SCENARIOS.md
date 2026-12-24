# E2E scenarios: Assistant Drawer (AXI-3010)

Requirements: `axiome-docs/05 - product/features/BACKLOG-Assistant-Drawer.md`. Stories: AXI-3039, 3041, 3043,
3045, 3047, 3050, 3053, 3058. Items: SI-089, SI-030, SI-037, SI-038. The model is the demo model of the local
stack: a script, nothing is paid.

## Run

As in [`tests/AXI-3006/SCENARIOS.md`](../AXI-3006/SCENARIOS.md), with `--project agent-epics-agents-local` and
`AXI-3010/<file>`. One worker: some tests turn agents off, lower a token limit or take a right from the workspace
role Approver for a moment. They put it back.

- `AXI-3010-events` needs the application built with `VITE_ANALYTICS_ENABLED=true`: set
  `AGENTS_LOCAL_FRONT_WITH_EVENTS` to its `dist` folder. Without it, these tests are skipped.
- `AXI-3050-help-link` needs `AGENTS_LOCAL_DOCKER=1`: it stops the agent service of the stack and puts its own, with one
  more skill, in its place, then starts that of the stack again. Nobody else may use the stack meanwhile.
- The expired proposal needs `AGENTS_LOCAL_DOCKER=1`: it is written into the database of the stack.

Each file makes a person and a project of its own, and removes them. After each test the open requests of that person
are ended, so that a test that fails does not close the drawer to the next one. A project that still holds an undecided or
applied proposal cannot be deleted: it is archived.

## Scenarios

| Story | ACs | What is shown | Spec | Result on 2026-12-24 |
|---|---|---|---|---|
| AXI-3039 | AC1, FR1, FR2, FR17, NFR2, NFR4 | Eight pages: header, menu, page and footer end where the drawer begins. At 1280 px the page beside it is searched and followed | AXI-3039-shell | passed |
| AXI-3039 | NFR1 | Six openings, the first with its own code, each under 300 ms | AXI-3039-shell | passed, on one machine without network distance |
| AXI-3039 | AC9, NFR2, FR17 | Keyboard alone: open, stay inside, close and return, ask. Contrast of every text in the drawer, light and dark | AXI-3039-shell | passed; contrast is computed in the page, no full audit |
| AXI-3039 | FR1, EC4 | No right: no button, no shortcut. Agents turned off: it closes with its reason | AXI-3039-shell | passed |
| AXI-3039 | NFR3 | Every element of the drawer, with the list of skills open and with a proposal open: no shadow, the accent colour on the marks of the assistant alone, headings, labels and buttons in sentence case | AXI-3039-shell | written, not run yet |
| AXI-3041 | AC2, FR3, FR4 | The saved run holds what the chips showed: with and without the project, put back, mentioned. The project of another company is not offered | AXI-3041-context | passed |
| AXI-3041 | FR4 | Five kinds are offered and sent by their own id: dataset, analysis, report (the published version of a signed analysis), template, project. An unsigned analysis is offered as no report. Not offered by the product: study plans and documents | AXI-3041-context | written, not run yet |
| AXI-3041 | FR4 | A project named with brackets, a line break and more than 80 characters is written into the message as one clean line, and sent by its id | AXI-3041-context | written, not run yet |
| AXI-3041 | EC5, EC9 | A deleted entity is marked and left out, the other one is sent. A page that declares nothing gives the page alone | AXI-3041-context | passed |
| AXI-3041, 3045 | AC10, FR22 | Another workspace empties the message. A run is followed in its own, whatever another tab opens | AXI-3041-context | passed |
| AXI-3041 | FR22 | The workspace changes while the drawer still reads what it sends: nothing is sent, and the drawer says so. The message box is empty by then, so its words have to be typed again | AXI-3041-context | written, not run yet |
| AXI-3041, 3045 | FR22 | Another tab opens another workspace while a plan waits: Start works in the workspace of the run. Asked for from another workspace, the server refuses, the drawer says to switch, and the plan still waits. The product never asks so: the test changes the header of the request | AXI-3041-context | written, not run yet |
| AXI-3043 | FR9 | The control is highlighted, scrolled back into view and usable, from page to page, until Escape | AXI-3043-spotlight | passed |
| AXI-3043 | EC1, EC2, EC9 | A control folded away, then unfolded; a control of another page: named in words | AXI-3043-spotlight | passed |
| AXI-3043 | EC9 | On the list of proposals, a page that declares nothing about itself: no highlight, and the place of the control in words | AXI-3043-spotlight, AXI-3050-help-link | written, not run yet |
| AXI-3043, 3050 | AC5, FR9 | Two steps in a row with the same control both highlight it | AXI-3043-spotlight | **failed**: the second is said to be highlighted, and is not |
| AXI-3045 | FR5, FR18 | Mode and skill of the saved run are those that were picked | AXI-3045-modes | passed |
| AXI-3045 | AC4, FR6 | Plan with steps, tiers, values and cost. Nothing is proposed or changed before Start, nor after a cancel | AXI-3045-modes | passed |
| AXI-3045 | FR5, Q2 | The server lets an Investigator ask, and nothing else | AXI-3045-modes | passed |
| AXI-3045 | FR1, FR5, Q2 | An Investigator who may use agents has the drawer, with Ask alone | AXI-3045-modes | **failed**: he has no button |
| AXI-3047 | FR7, FR8, FR12 | Steps appear during the run, in words, without a confidence. Pause, resume, cancel | AXI-3047-timeline | passed |
| AXI-3047 | AC7, FR16, EC6 | A cancelled run lists what was changed and what was not. A pause and a stop say their reason | AXI-3047-timeline | passed; an expired session is not shown: a token lives longer than a test, and UT-FE-ASSIST-232 covers its words |
| AXI-3047 | EC6 | The monthly limit pauses a run with its reason, refuses Resume while it holds, and lets it end once raised. A run over its own limit says so and has Cancel alone | AXI-3047-timeline | written, not run yet |
| AXI-3047 | AC7, FR16 | A person loses a right half-way: the run fails, says why, and lists two changes made and one that was not | AXI-3047-timeline | written, not run yet |
| AXI-3047 | AC6, EC1, EC3, EC8 | A change of page, a second tab, and a stream cut twice: the same steps, none missed, none twice | AXI-3047-timeline | passed |
| AXI-3047, 3043 | AC5, FR9 | A change of Do it highlights its control when it is proposed, and again when it is made | AXI-3047-timeline | written, not run yet. The test before it **failed**; the product is corrected since and the test was rewritten |
| AXI-3050 | AC3, FR10 | The same change is proposed in Do it, and neither proposed nor made in Show me | AXI-3050-show-me | passed; a script is not misled, so a real model has to be tried by hand |
| AXI-3050 | FR10 | A step is ticked once its user has done it, never by the end of the run | AXI-3050-show-me | passed |
| AXI-3050 | FR20 | The step of the one control with an article, the table of the rules, links to it, and the article opens in a tab of its own. A step without an article has no link. No shipped skill points to that table, so the test publishes one | AXI-3050-help-link | written, not run yet |
| AXI-3053 | FR11, FR19 | Approve, edit then approve, reject with a reason; the inbox with this request alone | AXI-3053-approvals | passed |
| AXI-3053 | EC7 | A proposal out of date says so and cannot be approved | AXI-3053-approvals | passed |
| AXI-3053 | EC7 | An expired proposal says so on its own page and has no Approve; one that still has time has it. The card in the drawer is not shown expired: it takes seven days, and the test ages a copy | AXI-3053-approvals | written, not run yet |
| AXI-3058 | FR13 | Sources of an answer, and the page one opens | AXI-3058-history | passed |
| AXI-3058 | FR13 | A note of the project is cited by an answer that rests on it, and the source opens that note | AXI-3058-history | written, not run yet |
| AXI-3058 | FR14 | Past requests per project; one opens again with its steps and answer | AXI-3058-history | passed |
| all | AC8, FR15 | Shell, context, plan, steps, decision, guide, highlight, answer and history in French | AXI-3010-french | passed |
| AXI-3045 | AC8, FR15 | The skill of a run is named in French | AXI-3010-french | **failed**: "Assemble report", made from its identifier |
| AXI-3039, 3041, 3045, 3047, 3050, 3053, 3058 | FR21 | Each event once, with exactly its properties, and no word, name or address of a person | AXI-3010-events | written, not run yet |

## Known failures

The rows marked **failed** are the last recorded runs. They were faults of the product, corrected since; run them
again before you change their result.
