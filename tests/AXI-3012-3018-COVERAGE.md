# End-to-end coverage of AXI-3012 to AXI-3018, by acceptance criterion

Felipe, 2026-12-24: "feature must have a full e2e coverage". Every acceptance criterion of the 64 stories was read against the
assertions of the specs, not only their titles. A criterion that is not listed here is covered; `SCENARIOS.md` of each epic
says by which test. Remove a row when its test passes, in the same commit.

## To add

The tests of these rows are written, but have not passed yet: `requirements.spec.ts` of each epic, `signing-identity.spec.ts` and
`recut-and-signoff.spec.ts` for the signatures of AXI-3015, `word-pane.spec.ts` for AXI-3016.
Scenario 11 of AXI-3017 (AXI-3118) waits for the join with axiome-back branch `claude/project-thread-4j5wnr`.

| Epic | Story | Criterion whose test has not passed yet |
| --- | --- | --- |
| AXI-3013 | AXI-3123 | A table with decimal commas |
| AXI-3013 | AXI-3125 | A password-protected report is refused with its reason |
| AXI-3013 | AXI-3127 | A corrupted RTF is refused; a table that fails a cross-check is partial, with no value in an unread cell |
| AXI-3013 | AXI-3127, AXI-3133 | 300 tables are read within the time limit |
| AXI-3013 | AXI-3131 | A results file of unknown structure is partial, with reasons |
| AXI-3013 | AXI-3132 | A colleague of the same company without access to the project is refused on every route |
| AXI-3013 | AXI-3136, AXI-3138 | The seven events of the report space, ids only |
| AXI-3014 | AXI-3056 | "twelve patients" is one number; a report written with another tool (AC8) |
| AXI-3014 | AXI-3062 | A right number that cites the wrong table (EC6) |
| AXI-3014 | AXI-3086, AXI-3099 | The events `finding_accepted`, `finding_reassigned`, `qc_report_exported`; the QC report names who decided |
| AXI-3015 | AXI-3020 | Added, removed and moved rows; two deliveries of 300 tables compared in under 2 minutes with the same hash twice |
| AXI-3015 | AXI-3022, AXI-3029 | The events `recut_impact_opened`, `table_pairing_confirmed`, `section_signed_off`, `verification_certificate_issued` |
| AXI-3015 | AXI-3023 | The refusal of an agent is in the audit log |
| AXI-3015 | AXI-3269, AXI-3270 | Address, password and meaning for every signature; name, meaning and time on section, history, certificate, PDF and JSON; the pause after five refusals; a password the holder did not choose (EC6, EC8, AC10, AC11) |
| AXI-3015 | AXI-3269, AXI-3273 | Whoever finds a session open cannot change the address or the password, and cannot sign |
| AXI-3016 | AXI-3065 | A 300-page report in the pane |
| AXI-3016 | AXI-3070 | A protected document: the pane only reads and adds nothing |
| AXI-3016 | AXI-3070, AXI-3076 | The events `word_finding_selected`, `word_finding_accepted`, `word_recheck_started` |
| AXI-3017 | AXI-3118 | A pooled cell with one declared and one verified run; a write to a frozen version is refused |
| AXI-3017 | AXI-3120 | A plan document that a person splits into items, one item mapped to two analyses |
| AXI-3017 | AXI-3122 | A method without a published statement; the index of statements cannot be reached |
| AXI-3017 | AXI-3130, AXI-3121 | The PDF lists each step, status and hash, and a declared run reads as declared in it |
| AXI-3018 | AXI-3135 | Conditions are kept with the version; only declared sentence types are listed; the event |
| AXI-3018 | AXI-3137 | An arm without patients gives no sentence; a template without French offers English only |
| AXI-3018 | AXI-3139, AXI-3142 | One unread cell leaves its sentence out by name; a 40-table section within the time limit |
| AXI-3018 | AXI-3144 | A run that was blocked shows no text in the assistant and names the check |
| AXI-3018 | AXI-3145 | The event of the second upload |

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
