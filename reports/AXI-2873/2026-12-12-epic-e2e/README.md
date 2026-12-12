# AXI-2873 Rule Studio: epic E2E run (2026-12-12)

**Result: 24 passed, 0 failed, 1 skipped** (25 tests: 23 Rule Studio, 2 sign-in setup), in 9.8 minutes.

- Stack: the shared local demo (front on 5173, gateway on 3000), serving axiome-front 505886f3.
- Command: `npx playwright test tests/AXI-2873 --workers=1 --trace=off`, at spec commit b310416.
- The suite creates its own `ETW-*` draft rules on the demo and deletes them at the end; none were left after this run.

## Skipped

AC22 (interpretation branches listed read-only): no seeded rule stores any branches, so there is nothing to display. AC22 has no live evidence.

## What the run does not prove

- **Debug mode (AC11, AC12).** The test identity has no debug-mode role. The test sets `debugMode` on its own profile response, so it checks the page, not the role.
- **Approver actions (AC14).** The page is first checked against the permissions the server returns. The approver view is then checked by changing that response, so it does not show that the server grants approval.
- **Tracking (AC21).** Tracking is switched on inside the test page and events are caught in the browser. None reach the event store.
- **AC13.** The change list is checked as present or empty. Its content is covered by unit tests.
- **Browser back/forward with unsaved changes (EC18).** Known gap, not guarded by the product and not tested.

## Product bugs found, fixed and on main

| Bug | Problem | Fix |
| --- | --- | --- |
| AXI-3149 | organization-service could not start | axiome-back 88b6bf18 |
| AXI-3158 | The gateway emptied rule outputs, conditions, corpus import files and glossary terms | axiome-back df4be132 |
| AXI-3160 | Rule outputs could not be edited in the Studio | axiome-front 749279e0, 987394e9 |
| AXI-3162 | A previewed change set was not drawn on the canvas | axiome-front 505886f3 |

## Open

- AXI-3163: a rule family chosen in the Settings tab is not saved. Found by reading the code; no test here covers it.
- AXI-3157: a storage inventory unit test fails on axiome-back main. Not related to Rule Studio.
- Production data has not been checked for values blanked by AXI-3158. Rule updates have been affected since axiome-back f6f294e7 (2026-11-30).

## Earlier runs

The first runs failed for three kinds of reason: the demo stack was down or behind on migrations, the spec used outdated selectors and unregistered signals, and the product had the bugs above. First page loads take 14 to 32 seconds on this development server, so the first-load timeout is 60 seconds.
