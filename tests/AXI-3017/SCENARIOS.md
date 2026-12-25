# AXI-3017 — Number Passport

Requirements: the feature doc of epic AXI-3017 in `axiome-docs`. All data is invented.

**Results of 2026-12-25, one run of the whole folder**, 13:19, one worker: axiome-back 62208656, axiome-front 1d13ec03, axiome-agents 258f422, axiome-bio-compute 9796af9 with its **test** record, tests at 4469074.

| Stack | Passed | Failed | Skipped |
| --- | --- | --- | --- |
| Test records accepted | 53 | 0 | 4 |
| Test records not accepted (scenario 14) | 2 | 0 | 0 |
| A record of one study (scenario 14) | 1 | 0 | 1 |

The preparation step (the signer's own password) passed three times and is not counted. The four skipped ones: the two tests of scenario 14, which pass on the other two stacks; scenario 18, because this run had no `WEB_CONTAINER`; and AC14, which needs a licensed SAS. The one skipped with the record of one study needs a version frozen before, and passed on the stack above it.

Older results. Results of 2026-12-24, all with axiome-back 96b9346f, axiome-front 92c82681 and axiome-agents 22dcaeb. Every test passed in its last run, but for AC14, which is skipped. No single run had all of them green:

| File | Last run | Tests at | Result |
| --- | --- | --- | --- |
| `sas-runs.spec.ts` | 17:46, whole folder | 29da873 (unchanged since) | all passed, 1 skipped (AC14) |
| `sas-run-edges.spec.ts` | 18:22 | d5fa1a8 | 12 passed |
| `number-passport.spec.ts`, before its five tests with a record moved to `number-passport-record.spec.ts` | 18:43 | a5ff1c5 | 13 passed |

The whole run of 17:46 gave 46 passed, 1 failed, 1 skipped. The failure was in the data and in one assertion of the test of a log delivered again; it passed at 18:22. At 18:22 the first passport test failed: its helper asked for an export before the result of the run was registered (409). The helper waits since a5ff1c5.

Since then all of these ran on the joined branches (2026-12-25, above), but for scenario 18.

Results of the other branch, before the join, 2026-12-24, axiome-back d06e0548, axiome-front d1cf9d78. The preparation step (the signer's own password) passed in both runs and is not counted.

| bio-compute | Validation record | Run | Passed | Failed | Skipped |
| --- | --- | --- | --- | --- | --- |
| c60725fd | the published record of that version | scenarios 1 to 10 of that file | 9 (1 to 9) | 1 (10) | 0 |
| b40148e, without `BUILD_SHA` | none for that version | scenario 10 only | 1 | 0 | 0 |

**No single version of bio-compute passes the whole file with a really published record.** c60725fd has one, but sends no hash of a run's output (that came with
AXI-2961), and without it an identical result cannot be told from a new one: scenario 10 fails. The other version with a
published record, d202fe85, is older and sends no hash either (read in the code, not run). The later code sends the hash, but has no published record, which scenarios 1, 4, 5, 6 and 7 need.
Since 2026-12-25 (AXI-3333, EC24) a record that does not state its kind counts for nobody. So these two records no longer serve
those scenarios: they need a record of kind `release`, or a full test record with the setting on.

## Run

`npx playwright test --project=reports-agents-local --workers=1 --trace off tests/AXI-3017`, with `BASE_URL`, `API_BASE_URL` and
`AGENTS_LOCAL_PASSWORD` of the stack. A reviewer approves the rule STAT-MANN-WHITNEY-U once on a new stack (Rules page); the tests launch the plan of the study themselves.
bio-compute needs `BUILD_SHA`, or no run can name the version that made it. c60725fd takes the key of the job tokens as `BIO_COMPUTE_JWT_SECRET`. The PDF tests need `pdftotext`.

Scenarios 11 and 12 also need `AXIOME_AGENTS_DIR` (the SAS macro).

**Test record.** Scenarios 1, 4, 5, 6 and 7 also need a validation record of the very version of bio-compute that runs, and a backend that accepts test records. "Method
validation: Verified", and "proven end to end" with it, are therefore proven with a **test record** only, and every screen, PDF and certificate says so (AXI-3333). To give a stack one:

1. In a clean checkout of axiome-bio-compute at the commit the stack runs (its `BUILD_SHA`; the commit must contain AXI-3333, or the record states no kind and is refused):
   `scripts/validation/statement/release.sh --docs-root <axiome-docs> --publish-root <folder>`. Without `--study`: a record of one study never counts.
   The script writes a record of the kind `test`; only the publishing workflow writes a `release`.
2. Serve `<folder>` as `/r-equivalence` of the web server (a read-only mount on `/usr/share/nginx/html/r-equivalence`).
   The web server must be able to read it: the script writes files for their owner only, so run `chmod -R a+rX <folder>`. Without it the server answers 403 and the step stays missing.
3. Start the organization service with `REPORT_PASSPORT_TEST_RECORDS=allowed`. For test stacks only: never in a file for staging or production.

The record is not a published statement and is in no repository.

**A record that is ready.** Made on 2026-12-24 with the command above for axiome-bio-compute `9796af9b7d0bb4583565f4a64033b6c1d9e4469b`, 61 methods. The method records came from axiome-docs `3c30538d`, a commit of our
branch made on top of docs main, not docs main itself. On Felipe's laptop it is in `/home/felipe/dev/axiome-agents-work/sas-runs/stack/statement/kind`. A stack can use it only when it runs exactly that commit; with
any other engine "missing" is the right answer. For another engine, make a record as above: about six minutes and 1.4 GB. During it the comparison with R prints exit code 1 because of three
known differences of `stats.cutoff_maxstat`; the script goes on, and the record states them.

**A record that must not count.** Scenario 14 runs on the same stack started again: with the setting left out (`PASSPORT_REFUSED_RECORD=only_test_record`), then with the setting on and a record of
one study, made with `--study` (`PASSPORT_REFUSED_RECORD=only_study_record`). `PASSPORT_FROZEN_FILE`, the same path for the run of `number-passport-record.spec.ts` and the one after it, lets
the second read the version that the first froze.
Not tested in a browser: a published release (only the publishing workflow can make one, and a test must not forge one) and a record without a kind, which never counts (no engine of today has the
commit of the two old ones). Both are tested against a real database in axiome-back: `record-kind.livedb-spec.ts`, UT-REPORT-3333-101 and 103.

**What runs without a record.** `number-passport.spec.ts` (scenarios 2, 3 and 8 to 13) needs no validation record, and each of its tests runs on its own: a failure stops none of
the others. `number-passport-record.spec.ts` (scenarios 1, 4, 5, 6 and 7) is one chain that needs the record; without it, its first test fails and the rest do not run.
Each file makes its own analysis, run, table and report (`harness/number.ts`).

**Scenario 18** changes the published records that the web server gives: `WEB_CONTAINER` is the name of its container.

## Scenarios

| # | What a person sees | Stories and requirements | Items | Automation |
| --- | --- | --- | --- | --- |
| 1 | A number of an Axiome table leads to its cell, run, data and validation record (test record) | AXI-3118, AXI-3119, AXI-3122 | SI-088, SI-091, SI-093 | `number-passport-record.spec.ts` |
| 2 | A wrong number shows its cell and nothing beyond it, and the figures are the same twice | AXI-3118 (NFR3) | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 3 | A table changed after its export loses its run and its data | AXI-3119 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 4 | The plan of the study is used, an item is mapped with its departure, and the number is proven end to end (test record) | AXI-3120 | SI-088, SI-091, SI-093 | `number-passport-record.spec.ts` |
| 5 | The card shows five verified steps within a second, and the header the three figures (test record) | AXI-3126, AXI-3124 | SI-088, SI-091, SI-093 | `number-passport-record.spec.ts` |
| 6 | The passports of chosen numbers become a PDF, and a certificate carries the three figures (test record) | AXI-3130 | SI-088, SI-091, SI-093 | `number-passport-record.spec.ts` |
| 7 | A frozen version keeps its chain when the plan changes afterwards (test record) | AXI-3118 | SI-088, SI-091, SI-093 | `number-passport-record.spec.ts` |
| 8 | A run outside Axiome is declared, and is never shown as verified | AXI-3121 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 9 | A reader who may not open the study of a run sees that the step is verified and nothing of the run | AXI-3124 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 10 | A newer result of the same analysis puts a banner on the draft, an identical one does not | AXI-3128 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 11 | A table with an Axiome run and a declared SAS run lists both, and is never more proven than the weaker one | AXI-3118, AXI-3218 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 12 | A changed Axiome table with a declared SAS run says so on the card, in the PDF and on the certificate; a frozen version is unchanged | AXI-3303 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 13 | An altered lineage file, or that of another export, beside an untouched export, or a changed table without its lineage file, says nothing of a change and proves nothing | AXI-3303 | SI-088, SI-091, SI-093 | `number-passport.spec.ts` |
| 14 | A test record while the setting is off, or a record of one study, leaves the method step missing and says why; a version frozen before keeps its chain | AXI-3333 | SI-088, SI-091, SI-093 | `number-passport-record-refused.spec.ts` |
| 15 | A table that rests on an Axiome run and on a declared one lists both, and the step reads “Declared”. | AXI-3118 (EC1) | SI-088, SI-091, SI-093 | `requirements.spec.ts` |
| 16 | The chain of a frozen version is refused a change, and the next version takes it | AXI-3118 | SI-088, SI-091, SI-093 | `requirements.spec.ts` |
| 17 | A person splits a plan document into items, and an item answered by two analyses lists both with the departure | AXI-3120 | SI-088, SI-091, SI-093 | `requirements.spec.ts` |
| 18 | A method without a published record and records that cannot be read are two different gaps, and neither counts | AXI-3122 | SI-088, SI-091, SI-093 | `requirements.spec.ts` |
| 19 | The PDF gives each step its status and its hash, and a declared run reads as declared | AXI-3130, AXI-3121 | SI-088, SI-091, SI-093 | `requirements.spec.ts` |

## SAS runs (AXI-3216 to AXI-3221)

No real SAS log was available: every log, program and record is synthetic (`harness/sas.ts`, `harness/edges.ts`). These tests show how Axiome
treats that wording, not that SAS writes it. They also need `AXIOME_AGENTS_DIR` (the macro) and `AGENTS_LOCAL_DOCKER=1` with
`AGENTS_LOCAL_COMPOSE_PROJECT` for the tests that query the database or stop the reader. The result is that of the last run of the file, named at the top.

R = `sas-runs.spec.ts`, E = `sas-run-edges.spec.ts`, P = `number-passport.spec.ts` or `number-passport-record.spec.ts`.

| Story | Criterion | End-to-end test | Result |
| --- | --- | --- | --- |
| AXI-3216 | AC8, FR17 a complete log gives its facts | R "a complete log gives its program, date…" |Passed |
| AXI-3216 | AC8, EC10, EC11, EC14 a cut, diverted, foreign, double or unreadable log gives fewer facts | R "a log that is cut off, diverted…"; E "a log sent elsewhere", "saved from SAS Studio". Of a log of two sessions only the reason not to propose it is shown end to end; its facts: `test_run_evidence.py` |Passed |
| AXI-3216 | EC12 data lines, NOSOURCE | E "a program with data lines", "a run with NOSOURCE" |Passed |
| AXI-3216 | EC13 reads that cannot be named | R "PROC SQL". The other reasons take the same path: every procedure and form that EC13 names is a unit test of the reader (`test_run_evidence.py`) |Passed |
| AXI-3216 | NFR4 same files, same facts | E "the same files read again" |Passed |
| AXI-3216 | NFR5 300 logs in under 5 minutes | E "300 logs, 300 programs and 300 tables" |Passed |
| AXI-3216 | NFR6 no line of a log leaves the file | R "a patient value…", "a reading is kept…" (with the service logs), and the PDF |Passed |
| AXI-3217 | AC9, EC16 a failed reading leaves the tables usable | R "evidence that cannot be read…". Not shown end to end: an unread RTF file (UT-REPORT-3218-017 and 018) and a delivery too large for one reading (UT-REPORT-3217-002 and 006) |Passed |
| AXI-3217 | FR24 a reading is kept, never changed, not stored twice | R "a reading is kept…"; E "the same files read again" |Passed |
| AXI-3218 | AC10, FR18, D9 evidence that agrees backs a run, never verifies it | R "evidence that agrees backs a run…"; FR7 "the database refuses…" |Passed |
| AXI-3218 | AC11 one contradiction keeps it declared | R three tests: errors, date, changed table |Passed |
| AXI-3218 | AC12, FR21 the fourth figure is that of a count by hand | R "evidence that agrees…", the PDF, the certificate |Passed |
| AXI-3218 | AC12 a certificate issued before the change is unchanged | R "a certificate issued before the fourth figure existed…" (a certificate with the content of the earlier release is put into the test database) |Passed |
| AXI-3218 | EC17, NFR2 a frozen version keeps the evidence of its day | R "a certificate and its version keep…" (a changed role). Not shown end to end: a file found to be a listing after the freeze (its dated part: UT-REPORT-3217-077, on a database) |Passed |
| AXI-3218 | FR19 the data only by D10, the plan and the method never | R "evidence that agrees…", "PROC SQL" |Passed |
| AXI-3218 | EC15 two files of one name | E "of two delivered files of one name"; the original in another delivery: E "a changed table in a later delivery…" |Passed |
| AXI-3218 | EC18 log and program in different deliveries | E "a program that came in another delivery" |Passed |
| AXI-3218 | EC19 several logs | E "of several logs" |Passed |
| AXI-3219 | AC10, AC11, FR20, FR26 the card gives every check and the limit | R two tests of the card, and the PDF |Passed |
| AXI-3219 | FR21 the header has the fourth figure | R "the card says backed by evidence…" |Passed |
| AXI-3219 | EC16 evidence not read, or failed | R "evidence that cannot be read…". Not shown end to end: a file whose role is "other" (UT-REPORT-3218-019) |Passed |
| AXI-3219 | EC20 a macro that nobody calls | E "a program that only defines a macro" |Passed |
| AXI-3219 | EC21 the form says what is compared | E "the form says…" |Passed |
| AXI-3220 | AC13, FR22 registered only when confirmed, in that name | R "runs are registered when a person confirms them…" |Passed |
| AXI-3220 | FR22 changed since it was shown; EC22 already registered, namesake, the same log delivered again | R "a log whose files changed…", "a log that is cut off…"; E "a changed table in a later delivery…" |Passed |
| AXI-3220 | FR25 events, `logs` and `form` | R "runs are registered…"; P "a run outside Axiome is declared" |Passed |
| AXI-3221 | FR23 a record of the macro is read and used | R "a record of the macro…" (the record is written by the test) |Passed |
| AXI-3221 | AC14 the macro run in SAS 9.4 M6 or later | None: needs a licensed SAS session, and none is available. The story stays In Review | Not possible here |
| AXI-3303 | AC15, FR27, EC23 a table that is not its Axiome export is named on the card, in the PDF and on the certificate; a frozen version is unchanged | P "a changed Axiome table with a declared SAS run…", "an altered lineage file or that of another export…". Not shown end to end: an export of another workspace (UT-REPORT-3119-101, on a database) and one table exported twice (UT-REPORT-3303-004) |Passed |
| AXI-3331 | AC16, FR28 a download is logged in the workspace that owns the report | `passport-download-audit.spec.ts` "a person of two workspaces downloads passports from the other one…" | Passed twice on 2026-12-24 (axiome-back 4baedf42, axiome-front c0a0afe2, tests f2deedd), before the merge with AXI-3269; passed again on 2026-12-25 on the joined branches |
| AXI-3352 | NFR7, EC25 a log with a line that is too long is not used, and says so | R "a log that is cut off, diverted…" (a line of 64,000 spaces). On the card and in the PDF: one unit test each that every reason has its words (UT-FE-REPORT-3219-001 and the words table of the PDF) | Passed on 2026-12-25 |
| AXI-3352, AXI-3353 | NFR8 the time grows in proportion to the size | Not shown end to end: a time measured on a shared laptop proves nothing. The work is counted, or the time compared for one and two sizes: UT-AG-INGEST-238 to 249, UT-REPORT-3353-001 and 002 | Unit tests |
| AXI-3358 | EC26 more checksum lists than a run may have: proposed with those that matter, the number left out is said, and the checks are as good as with all | E "a delivery with more checksum lists…". Not shown end to end: more than 199 programs in one log (UT-REPORT-3358-004) | Passed on 2026-12-25 |
| AXI-3358 | EC27 the proposals of many logs come in pages | E "the evidence of 300 logs…". Not shown end to end: a page that ends at 50,000 pairs or 1,000 other logs (UT-REPORT-3358-007, 008 and 011) | Passed on 2026-12-25 |
| AXI-3365, AXI-3367 | NFR8 a large passport does not hold up other requests; EC28 a chain that cannot be stored in time is refused with its reason | Not shown end to end: how long others wait depends on how busy the computer is, and the refusal comes only after 45 s of storing. The turns are counted in unit tests, the refusal is tested on a database, the words in the app in a unit test (UT-FE-REPORT-3367-001) | Unit and database tests |
| AXI-3370 | NFR3, EC29 a passport, a PDF and a certificate each tell of one single chain | Not shown end to end: the chain has to change between two queries of one read, and no browser test can time that. A database test changes it at that moment: UT-REPORT-3370-100 to 103. All other tests of this folder read passports the new way | Unit and database tests |
