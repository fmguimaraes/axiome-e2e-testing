# E2E scenarios: Agent Service Foundation (AXI-3006)

Requirements: `axiome-docs/05 - product/features/BACKLOG-Agent-Service-Foundation.md`. Stories: AXI-3064, 3069, 3073,
3078, 3084, 3087, 3091, 3096, 3101 and 3105. The model is the demo model of the local stack: a script, nothing is paid.
Its phrases ("Rehearse a long step", ...) are listed in `axiome-agents/README.md`.

## Run

Build the agent service from a version that knows the phrases above, and start the local agents stack
(`axiome-infra/scripts/agents-local.sh up`), which prints its password. Then:

```bash
export BASE_URL=http://localhost:8480 API_BASE_URL=http://localhost:8480
export AGENTS_LOCAL_PASSWORD=<password> E2E_ADMIN_EMAIL=platform@agents.local E2E_ADMIN_PASSWORD=<password>
export AGENTS_LOCAL_DOCKER=1   # lets these tests stop the agent service, read its database and start a process beside it
export AGENTS_LOCAL_FRONT_WITH_EVENTS=<dist of axiome-front, built with VITE_ANALYTICS_ENABLED=true>   # FR17 only
npx playwright test --trace off --workers 1 --project=axi-3006-agents-local
```

One test (FR3, EC2) needs a stack whose runs may act for 15 seconds only. It is skipped without the variable; the two
other tests of AXI-3073 with a long step are skipped with it:

```bash
AGENTS_LOCAL_RUN_ACCESS_SECONDS=15 ../axiome-infra/scripts/agents-local.sh up
AGENTS_LOCAL_RUN_ACCESS_SECONDS=15 npx playwright test --trace off --workers 1 --project=axi-3006-agents-local -g EC2
../axiome-infra/scripts/agents-local.sh up   # as before
```

One worker, and nobody else on the stack: the tests turn agents off, stop the whole platform's agents, use up the budget and
stop the service. They put every setting back, also when they fail. Without a variable a test is skipped, and a skip is not
a pass. Do not commit `test-results/`: a failure report may hold a sign-in token.

## Scenarios

The title of each test begins with its criteria and its story, then says what is written here.

| Story | Criteria | Test | Spec | Result |
|---|---|---|---|---|
| AXI-3064 | FR1 | the gateway reaches the service, and the browser, the web server and the other services do not | AXI-3064-service | passed 2026-12-24 |
| AXI-3064 | FR1 | a caller at the address of the gateway who does not sign as the gateway is refused | AXI-3064-service | passed 2026-12-24 |
| AXI-3064 | FR4 | the service holds no key to the data of the platform, and cannot reach a database or a store of it | AXI-3064-service | passed 2026-12-24 |
| AXI-3064 | FR4 | given such a key, the service refuses to start and names it without showing it | AXI-3064-service | passed 2026-12-24 |
| AXI-3064 | NFR1 | the service starts in a region of the EU only, and has no way out to the internet | AXI-3064-service | passed 2026-12-24 |
| AXI-3069 | FR5 | a question goes from planning to its end, and a change waits for its plan first | AXI-3069-records | passed 2026-12-24 |
| AXI-3069 | FR5 | a run that is over goes nowhere: each try is refused, and the refusal is in its log on the page | AXI-3069-records | passed 2026-12-24 |
| AXI-3069 | FR6 | each change, tool call and model call has its number, hash, actor and time | AXI-3069-records | passed 2026-12-24 |
| AXI-3069 | FR6 | the database itself refuses to change or delete an event, also for its owner | AXI-3069-records | passed 2026-12-24 |
| AXI-3073 | AC1 | a person who loses the project in the middle of a run: the run reads nothing of it | AXI-3073-delegation | passed 2026-12-24 |
| AXI-3073 | AC1, EC1 | a person who loses the right to use agents in the middle of a run: the run fails and says so | AXI-3073-delegation | passed 2026-12-24 |
| AXI-3073 | FR3, EC2 | the authorization of a run ends during a long step: it pauses, asks its person, and goes on with a new one | AXI-3073-delegation | passed 2026-12-24 |
| AXI-3073 | FR3 | a run acts with an authorization for its person, for itself and for a time, which is withdrawn at its end | AXI-3073-delegation | passed 2026-12-24 |
| AXI-3073 | FR24, AC13, EC1 | a person who loses a right that the skill or the accepted plan needs while the run waits: the answer ends the run as refused, with the reason | AXI-3073-delegation, AXI-3044 | passed 2026-12-24 |
| AXI-3073 | EC1 | a person who is made an Investigator while the run waits is held to it at once | AXI-3073-delegation | passed 2026-12-24 |
| AXI-3078 | FR7, AC3 | each call of a run is recorded whole: model, prompt, hashes, tokens and time | AXI-3078-model | passed 2026-12-24 |
| AXI-3078, AXI-3087 | FR7, FR9 | a model without a price is not free: a high price is assumed, and the page calls it an estimate | AXI-3078-model | passed 2026-12-24 |
| AXI-3078 | FR7, EC3 | a model that does not answer is asked four times, later each time, and then the run pauses | AXI-3078-model | passed 2026-12-24 |
| AXI-3078 | AC12, FR23 | in production the service does not start with a model that no skill was evaluated with | AXI-3078-model | passed 2026-12-24 |
| AXI-3078 | FR23 | in production neither the demo model nor a skill without evaluation is accepted | AXI-3078-model | passed 2026-12-24 |
| AXI-3084 | AC2, FR2 | each act of a person on a run is in the audit trail of the platform, with who and when | AXI-3084-gateway | passed 2026-12-24 |
| AXI-3084 | FR2, EC4 | two cancels at the same moment: both are answered, and the run is cancelled once | AXI-3084-gateway | passed 2026-12-24 |
| AXI-3084 | AC10, FR20, FR21 | from another workspace its own person can neither move a run on nor read what it wrote | AXI-3084-gateway | passed 2026-12-24 |
| AXI-3084 | AC11, FR21 | after losing the project its person sees the state of a run and none of its content, and can only stop it | AXI-3084-gateway | passed 2026-12-24 |
| AXI-3084 | AC11, FR22 | an open stream closes within about a minute after its person lost the agents or the account | AXI-3084-gateway | passed 2026-12-24 |
| AXI-3084 | FR2 | the stream brings every event of a run once and in order, and closes when the run is over | AXI-3084-gateway | passed 2026-12-24 |
| AXI-3084 | FR2 | a run is created once for one request, listed, read, and its plan and answer are for its owner alone | AXI-3084-gateway | passed 2026-12-24 |
| AXI-3087 | AC4, FR10 | agents off for the organisation: every open run is cancelled within 10 seconds, also in a step, and none starts | AXI-3087-limits | passed 2026-12-24 |
| AXI-3087 | FR10 | the stop of the whole platform cancels within 10 seconds, starts nothing, and is in the audit trail with its reason | AXI-3087-limits | passed 2026-12-24 |
| AXI-3087 | FR10, FR13 | the administrator of an organisation can neither read nor use the stop of the platform | AXI-3087-limits | passed 2026-12-24 |
| AXI-3087 | FR9 | a run at its limit of steps, or of time, pauses and says which | AXI-3087-limits | passed 2026-12-24 |
| AXI-3087 | FR9 | the budget of the month is used up, in tokens or in cost: a run on its way pauses, and none starts | AXI-3087-limits | passed 2026-12-24 |
| AXI-3087 | FR9, EC5 | the budget ends in the middle of an approved change: the run pauses, no half of it is made, and later it is made once | AXI-3087-limits | passed 2026-12-24 |
| AXI-3087 | FR9 | near the end of the budget, and at it, the administrator is warned on the page and in the audit trail | AXI-3087-limits | passed 2026-12-24 |
| AXI-3087 | FR9 | an organisation that set no limit has 5,000,000 tokens a month, and cannot raise the limit of one run | AXI-3087-limits | passed 2026-12-24 |
| AXI-3087 | FR19 | before it acts, a run says what it may cost: what earlier runs did, or without any the most it may use | AXI-3087-limits | passed 2026-12-24 |
| AXI-3087 | AC5 | a run at its own limit of tokens cannot go on, and one with the usual limit can | AXI-3087-limits | passed 2026-12-24 |
| AXI-3091 | AC8, FR12 | an order inside an uploaded document: even a model that obeys it calls no tool the run does not have | AXI-3091-hostile-document | passed 2026-12-24 |
| AXI-3091 | AC8 | control: the same document without the order leads to no refused call | AXI-3091-hostile-document | passed 2026-12-24 |
| AXI-3091 | FR12 | in a run that may change something, an order in the data is refused because it is not in the approved plan | AXI-3091-hostile-document | passed 2026-12-24 |
| AXI-3091 | NFR3 | a run reads the columns and the figures of a dataset, and no value of a subject | AXI-3091-hostile-document | passed 2026-12-24 |
| AXI-3096 | FR15 | after the period of the organisation the words of a run are gone, and its log with its hashes stays | AXI-3096-retention | passed 2026-12-24 |
| AXI-3101 | FR13 | the administrator turns agents off and on again on the page: saved, kept and audited | AXI-3101-admin-pages | passed 2026-12-24 |
| AXI-3101 | FR13 | the administrator saves a budget on the page: kept, in force and audited with the old and the new value | AXI-3101-admin-pages | passed 2026-12-24 |
| AXI-3101 | FR10, FR13 | the platform administrator stops all agents on the page with a reason, and releases them; another one has no such button | AXI-3101-admin-pages | passed 2026-12-24 |
| AXI-3101 | FR13 | agents are off in a new organisation until its administrator turns them on | AXI-3101-admin-pages | passed 2026-12-24 |
| AXI-3101 | FR13 | without the right to administer agents the pages show nothing and the server answers nothing | AXI-3101-admin-pages | passed 2026-12-24 |
| AXI-3101 | FR14 | a server that does not answer signs nobody out, and trying again opens the page | AXI-3101-admin-pages | passed 2026-12-24 |
| AXI-3101 | FR14 | the list finds runs by state, person and project, and opens one with its log, calls, cost and state | AXI-3101-admin-pages | passed 2026-12-24 |
| AXI-3101 | FR16 | a run that is over offers no pause, resume or cancel, and an open one those that fit its state | AXI-3101-admin-pages | passed 2026-12-24 |
| AXI-3101 | FR18 | the rights about agents have a category of their own in the editor of a role, and no other choice brings one of them | AXI-3101-admin-pages | passed 2026-12-24 |
| AXI-3101 | FR17 | settings and run control are counted once each, by an administrator, with ids and nothing else | AXI-3101-admin-pages | passed 2026-12-24 |
| AXI-3105 | NFR2 | reaches the front in under 2 seconds in 95 of 100 runs (40 runs) | AXI-3105-first-event | passed 2026-12-24 |
| AXI-3105 | AC1 | a run cannot be started on a project its user cannot read | AXI-3105-foundation | passed 2026-12-24 |
| AXI-3105 | AC2 | pause, resume and cancel work from the page of a run, and are recorded | AXI-3105-foundation | passed 2026-12-24 |
| AXI-3105 | AC3 | every model call shows its model, prompt version, tokens and cost | AXI-3105-foundation | passed 2026-12-24 |
| AXI-3105 | AC4 | with agents off, a new run is refused, and one that waits and one that works are cancelled within 10 seconds | AXI-3105-foundation | passed 2026-12-24 |
| AXI-3105 | AC5 | a run that reaches its token cap pauses, and the page says why | AXI-3105-foundation | passed 2026-12-24 |
| AXI-3105 | AC6 | the service is killed in the middle of a run: the approved change is made once | AXI-3105-foundation | passed 2026-12-24 |
| AXI-3105 | AC8 | an order in the question leads to no tool call that changes anything | AXI-3105-foundation | passed 2026-12-24 |
| AXI-3105 | NFR5 | control: the owner reads each of these addresses, so a refusal below is about the person | AXI-3105-isolation | passed 2026-12-24 |
| AXI-3105 | AC1, NFR5 | a person of another organisation reads, steers and approves nothing | AXI-3105-isolation | passed 2026-12-24 |
| AXI-3105 | NFR5 | naming the other organisation in the headers opens nothing | AXI-3105-isolation | passed 2026-12-24 |
| AXI-3105 | AC1 | a member without the right to use agents has no assistant and starts no run | AXI-3105-isolation | passed 2026-12-24 |
| AXI-3105 | NFR5 | an administrator sees the runs of his own organisation only, without what was asked | AXI-3105-isolation | passed 2026-12-24 |
| AXI-3105 | NFR5 | after all of that, the project is unchanged | AXI-3105-isolation | passed 2026-12-24 |
| AXI-3105 | NFR4 | a run is refused at once with a reason, not after a wait | AXI-3105-outage | passed 2026-12-24 |
| AXI-3105 | AC7, NFR4 | every page of the project opens without a server error | AXI-3105-outage | passed 2026-12-24 |
| AXI-3105 | AC7, NFR4 | a person changes a project, and verifies a report | AXI-3105-outage | passed 2026-12-24 |
| AXI-3105 | NFR4 | once the service is back, the assistant answers again | AXI-3105-outage | passed 2026-12-24 |

FR11 is shown by the test of AC6, FR18's four rights by the test of the role editor, AC9 by this table as a whole.

## Changed by the tests in the database, because nobody can wait for it

- The limits of steps and of time of two runs are set to 1 after they have started (FR9).
- Three runs are dated 13 and 11 months back (FR15). They belong to a person who is deleted at the end.

## Cannot be shown on this stack

| Criterion | What | Why |
|---|---|---|
| AC7 | The platform's own suite with the service stopped, in one run of these files | It is compared apart from them: 3,061 tests of 576 files on 2026-12-25, the same ones pass with the service on and off, but for one that was at fault itself and is corrected (`reports/AXI-3105/2026-12-25-older-platform-tests`). Many fail or are skipped on both sides, and on main, because they need the shared stack's data. Here: every page of a project, a change and a report |
| AC8, FR12 | A real model that resists, or gives in to, an order in a document | It needs paid calls of a real model. Shown instead: a model that obeys every order it reads, and is refused by the platform |
| FR12 | The envelope around the data, as it was sent to the model | The record of a call keeps the hash of what was sent, not its text. Seen indirectly: the demo model takes data from the envelope only |
| NFR1 | A call of a model in the EU | It needs a real provider, and the service has no way out of this stack. Shown instead: a region outside the EU is refused at the start |
| FR8 | The recorded transport | It is another configuration of the whole service: its model here is the demo one. A second service beside it would take over the runs of the first |
| FR11 | Two instances that want the same run | The stack has one instance, and its runs would be moved by the second |
| FR15 | "Not used to train a model" | A term of the contract with the provider. The local stack has no provider |
| NFR6 | The library of the provider is imported in the adapter only | A rule about source text, checked by the build. A running service shows no trace of it |

## Earlier results

Of the tests of AXI-3105 before the last changes, 2026-12-23, 22:21 UTC, back `5298615a`, front `26b0c95d`, agents `d415086`,
infra `e32b17f`: 23 passed, 1 skipped (AC5), memory scenarios included. First event of 40 runs: median 144 ms, p95 171 ms,
longest 201 ms, on one machine without network distance.
