# End-to-end coverage of AXI-3012 to AXI-3018, by acceptance criterion

Felipe, 2026-12-24: "feature must have a full e2e coverage". Every acceptance criterion of the 64 stories was read against the
assertions of the specs, not only their titles. A criterion that is not listed here is covered; `SCENARIOS.md` of each epic
says by which test. Remove a row when its test passes, in the same commit.

## To add

The tests of these rows are written, but have not passed yet: `requirements.spec.ts` of each epic but AXI-3015.
Scenario 11 of AXI-3017 (AXI-3118) waits for the join with axiome-back branch `claude/project-thread-4j5wnr`.

| Epic | Story | Criterion whose test has not passed yet |
| --- | --- | --- |
| AXI-3013 | AXI-3125 | A password-protected report is refused with its reason |
| AXI-3013 | AXI-3132 | A colleague of the same company without access to the project is refused on every route |
| AXI-3014 | AXI-3056 | "twelve patients" is one number; a report written with another tool (AC8) |
| AXI-3014 | AXI-3062 | A right number that cites the wrong table (EC6) |
| AXI-3014 | AXI-3086, AXI-3099 | The events `finding_accepted`, `finding_reassigned`, `qc_report_exported`; the QC report names who decided |
| AXI-3014 | AXI-3308 | An open number asks about its likely cell; coverage and certificate count it as open (FR28, AC14) |
| AXI-3017 | AXI-3118 | A pooled cell with one declared and one verified run; a write to a frozen version is refused |
| AXI-3017 | AXI-3120 | A plan document that a person splits into items, one item mapped to two analyses |
| AXI-3017 | AXI-3122 | A method without a published statement; the index of statements cannot be reached |
| AXI-3017 | AXI-3130, AXI-3121 | The PDF lists each step, status and hash, and a declared run reads as declared in it |
| AXI-3018 | AXI-3135 | Conditions are kept with the version; only declared sentence types are listed; the event |
| AXI-3018 | AXI-3137 | An arm without patients gives no sentence; a template without French offers English only |
| AXI-3018 | AXI-3139, AXI-3142 | One unread cell leaves its sentence out by name; a 40-table section within the time limit |
| AXI-3018 | AXI-3144 | A run that was blocked shows no text in the assistant and names the check |
| AXI-3018 | AXI-3145 | The event of the second upload |

### Not written yet

Found missing on 2026-12-25 while the validation documents were traced to the tests. They are written after the rules are
frozen, with sentences made up for them, never taken from an evaluation set, and run with the next run of the browser tests.

| Epic | Story | Requirement without a test in the browser |
| --- | --- | --- |
| AXI-3014 | AXI-3107 | Numbers whose words lead to no single cell are read against whole table rows; a mismatch only when the row is named (Number Verifier FR24) |
| AXI-3014 | AXI-3107 | A number of a total or of pooled arms is checked from the arms of the row, never when the text gives it to one arm (FR25) |
| AXI-3014 | AXI-3107 | A sentence with clearly more findings than numbers found shows them as open, with that reason; a percentage against its n/N stays a finding (FR26) |
| AXI-3014 | AXI-3107, AXI-3323 | A number that the text narrows to patients, a period or an analysis the row does not have is no mismatch; the word is shown beside the cell (FR27 as changed by FR31) |
| AXI-3014 | AXI-3107, AXI-3308 | A confidentiality, version or invented-data line limits no number; "Results in completers only" does and is named once with the count (FR30, AC16) |
| AXI-3014 | AXI-3107 | Two arms with their results exchanged are never shown as found: mismatches when the arms are named, otherwise open (EC8) |
| AXI-3015 | AXI-3312 | A new version of the checker finds an error in signed text: the finding is there and the person who signed is told; to be added to `new-checker.spec.ts` (certificate FR23) |
| AXI-3015 | AXI-3312 | While the extra check runs the page says "checking"; when it failed, the page says so and it can be started again; the signature stays (certificate EC10) |

Certificate EC7, EC9 and EC11 are written by the validation thread.

## Cannot have one here, and why

| Story | Criterion | Reason |
| --- | --- | --- |
| AXI-3269, AXI-3270 | Signatures from before the story read "not recorded" (EC7); a service, shared or password-less account is refused (EC6) | No route makes such a signature or marks an account as shared or as a service, and an account without a password cannot log in. Tested in the services and on the pages with unit tests |
| AXI-3055 | The add-in installs in Word for Windows, for Mac and by central deployment | Needs those programs and a Microsoft 365 administrator. The pane itself is tested in a browser with a stand-in for Word; it was opened by hand in Word on the web on 2026-12-23 |
| AXI-3059, AXI-3063 | A merge is blocked on GitHub | Needs the secret `EVALS_SETS_TOKEN` in axiome-agents and a pull request. The same gate is tested by its command |
| AXI-3132 | Files land in the tenant's EU bucket | The local stack has one local storage. To be checked in the hosted environment (OQ) |
| AXI-3142 | The answers of a real model | Needs a paid run with Felipe's agreement. Recorded answers are used |
| AXI-3103 | The assisted search for a source | Not built: held back by ruling Q2 |
| AXI-3107 | Recall on the hidden reports | Measured by the evaluation gate, still under its 99% limit; not a browser test |
