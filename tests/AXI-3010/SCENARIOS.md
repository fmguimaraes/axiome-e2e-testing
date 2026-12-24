# E2E scenarios: Assistant Drawer (AXI-3010)

Requirements: `axiome-docs/05 - product/features/BACKLOG-Assistant-Drawer.md`. Stories: AXI-3039, 3041, 3043,
3045, 3047, 3050, 3053, 3058. Items: SI-089, SI-030, SI-037, SI-038. The model is the demo model of the local
stack: a script, nothing is paid.

## Run

As in [`tests/AXI-3006/SCENARIOS.md`](../AXI-3006/SCENARIOS.md), with `--project agent-epics-agents-local` and
`AXI-3010/<file>`. One worker: two tests turn agents off for a moment.

Each file makes a person and a project of its own, and removes them. A project that still holds an undecided or
applied proposal cannot be deleted: it is archived.

## Scenarios

| Story | ACs | What is shown | Spec | Result on 2026-12-24 |
|---|---|---|---|---|
| AXI-3039 | AC1, FR1, FR2, FR17, NFR2, NFR4 | Eight pages: header, menu, page and footer end where the drawer begins. At 1280 px the page beside it is searched and followed | AXI-3039-shell | passed |
| AXI-3039 | NFR1 | Six openings, the first with its own code, each under 300 ms | AXI-3039-shell | passed, on one machine without network distance |
| AXI-3039 | AC9, NFR2, FR17 | Keyboard alone: open, stay inside, close and return, ask. Contrast of every text in the drawer, light and dark | AXI-3039-shell | passed; contrast is computed in the page, no full audit |
| AXI-3039 | FR1, EC4 | No right: no button, no shortcut. Agents turned off: it closes with its reason | AXI-3039-shell | passed |
| AXI-3041 | AC2, FR3, FR4 | The saved run holds what the chips showed: with and without the project, put back, mentioned. The project of another company is not offered | AXI-3041-context | passed |
| AXI-3041 | EC5, EC9 | A deleted entity is marked and left out, the other one is sent. A page that declares nothing gives the page alone | AXI-3041-context | passed |
| AXI-3041, 3045 | AC10, FR22 | Another workspace empties the message. A run is followed in its own, whatever another tab opens | AXI-3041-context | passed; a message that leaves *while* the workspace changes is not shown |
| AXI-3043 | FR9 | The control is highlighted, scrolled back into view and usable, from page to page, until Escape | AXI-3043-spotlight | passed |
| AXI-3043 | EC1, EC2, EC9 | A control folded away, then unfolded; a control of another page: named in words | AXI-3043-spotlight | passed |
| AXI-3043, 3050 | AC5, FR9 | Two steps in a row with the same control both highlight it | AXI-3043-spotlight | **failed**: the second is said to be highlighted, and is not |
| AXI-3045 | FR5, FR18 | Mode and skill of the saved run are those that were picked | AXI-3045-modes | passed |
| AXI-3045 | AC4, FR6 | Plan with steps, tiers, values and cost. Nothing is proposed or changed before Start, nor after a cancel | AXI-3045-modes | passed |
| AXI-3045 | FR5, Q2 | The server lets an Investigator ask, and nothing else | AXI-3045-modes | passed |
| AXI-3045 | FR1, FR5, Q2 | An Investigator who may use agents has the drawer, with Ask alone | AXI-3045-modes | **failed**: he has no button |
| AXI-3047 | FR7, FR8, FR12 | Steps appear during the run, in words, without a confidence. Pause, resume, cancel | AXI-3047-timeline | passed |
| AXI-3047 | AC7, FR16, EC6 | A cancelled run lists what was changed and what was not. A pause and a stop say their reason | AXI-3047-timeline | passed; budget cap and expired session are not shown: the demo model uses no tokens |
| AXI-3047 | AC6, EC1, EC3, EC8 | A change of page, a second tab, and a stream cut twice: the same steps, none missed, none twice | AXI-3047-timeline | passed |
| AXI-3047, 3043 | AC5, FR9 | A step of Do it that is tied to a control highlights it | AXI-3047-timeline | **failed**: nothing is highlighted in Do it |
| AXI-3050 | AC3, FR10 | The same change is proposed in Do it, and neither proposed nor made in Show me | AXI-3050-show-me | passed; a script is not misled, so a real model has to be tried by hand |
| AXI-3050 | FR10 | A step is ticked once its user has done it, never by the end of the run | AXI-3050-show-me | passed |
| AXI-3050 | FR20 | Link to a help article | none | **not shown**: no shipped skill points to a control that has one |
| AXI-3053 | FR11, FR19 | Approve, edit then approve, reject with a reason; the inbox with this request alone | AXI-3053-approvals | passed |
| AXI-3053 | EC7 | A proposal out of date says so and cannot be approved | AXI-3053-approvals | passed; an expired one is not shown: it takes days |
| AXI-3058 | FR13 | Sources of an answer, and the page one opens | AXI-3058-history | passed; a memory item as a source is not shown: the demo model cites none |
| AXI-3058 | FR14 | Past requests per project; one opens again with its steps and answer | AXI-3058-history | passed |
| all | AC8, FR15 | Shell, context, plan, steps, decision, guide, highlight, answer and history in French | AXI-3010-french | passed |
| AXI-3045 | AC8, FR15 | The skill of a run is named in French | AXI-3010-french | **failed**: "Assemble report", made from its identifier |
| most | FR21 | Behaviour tracking | none | **not shown**: the stack is built with analytics off |

## Known failures

The four failures above are faults of the product, seen in every run. Their tests stay as they are.
