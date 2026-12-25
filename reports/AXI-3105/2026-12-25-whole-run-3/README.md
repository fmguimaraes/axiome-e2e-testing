# Third whole run of the joined version, 25 December 2026

Joined version of AXI-3105-join, from an empty stack, in one go, in the cloud with the demo model: no paid call. The commits
are in commits.txt. The uncommitted changes of axiome-infra are two settings for the cloud: names of base images that were
prepared beforehand, because the package mirror of Alpine can't be reached there. So this run doesn't show that the pages'
image takes today's package updates. While the agents' part ran, five corrected test files were tried on the same stack, one
after the other.

**Result: with the repeats every test passed that can run here. One is open: it needs a licensed SAS 9.4.**

| Part | Passed | Failed | Skipped | Not started |
| --- | --- | --- | --- | --- |
| agents | 363 | 8 | 2 | 0 |
| refused-record-only_study_record | 3 | 0 | 0 | 0 |
| refused-record-only_test_record | 3 | 0 | 0 | 0 |
| reports-internet | 0 | 1 | 0 | 0 |
| reports | 232 | 0 | 4 | 0 |
| short-access | 2 | 0 | 0 | 0 |
| timer | 2 | 0 | 0 | 0 |
| word-address | 4 | 0 | 0 | 0 |
| word-load | 1 | 0 | 0 | 0 |
| word | 81 | 0 | 8 | 0 |

## What the failures are

None is a fault of the product. Each test was corrected and passed when repeated on the same stack; [`repeats`](repeats/README.md) holds the
repeat on the final commits, 24 of 24 passed. Between the two sets of commits the product differs in: the reason that a refused
step names (AXI-3384), the leaving customer's account rows, how an empty setting is read, the demo model, and texts.

- **agents**, eight:
  - AXI-3106 `:44`: expected that a region outside the EU only turns the meaning of papers off. Since AXI-3295 the service refuses
    to start. The test now checks the refusal, and a second one the page where no meaning is computed.
  - AXI-3052 `:150`: waited for "Overview", which `main` hides from this role since its change #70.
  - AXI-3110 `:28` and `:60`, AXI-3037 `:58`, `:70` and `:80`: counted on the sample report being the newest, or listed. The report
    tests, which ran first, left 128 report spaces in the project, and a tool shows an assistant the 50 newest at most, and says so.
    The tests make a report space of their own now. The demo model also drafts in no other than the one named (axiome-agents 08af3df).
  - AXI-3028 `:23`: expected that everybody sees an older version of a skill that nobody evaluated. Only an administrator of agents
    does (FR3 of the skills). The test checks both.
- **reports-internet**: the closed container didn't trust the certificate of the cloud's own proxy. Passed when repeated with the
  certificates of the machine.

## What was left out, and where it ran

- reports, four: two have a part of their own (`refused-record-only_*`, passed); the test in SAS 9.4 needs a licensed SAS; AXI-3023,
  an agent that tries to sign, needed the address of the database. It passed in `repeats`, and the script gives the address now.
- word, eight: five have parts of their own (`word-load`, `word-address`, passed); three need the address of the database and passed
  afterwards (`word-database.txt`, 6 of 6).
- agents, two: they passed in `timer` and `short-access`.

## Failed

- agents: `AXI-3009/AXI-3106-own-service.spec.ts` AXI-3097: with a region outside the EU no meaning is computed, the page says so, and papers are found by their words. `Error: organization-service answers organization-service answers expect(received).toBe(expected) // Object.is equality Expected: 0 Received: 1 Call Log: - Timeout 150000ms exceeded`
- agents: `AXI-3007/AXI-3052-tools-page.spec.ts` AXI-3052: for a person who does not administer agents the page does not exist. `Error: expect(locator).toBeVisible() failed Locator: getByRole('link', { name: 'Overview', exact: true }) Expected: visible Timeout: 5000ms Error: element(s) not found Call log: - `
- agents: `AXI-3008/AXI-3110-section-draft.spec.ts` AXI-3108 AXI-3110: the page, the plain export and the Word file of a drafted section name the run and who approved it, beside who approved the text. `Error: expect(received).toBeTruthy() Received: undefined Call Log: - Timeout 90000ms exceeded while waiting on the predicate`
- agents: `AXI-3008/AXI-3110-section-draft.spec.ts` AXI-3110: a proposed section that is rejected is stored nowhere, so nothing of it can be exported. `Error: expect(received).toBeTruthy() Received: undefined Call Log: - Timeout 90000ms exceeded while waiting on the predicate`
- agents: `AXI-3011/AXI-3028-skill-api.spec.ts` AXI-3028: a skill is read with its version, steps, tools, inputs, memory and state, and one that does not exist is not found. `Error: its first version stays listed beside the newer ones expect(received).toEqual(expected) // deep equality Expected: ArrayContaining ["1.0.0", "1.1.0"] Received: ["1.1.0"]`
- agents: `AXI-3011/AXI-3037-medical-writer.spec.ts` AXI-3037: “Verify a report” asks before it uses a verification, and then gives the counts of that verification. `Error: expect(locator).toContainText(expected) failed Locator: getByTestId('assistant-answer') Timeout: 5000ms - Expected substring - 1 + Received string + 7 - 8 wrong numbers + De`
- agents: `AXI-3011/AXI-3037-medical-writer.spec.ts` AXI-3037: “Explain a finding” answers from the verification, and changes nothing in it. `Error: expect(locator).toContainText(expected) failed Locator: getByTestId('assistant-answer') Timeout: 5000ms - Expected substring - 1 + Received string + 7 - 8 wrong numbers + De`
- agents: `AXI-3011/AXI-3037-medical-writer.spec.ts` AXI-3037: “Prepare the QC report” asks before it uses a verification, and then gives its findings. `Error: expect(locator).toContainText(expected) failed Locator: getByTestId('assistant-answer') Timeout: 5000ms - Expected substring - 1 + Received string + 7 - 8 wrong numbers + De`
- reports-internet: `AXI-3013/units-alone.spec.ts` AXI-3123 AXI-3056 — reading and checking start, pass their tests and check a report where no model library is installed. `Error: uv pip: error: Failed to fetch: 'https://pypi.org/simple/defusedxml/' Caused by: error sending request for url (https://pypi.org/simple/defusedxml/) Caused by: client error `
