# Fourth rehearsal of installing the agents and the Word panel on a server (2026-12-25)

`axiome-infra/tests/agents-server-drill.sh`, run in the cloud (Docker, 4 CPUs, 16 GB) from 18:54 to 19:16 Paris. It starts the server's own compose files, not those of the local stack, and follows `docs/agents-runbook.md`.

**Result: passed, none failed (SERVER_DRILL_OK), 105 checks.** The way back to the agents' version before took 57 seconds (limit: 15 minutes).

New since the third: the Word panel is on its own address (`word.<address>`), and the administrator's password is changed on the running server with the script that `scripts/reset-admin-password.sh` runs there (AXI-3378): the new one signs in, the one before does not, and a release keeps it.

Commits of the images: axiome-back c457ec2d, axiome-front cd2f1a0c, axiome-agents 08af3df, axiome-word-addin e456785. They are the images of the final whole run; `agents-images-drill.sh` was not repeated for them. "Before" is axiome-back 7eaa85df (`main`) and an agents version older than any release.
axiome-infra: started at 8d04105. While it ran, the check of the panel's address and the script that makes Caddy's file were replaced by those of 9bae6a4, so its Word part used the later ones.

## The try before it

`server-first-try.log`, from 18:17 Paris, failed in the Word panel part. Everything before that part passed.

1. **The check after a release raised a false alarm.** Since this morning the application's pages on `main` also say that only the application itself may show them in a frame (AXI-3292). The check expected the older answer alone. It would have failed after every real installation. Corrected, reviewed by an independent agent, and corrected again after that review.
2. **The rehearsal's bad rule was no longer bad.** It added a line behind the panel's rules. Since the panel has an address of its own, Caddy accepts such a line. The rehearsal now uses a rule that Caddy refuses, and the script refuses a line beside the panel's block.

## Memory

At least 30% must be spare.

| Service | Peak | Limit | Used |
| --- | --- | --- | --- |
| agents | 101 MB | 512 MB | 19% |
| agents-db | 89 MB | 256 MB | 34% |
| agents-egress | 29 MB | 128 MB | 22% |
| unit-host | 91 MB | 1024 MB | 8% |
| memory-migrate | 134 MB | 256 MB | 52% |
| word-panel | 4 MB | 32 MB | 15% |

## What it can't show

AWS itself (roles, parameters, S3, alarms, Terraform; the password's place in the store is played by a stand-in), a certificate and a real address, Bedrock, the load of real use, and Word itself showing the panel. The answers of the model are those of the demo model.

## Checks

- Step 1: the check of the store misses the login of step 5 only
- Way back of step 1: the settings are the ones of before
- Step 4: the release changes the database: SERVICE=organization-service APPLIED=36 SERVICE=user-service APPLIED=3
- Way back of step 4: the version of main has what was written: {"organizations":1,"workspaces":0}
- Way back of step 4: and people write with it: made organization 0df68154-5b7d-4547-a2a7-1c4ab2a6acc0
- Step 4 again: nothing is lost: {"organizations":2,"workspaces":0}
- Step 4: the platform is ready: {"status":"ready","timestamp":"2026-12-25T17:56:52.034Z","services":[{"service":"user","status":"ok","timestamp":"2026-12-25T17:56:52.031Z"},{"service":"event","status":"ok","timestamp":"2026-12-25
- Step 4: agent routes say that the agents are away: an agent route answers 503
- Step 5: no required setting is missing: OK: every required setting is there
- Way back of step 5: a release of the platform works without the agents: an agent route answers 503
- AC2, step 6: agents-check.sh passes each of its 11 points
- Step 7: the command that joins the logins works as written
- Step 7: proposals, notes, papers and reports are there: {"proposals":3,"notes":3,"papers":1,"documents":1,"deliveries":1}
- Way back of step 7: the memory of the organisation is closed: the notes answer 503
- Way back of step 7: opened again, everything is there: {"proposals":3,"notes":3,"papers":1,"documents":1,"deliveries":1}
- AC18: the audit log holds what people did and an agent run: 26 entries of the workspace, 13 of agent runs, 5 of them of completed ones
- AC18: no notice of an agent run waits for the audit log
- agents reach the gateway
- agents reach their database
- agents reach the proxy
- agents do not reach drill-postgres 5432
- agents do not reach mongo 27017
- agents do not reach rabbitmq 5672
- agents do not reach redis 6379
- agents do not reach organization-service 3004
- agents do not reach user-service 3002
- agents do not reach drill-files 9000
- agents do not reach unit-host 8110
- agents do not reach 1.1.1.1 443
- the report service does not reach gateway 3000
- the report service does not reach agents 8100
- the report service does not reach agents-db 5432
- the report service does not reach agents-egress 3128
- the report service does not reach drill-postgres 5432
- the report service does not reach 1.1.1.1 443
- the proxy refuses an address that is not Bedrock: HTTP/1.1 403 Forbidden
- AC2: the whole check of the local stack passes on the server's files: ok    The administrator sees the run and can turn agents off: and on again
- AC4: the proxy carries 50 calls at once: 50 tunnels
- MEMORY agents: peak 101 MB of 512 MB, 19% (files read by it included)
- MEMORY agents-db: peak 89 MB of 256 MB, 34% (files read by it included)
- MEMORY agents-egress: peak 29 MB of 128 MB, 22% (files read by it included)
- MEMORY unit-host: peak 91 MB of 1024 MB, 8% (files read by it included)
- MEMORY memory-migrate: peak 134 MB of 256 MB, 52% (files read by it included)
- Way back of step 9: the container has the setting
- Way back of step 9: no question is taken: a question is refused with 403
- Step 9 again: a question is answered: a question was answered
- AC11: agents is stopped, the platform is ready: {"status":"ready","timestamp":"2026-12-25T18:01:55.567Z","services":[{"service":"user","status":"ok","timestamp":"2026-12-25T18:01:55.565Z"},{"service":"event","status":"ok","times
- AC11: agents is stopped, and it is reported:   FAIL  agents works: not running, not healthy or not reached
- AC11: agents-db is stopped, the platform is ready: {"status":"ready","timestamp":"2026-12-25T18:02:02.885Z","services":[{"service":"user","status":"ok","timestamp":"2026-12-25T18:02:02.880Z"},{"service":"event","status":"ok","ti
- AC11: agents-db is stopped, and it is reported:   FAIL  agents-db works: not running, not healthy or not reached
- AC11: agents-egress is stopped, the platform is ready: {"status":"ready","timestamp":"2026-12-25T18:02:24.544Z","services":[{"service":"user","status":"ok","timestamp":"2026-12-25T18:02:24.541Z"},{"service":"event","status":"ok"
- AC11: agents-egress is stopped, and it is reported:   FAIL  agents-egress works: not running, not healthy or not reached
- AC11: unit-host is stopped, the platform is ready: {"status":"ready","timestamp":"2026-12-25T18:02:26.344Z","services":[{"service":"user","status":"ok","timestamp":"2026-12-25T18:02:26.339Z"},{"service":"event","status":"ok","ti
- AC11: unit-host is stopped, and it is reported:   FAIL  unit-host works: not running, not healthy or not reached
- AC2, step 6: agents-check.sh passes each of its 11 points
- AC5: the agents were not touched by a platform release
- AC5: agent routes answer after it: a question was answered
- AC5: a release of the agents replaces them
- AC5: and leaves the gateway alone
- AC5: a question is answered by the new version: a question was answered
- AC6: the platform's migration fails, the version before serves: a question was answered
- AC6: a memory migration fails, the version before serves: a question was answered
- AC6: the agents' migration fails, the version before serves: a question was answered
- Step 6: with the agents there, a version from before them is refused: a question was answered
- AC7: it took 57 seconds, at most 900
- AC7: the older agents run on the newer database: migrations_unknown_to_this_build
- AC7: and answer a question: a question was answered
- AC7: what was written before is there: {"proposals":5,"notes":3,"papers":1,"documents":1,"deliveries":1}
- AC7: and what was written without the agents: {"organizations":4,"workspaces":2,"projects":5,"datasets":2}
- AC7: forward again, a question is answered: a question was answered
- AC16: the agents run out of memory and start again
- AC16: no run hangs after it: runs: completed after Resume, completed after Resume, completed after Resume, completed after Resume
- AC16: the report service runs out of memory during a check, and starts again
- AC16: the check was interrupted by it: Verification run 1da290fb-8523-40f3-8cda-ce81a99024fc, attempt 1: REPORT_VERIFIER_UNAVAILABLE (Error), will retry
- AC16: its second attempt completes: the check is completed
- AC16: no run hangs after the agents were replaced: runs: completed after Resume, completed after Resume, completed after Resume, completed
- AC16: a check begins while the report service is away: Verification run 2ede37e8-09c9-4bf2-9769-c1f89b522c5a, attempt 1: REPORT_VERIFIER_UNAVAILABLE (Error), will retry
- AC16: it completes once the service is replaced: the check is completed
- AC17: agent routes say that the agents are away: an agent route answers 503
- AC17: proposals, notes, papers and reports can be read: {"proposals":5,"notes":3,"papers":1,"documents":1,"deliveries":1}
- AC7: the version of main has what was written, after the agents were used: {"organizations":4,"workspaces":2,"projects":5,"datasets":2}
- AC7: and people work with it: made project 33f11335-87bb-4f91-b24d-dda489063d07
- AC7: forward again, nothing is lost: {"organizations":4,"workspaces":2,"projects":6,"datasets":2}
- AC17: turned on again, with what was there: {"proposals":5,"notes":3,"papers":1,"documents":1,"deliveries":1}
- AC17: and a question is answered: a question was answered
- Before the panel: the platform answers over HTTPS: PASS  the application (https://localhost:32870/): DENY
- AC3: without the panel no page may be shown in a frame: curl: (35) OpenSSL/3.5.10: error:0A000438:SSL routines::tlsv1 alert internal error
- AC14: Caddy answers after the release: PASS  the application (https://localhost:32872/): DENY
- AC14: Microsoft's addresses may show the panel, nobody any other page: WORD_PANEL_CHECK_OK
- The panel says its version: {"build_sha":"e45678564c0447293151ebb6ec9f4f58a33ac786"}
- A second release replaces the panel
- and leaves Caddy alone
- and the pages are as before: WORD_PANEL_CHECK_OK
- Rules that Caddy refuses change nothing, also after Caddy starts again: WORD_PANEL_CHECK_OK
- Way back to the version before: the panel is replaced
- and the pages are as before: WORD_PANEL_CHECK_OK
- A release of the platform keeps the panel: WORD_PANEL_CHECK_OK
- MEMORY word-panel: peak 4 MB of 32 MB, 15% (files read by it included)
- The panel is stopped, the platform is ready: PASS  the application (https://localhost:32874/): DENY
- Way back: the platform answers: PASS  the application (https://localhost:32876/): DENY
- Way back: the panel is gone, and no page may be shown in a frame: curl: (35) OpenSSL/3.5.10: error:0A000438:SSL routines::tlsv1 alert internal error
- Before: the administrator signs in: 200
- The script changes the password and signs in with it: login check: 200
- The password before opens nothing: 401
- It stays the new one after a release: 200
