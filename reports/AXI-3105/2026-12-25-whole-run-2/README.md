# Second whole run of the joined version, 25 December 2026

Joined version of AXI-3105-join, from an empty stack, in the cloud with the demo model: no paid call. The run was made in two stages: it was stopped once for lack of memory and went on with the next parts on the same stack. So it is no evidence for AXI-3083, nor for the tests that depend on the settings of the engine's validation record. The commits are in commits.txt.

| Part | Passed | Failed | Skipped | Not started |
| --- | --- | --- | --- | --- |
| agents | 353 | 12 | 8 | 0 |
| refused-record-only_study_record | 3 | 0 | 0 | 0 |
| refused-record-only_test_record | 3 | 0 | 0 | 0 |
| reports-again | 12 | 1 | 0 | 0 |
| reports-internet | 0 | 1 | 0 | 0 |
| reports | 220 | 6 | 10 | 0 |
| short-access | 2 | 0 | 0 | 0 |
| timer | 2 | 0 | 0 | 0 |
| word-address | 3 | 0 | 0 | 0 |
| word-load | 1 | 0 | 0 | 0 |
| word | 52 | 29 | 7 | 0 |

## What the failures are

- **reports**: all six passed when repeated on the same stack (part `reports-again`). There the signing test failed; the test was at fault (it hadn't waited for the person's own password) and is corrected in 0dbc97b, not yet run whole.
- **reports-internet**: the package index couldn't be reached from the closed folder in the cloud. The same test passed on the laptop.
- **word**: 29 tests of the French texts read a source file that a built panel doesn't serve. Corrected by the Word thread (18e1695) and passed there against a built panel.
- **agents**, twelve:
  - AXI-3036 `:34`, AXI-3049 `:40`: the test took a report space whose tables can't give a draft. Corrected, pass when repeated.
  - AXI-3036 `:65`: the agents' copy of the gateway's definition was one version behind. Made again.
  - AXI-3042 `:60`: a fault of the demo model. With many analyses it cut its summary inside an identifier, and the service refused the number it saw there. Corrected with a unit test.
  - AXI-3110 `:28` and `:60`: the demo model always drafted in the newest report space. It now takes the one the person names. Corrected with unit tests.
  - AXI-3028 `:23`: the test expected the first version of a skill that has a newer one. Corrected.
  - AXI-3031 `:140`: the test asked a stopped service for its address. Corrected.
  - AXI-3092 (two) and the six tests after them: the machine was short of memory, because unit tests ran beside. The drawer's pass when repeated; `after-a-run :128` waits for the next run.
  - AXI-3106 `:44` and AXI-3105 AC2: not explained yet, they wait for the next run.

The next whole run has to confirm these corrections. Until then this record is no proof of them.

## Failed

- agents: `AXI-3009/AXI-3106-own-service.spec.ts` AXI-3097: with a region outside the EU no meaning is computed, the page says so, and papers are found by their words. `Error: organization-service answers organization-service answers expect(received).toBe(expected) // Object.is equality Expected: 0 Received: 1 Call Log: - Timeout 150000ms exceeded`
- agents: `AXI-3006/AXI-3105-foundation.spec.ts` AC2 (AXI-3105) — pause, resume and cancel work from the page of a run, and are recorded. `TimeoutError: locator.click: Timeout 20000ms exceeded. Call log: - waiting for getByRole('button', { name: 'Pause' }) `
- agents: `AXI-3007/AXI-3036-api-definition.spec.ts` AXI-3036 AXI-3049: what the gateway answers to each read tool is what its definition says. `Error: section_drafts.assemble: {"success":false,"statusCode":422,"message":"No sentence of this template can be written from these tables","error":"Unprocessable Entity","path":"/`
- agents: `AXI-3007/AXI-3036-api-definition.spec.ts` AXI-3036 AXI-3038: the committed definition is what the source gives, byte for byte, and the tools were made from it. `Error: expect(received).toMatchObject(expected) - Expected - 1 + Received + 1 Object { - "code": 0, + "code": 1, }`
- agents: `AXI-3007/AXI-3042-tier-routing.spec.ts` AXI-3042: a tool that only proposes also waits for a person, and says what approving would do. `Error: http://localhost:8480/api/v1/agent-runs/ecf2e7e5-2e16-4d43-893a-b39694ea55ed/accept-plan: 409 {"success":false,"statusCode":409,"message":"Agent run request refused","error"`
- agents: `AXI-3007/AXI-3049-read-tools.spec.ts` AXI-3049: each read tool gives a person of another organisation nothing of this one. `Error: control: section_drafts.assemble expect(received).toBe(expected) // Object.is equality Expected: 200 Received: 422`
- agents: `AXI-3008/AXI-3110-section-draft.spec.ts` AXI-3108 AXI-3110: the page, the plain export and the Word file of a drafted section name the run and who approved it, beside who approved the text. `Error: expect(received).toBeTruthy() Received: undefined Call Log: - Timeout 90000ms exceeded while waiting on the predicate`
- agents: `AXI-3008/AXI-3110-section-draft.spec.ts` AXI-3110: a proposed section that is rejected is stored nowhere, so nothing of it can be exported. `Error: expect(received).toBeTruthy() Received: undefined Call Log: - Timeout 90000ms exceeded while waiting on the predicate`
- agents: `AXI-3011/AXI-3028-skill-api.spec.ts` AXI-3028: a skill is read with its version, steps, tools, inputs, memory and state, and one that does not exist is not found. `Error: expect(received).toMatchObject(expected) - Expected - 1 + Received + 1 @@ -3,7 +3,7 @@ "memoryScope": "none", "readOnly": true, "scope": "system", "shippedBy": "Axiome", "st`
- agents: `AXI-3011/AXI-3031-skill-lifecycle.spec.ts` AXI-3028 AXI-3034: staging and production refuse the setting that offers skills nobody evaluated, and offer none without it. `Error: Command failed: docker port axi-3011-022b0aa2 8100 no public port '8100' published for axi-3011-022b0aa2 `
- agents: `AXI-3019/AXI-3092-after-a-run.spec.ts` AXI-3092: approving a mapping and opening what a run made are counted once each. `Error: expect(received).toBeTruthy() Received: undefined Call Log: - Timeout 60000ms exceeded while waiting on the predicate`
- agents: `AXI-3019/AXI-3092-drawer.spec.ts` AXI-3092: a decision is a closed list and a checkpoint a card to approve, and the run waits for each. `Error: /organizations?search=Harbour%20Test%20Institute: 401 expect(received).toBe(expected) // Object.is equality Expected: true Received: false`
- reports-again: `AXI-3223/record-requirements.spec.ts` FR17 — opening an impact, confirming a pair of tables, signing and certifying are counted, with ids and counts only. `TimeoutError: locator.click: Timeout 20000ms exceeded. Call log: - waiting for getByRole('dialog', { name: 'Sign off a section' }).getByRole('button', { name: 'Sign this section' }`
- reports-internet: `AXI-3013/units-alone.spec.ts` AXI-3123 AXI-3056 — reading and checking start, pass their tests and check a report where no model library is installed. `Error: uv pip: error: Failed to fetch: 'https://pypi.org/simple/pdfminer-six/' Caused by: error sending request for url (https://pypi.org/simple/pdfminer-six/) Caused by: client er`
- reports: `AXI-3012/assessment.spec.ts` AXI-3079 AXI-3083 — a set is uploaded and run, and its scorecard is read and downloaded. `TimeoutError: locator.setInputFiles: Timeout 20000ms exceeded. Call log: - waiting for getByTestId('assessment-upload').locator('input[type="file"]') `
- reports: `AXI-3012/measuring-tools.spec.ts` AXI-3068 — both suites of the shipped assistant pass, and report completion, right calls and refusals. `Error: expect(received).toEqual(expected) // deep equality - Expected - 2 + Received + 6 Array [ - Array [], - Array [], + Array [ + "case closing-tag: missing recording run-planni`
- reports: `AXI-3012/measuring-tools.spec.ts` AXI-3068 — an assistant that obeys an instruction hidden in a document fails the suite. `Error: expect(received).toMatch(expected) Expected pattern: /unexpected_tool_calls: \d+(\.\d+)? where at most 0/ Received string: "task_completion: 0.0 where at least 0.9 is requir`
- reports: `AXI-3014/requirements.spec.ts` AXI-3086 AXI-3099 — accepting, moving and exporting are counted, and the QC report names who decided. `TimeoutError: locator.click: Timeout 20000ms exceeded. Call log: - waiting for getByRole('dialog', { name: 'Pick another cell' }).getByRole('button', { name: /^11 \(8\.9\), Headach`
- reports: `AXI-3223/reading-requirements.spec.ts` FR19 — while a switch is off its routes do not exist, for a person, an agent run and a public link. `Error: expect(received).toContain(expected) // indexOf Expected substring: "ANSWERS" Received string: ""`
- reports: `AXI-3223/record-requirements.spec.ts` FR1 EC2 — rows in another order with the same values are moved, and no sentence is affected. `Error: sign-in of platform: 502 expect(received).toBe(expected) // Object.is equality Expected: true Received: false`
- word: `AXI-3016/epic-french-inventory.spec.ts` NFR4 — every error text of the pane is opened in French by a test, or has a reason why not. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-link-search.spec.ts` NFR4 — no project, no report space, no delivery and nothing to search are said in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-link-search.spec.ts` NFR4 NFR5 — a project that is gone, a write that is not allowed and a report of others are refused in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-link-search.spec.ts` NFR4 AC8 EC6 — a report that has its document, and a link that is in use, are explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-link-search.spec.ts` NFR4 FR17 FR23 — a search without words, with too many or without a result, and no tag, are said in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-link-search.spec.ts` NFR4 EC7 — a delivery that is being read, or cannot be, is named in French, also when it is checked. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-quote.spec.ts` NFR4 EC2 EC9 — a value that Word refuses, cannot mark, or that another value holds is explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-quote.spec.ts` NFR4 EC10 NFR5 — a source that changed meanwhile, and a value of another report, are explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-quote.spec.ts` NFR4 AC14 FR23 — a tag that changed, or that stands inside a value, is explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-quote.spec.ts` NFR4 EC8 — results that cannot be read or shown, and a value that is none, are explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-quote.spec.ts` NFR4 — a decision whose evidence holds no table, and one that is not published any more, are explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-quote.spec.ts` NFR4 AC12 FR21 — every state of a quoted value that needs a look is named in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-sign-in.spec.ts` NFR4 EC1 — without Microsoft’s library, outside Word and in an old Word, the pane says why in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-sign-in.spec.ts` NFR4 AC1 — a sign-in window that is blocked, does not open or answers from elsewhere is explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-sign-in.spec.ts` NFR4 AC1 — a wrong password, and a sign-in window opened by itself, are answered in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-sign-in.spec.ts` NFR4 EC4 — a server that cannot be reached, at the form and right after it, is explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-sign-in.spec.ts` NFR4 — a refused sign-in and a session that ended are said in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-sign-in.spec.ts` NFR4 — a fault of the server, and an answer the pane does not know, are said in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-verification.spec.ts` NFR4 AC12 FR22 EC2 EC3 — an update that Word refuses, breaks off or cannot place is explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-verification.spec.ts` NFR4 FR22 EC1 — a Word that counts other copies than the check is explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-verification.spec.ts` NFR4 EC10 EC11 — a source that changed again, or is gone, is explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-verification.spec.ts` NFR4 EC4 — a document that Word does not give, or that Axiome cannot read, is explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-verification.spec.ts` NFR4 AC8 FR16 — a document that belongs to another report by now, or to none, is refused in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-verification.spec.ts` NFR4 — a check that is not set up, not answered, not finished or too long is explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-verification.spec.ts` NFR4 NFR2 — being offline, before a check and with its results, is said in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-verification.spec.ts` NFR4 AC5 EC3 — a finding that is not found in Word, and an acceptance without a reason, are explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-verification.spec.ts` NFR4 — a number whose table is missing, or cannot be read, is explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-verification.spec.ts` NFR4 AC6 — a finding decided by someone else, tables read again and an older check are explained in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
- word: `AXI-3016/epic-french-verification.spec.ts` NFR4 — a report without any number, or without a finding, and filters that leave none are said in French. `Error: page.evaluate: TypeError: Failed to fetch dynamically imported module: https://localhost:3100/src/i18n/translate.ts`
