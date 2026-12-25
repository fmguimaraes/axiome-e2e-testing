# Older platform tests: agents on, agents off, and main (2026-12-25)

For AC7 of AXI-3006 (AXI-3064, AXI-3105): "the platform E2E suite passes unchanged with the service stopped". It answers point B9 of the review, which asked for the platform's suite on a stack with accounts and data, once with the service and once without.

**Result: all 3,061 tests of 576 files were run three times. The agents change nothing. No test that passes on main fails with the agents, once one file that was missing on the test machine was made (first line below).**

| | Agents on | Agents off | main |
| --- | --- | --- | --- |
| Passed | 1,447 | 1,446 | 1,435 |
| Failed | 497 | 496 | 495 |
| Stopped at the time limit | 47 | 47 | 49 |
| Skipped or not reached | 1,070 | 1,072 | 1,082 |

Every test, with its three results and its first error, is in `tests.csv`.

## The three versions

1. **On:** the joined version (main of 24 December, the agents, the validation branch), from empty, agents running.
2. **Off:** the same images, from empty, with the containers `agents`, `unit-host` and `agents-db` stopped before the first test and for the whole run.
3. **main:** axiome-back 3c2135b4, axiome-front 3a3af56d, axiome-bio-compute 753bc8f8, from empty, without the agents' services, with the tests of the joined version. The older test files are the same as on main, except one helper (`AXI-1904/harness/tours.ts`).

The same demo accounts and data were made by one script in all three. Commits in `commits.txt`.

## How it was run

Four groups: 4 files that must run alone; 68 files whose set-up needs accounts that belong to an organisation (main refuses others since AXI-2735; a trigger of the test database adds the membership, no test was changed for it); 36 projects with needs of their own; the project `chromium` as a whole. A test that ran in two groups counts as passed when it passed in one of them.

This rule hides 62 tests of the large group that passed on one side only (agents on or off). In 48 of them the same database client was still missing on the test machine during "off"; 13 are in three files of AXI-2414 that disturb each other when run at the same time; one is AXI-1877, below. They were repeated in the smaller groups in the same way on all three sides. There, on and off gave the same result, except for AXI-1877. The second independent review found this (`reviews/AXI-3006-second-review.md` in axiome-docs).

## What differs

**main passes, the joined version does not: 1 test.** `AXI-2957/AXI-2969-rerun-verification.spec.ts:97` starts the unit tests of axiome-back. In the test copy of the joined version one generated database client (`project-memory-client`) had not been made. With it, all 13 tests of the file passed (25 December, 07:50; the log of that rerun was not kept). This is a fault of the test set-up, not of the product. In `tests.csv` it stays as it was measured.

**Agents on and off: 1 test passed on one side only, and 4 failed or stopped in another way.** `AXI-1233/AXI-1877-capture-site-live.spec.ts:187` passed with the agents on and failed with them off. It fails on main too, at the same place.

**Explained on 25 December, 18:55 Paris: the test, not the agents.** Since 13 December the gallery draws a chart once, keeps a picture of it and takes the live figure away (axiome-front `ThumbnailPlot.tsx`). The test looked for the live figure, so it passed only when it looked in that moment. Its third case, never reached before, also read the evidence while the window still said "Adding…". Both waits are corrected (axiome-e2e-testing, branch `AXI-3105-join`); no check was taken out. Then, on the final joined version (axiome-back c457ec2d, axiome-front cd2f1a0c, axiome-agents 08af3df), the file ran 5 times with the agents on and 5 times with `agents`, `unit-host` and `agents-db` stopped: **all 3 tests passed in each of the 10 runs** (`axi-1877/after.txt`). Before the correction, in repeated runs, it failed on both sides (`axi-1877/before.txt`): with the agents on at the second test, once with them off at the first. main was not run again.

**The other four passed on neither side**, so they say nothing for or against the agents. The final review found them in `tests.csv`:

| Test | On / off / main | What was seen |
| --- | --- | --- |
| AXI-1233/AXI-1877:206 | failed / skipped / skipped | follows from AXI-1877:187; passes since the correction |
| AXI-1762/AXI-1768:114 | failed / skipped / skipped | a rule of the list answered 404 when it was read, probably deleted by a test beside it |
| AXI-2873/AXI-3163:65 | time limit / failed / time limit | a choice of the page did not appear |
| AXI-2873/AXI-3186:61 | failed / time limit / failed | a second, empty message; with the agents off a click never succeeded |

**The joined version passes, main does not: 13 tests.** None of them is about the agents.

| Tests | Why main did not pass |
| --- | --- |
| AXI-2153, 2 tests | main refuses to give a person a built-in role ("roleId must be a UUID"); corrected on the branch (axiome-back ec4d045a) |
| AXI-1419, 4 tests | the upload of the test's own file was refused (409), and the three tests after it were not reached. The cause was not looked for |
| AXI-1930, 3 tests | the path to the documents was not given to main's run |
| AXI-1688 and AXI-1716, 1 test each | skipped in main's run by a condition of the test itself (a repository beside it, or a data set for the run, was not found) |
| AXI-1684, 1 test | the debug mode was still on when the test looked. The machine was busy with other checks at that time |
| AXI-1877, 1 test | see above |

## What this does not show

- **36 files of the platform are not in this comparison.** 33 of them ran on 24 December with the agents on and off (`2026-12-24-older-platform-tests`), but not on main. Three belong to the production suite and ran in neither: `AXI-2318-prod-daily-suite`, `AXI-2318-prod-suite-infra`, `AXI-2319-prod-pass-rule`.
- **The suite does not pass, on main either.** Most of what fails or is skipped needs the shared demo database (named projects, rules, snapshots), a service at a fixed address (`localhost:8000`, a mailbox, a registry) or a login that this stack does not have. So "passes unchanged" is shown as "gives the same result as without the service and as main".
- A skipped test says nothing about the agents.
- main's largest group ran while other checks used the same machine, so some of main's tests may have failed for that reason only. main's figure may be a little too low.
- The joined version has moved since (see `commits.txt` for the one that was tested). The final run repeats the tests of the agents and reports, not this comparison.
