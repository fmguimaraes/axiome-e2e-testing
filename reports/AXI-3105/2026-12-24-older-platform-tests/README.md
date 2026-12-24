# Older platform tests with the agents on and switched off (2026-12-24)

For AC7 of AXI-3006 (stories AXI-3064 and AXI-3105).

**Result: no difference in the part that ran, and AC7 is not closed by it.** An independent review on the same evening kept point B9 open: most of the older suite had not been tried (see below). 264 tests ran on the joined version (main of 24 December plus the agents and the validation branch), first with the agents service running, then on a second stack from empty with the containers `agents`, `unit-host` and `agents-db` stopped. Every test ended the same way in both runs.

| | Agents on | Agents off |
| --- | --- | --- |
| Whole run: passed | 197 | 197 |
| failed | 14 | 14 |
| skipped by the test itself | 14 | 14 |
| not started, because a test before it in its file failed | 39 | 39 |
| **With the repeats: passed** | **228** | **228** |
| fails as the test expects (`test.fail`, AXI-1149 entitlement:199) | 1 | 1 |
| failed | 20 | 20 |
| skipped | 15 | 15 |

Times (Paris): agents on 21:58 to 22:13; agents off 22:16 to 22:32; repeats 22:33 to 22:47. Commits in `commits.txt`, every test in `tests.csv`, Playwright results in `on.*`, `off.*` and `repeats/`.

## What this does not show

- **Not the whole suite.** The repository holds 611 spec files outside the agents feature. These 264 tests are 33 of them: the 26 Playwright projects that sign in by themselves. The other 578 files were **not tried**: 530 belong to the default project `chromium` (2,809 tests), 48 to projects with needs of their own. Many of them make their own data. An earlier version of this page said they all need the shared demo data; that was wrong. They follow in a wider run.
- **Not unchanged.** Six files of `tests/AXI-1149` ran with `axi-1149-specs.patch` (not committed to the tests): they make people without an organisation, which the product has refused since AXI-2735. The patch also changes some expected answers to those the product gives today (201 to 400, 404 to 400, the text of one refusal) and who assigns a department user.
- **No comparison with a second version.** `REF_API_BASE_URL` pointed at the same stack, and a wrapper around `docker` sent the databases of single stories to it. So the comparisons with a reference stack in AXI-2803, 2805, 2806 and 2807 compare the stack with itself.
- **No record that the containers were down.** They were stopped with `docker stop` before the run and showed as exited after it, but the output was not saved. The wider run saves it.
- The demo accounts and data were made by a script for this run; tenancy checks were on `enforce`, the upload watchdog on 1 minute.

## Repeats

All repeats, on and off, ran on the second stack; for "on" the three containers were started again.

Tests that had not started were started on their own, so that a failure before them no longer stops them; the 8 tests of AXI-2734 ran again with an organisation in which the demo account holds the right (`E2E_2734_ORG_ID`), and all passed.
In the first repeat two tests of AXI-2805 differed: :398 (runs a migration again and expects nothing to change; the first time on a stack it completes the demo roles) and :428 (reads what the tests before it wrote, and had been started without them). Both sides were then repeated in the same way: 11 of 11 passed, on and off (`repeats/*-last.json`).

## The 20 that fail, on both sides

| Tests | Why |
| --- | --- |
| AXI-1149 entitlement:83 | Fault known on main: the group picker is empty for people who aren't platform administrators. Its fix waits for a decision |
| AXI-1149 rbac:55 | Needs a fresh database: the same run exists already from a test before it, so it is reused ("DEDUPED") |
| AXI-2289:88, :131 | Need a fixed snapshot of the demo database |
| AXI-2803:262, AXI-2809:131 | Out of date: later stories allow what they expect to be refused |
| AXI-2805:190 | Finds a profile left by tests before it |
| AXI-2806:302; AXI-2807:449; AXI-2810:491; AXI-2811:328 | Need projects of the demo database with an older kind of profile or plan |
| AXI-2806:344; AXI-2811:352, :371; AXI-2814:377; AXI-2815:298, :369 | Caused by the repeat: started alone, they miss the project that an earlier test of the file makes |
| AXI-2814:302; AXI-2815:274, :405 | Not known. The page doesn't show what the test waits for, with the agents on and off alike |

The causes were found by the comparison of main with the feature branch earlier the same day, where most of these passed once their data was there. This run did not prove each cause again.

## The 15 skipped

A test mailbox (AXI-2315:111), a rehearsal stack with its own accounts (AXI-2827, 4), a throwaway back-end worktree (AXI-1305, 3), a seed directory (AXI-2807:376), an Investigator login (AXI-2809:192), no row to try on (AXI-1149 reads:61), switched off in the test (AXI-2410, 2), an upload that finished before the watchdog (AXI-2549, 2).
