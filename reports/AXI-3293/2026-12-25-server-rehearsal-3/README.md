# Third rehearsal of installing the agents and the Word panel on a server (2026-12-25)

`axiome-infra/tests/agents-server-drill.sh`, run in the cloud (Docker, 4 CPUs, 16 GB, cgroup v1) from 10:16 to 10:37 Paris. It starts the server's own compose files, not those of the local stack, and follows `docs/agents-runbook.md`.

**Result: 101 checks passed, none failed (SERVER_DRILL_OK).** The way back to the agents' version before took 58 seconds (limit: 15 minutes).

`tests/agents-images-drill.sh` passed before it for the same commit of axiome-agents, on images it builds itself (IMAGES_DRILL_OK, `images.log`).

Commits of the images: axiome-back bc4d033b, axiome-front 08dda079, axiome-agents 365f7c3b, axiome-bio-compute 4646fce5, axiome-word-addin 38cbb8e0. axiome-infra fd392634 with the correction 319f852 of the rehearsal itself.

## Two earlier tries

The first try (`server-first-try.log`) stopped on two faults of the rehearsal, not of the installation:

1. Step 1 looked for the check of the settings on the server, where it comes only in step 5. The runbook runs it from the clone. The rehearsal now does the same.
2. For the way back it uses an agents version older than any release. That version doesn't have the address `/readyz`, which the server's file asks. The rehearsal now adds it to that old version. This matters for a real way back too: an agents version from before commit 6f1b7b5 can't run with today's server file. None was ever released.

The second try was stopped by hand once the second fault was known.

## Memory

At least 30% must be spare. These are not the peaks of the whole rehearsal: they were read partway through it, and those of the Word panel at its end. The first try that morning (`server-first-try.log`) measured more for some services, most of all the proxy (60 of 128 MB) and the report service (117 of 1,024 MB). All stay under 70%.

| Service | Peak | Limit | Used |
| --- | --- | --- | --- |
| agents | 98 MB | 512 MB | 19% |
| agents-db | 91 MB | 256 MB | 35% |
| agents-egress | 26 MB | 128 MB | 20% |
| unit-host | 83 MB | 1024 MB | 8% |
| memory-migrate | 133 MB | 256 MB | 51% |
| word-panel | 5 MB | 32 MB | 16% |

## What it can't show

AWS itself (roles, parameters, S3, alarms, Terraform), a certificate and a real address, Bedrock, the load of real use, and Word itself showing the panel. The answers of the model are those of the demo model, and those of the guided analysis are recorded.

## Checks

- Step 1: the check of the store misses the login of step 5 only
- Way back of step 1: the settings are the ones of before
- Step 4: the release changes the database: SERVICE=organization-service APPLIED=36 SERVICE=user-service APPLIED=3
- Way back of step 4: the version of main has what was written: {"organizations":1,"workspaces":0}
- Way back of step 4: and people write with it: made organization 31614d73-f1f7-46c7-a431-4e77616b4d66
- Step 4 again: nothing is lost: {"organizations":2,"workspaces":0}
- Step 4: the platform is ready: {"status":"ready","timestamp":"2026-12-25T09:18:03.660Z","services":[{"service":"user","status":"ok","timestamp":"2026-12-25T09:18:03.657Z"},{"service":"event","status":"ok","time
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
- MEMORY agents: peak 98 MB of 512 MB, 19% (files read by it included)
- MEMORY agents-db: peak 91 MB of 256 MB, 35% (files read by it included)
- MEMORY agents-egress: peak 26 MB of 128 MB, 20% (files read by it included)
- MEMORY unit-host: peak 83 MB of 1024 MB, 8% (files read by it included)
- MEMORY memory-migrate: peak 133 MB of 256 MB, 51% (files read by it included)
- Way back of step 9: the container has the setting
- Way back of step 9: no question is taken: a question is refused with 403
- Step 9 again: a question is answered: a question was answered
- AC11: agents is stopped, the platform is ready: {"status":"ready","timestamp":"2026-12-25T09:23:28.655Z","services":[{"service":"user","status":"ok","timestamp":"2026-12-25T09:23:28.654Z"},{"service":"event","s
- AC11: agents is stopped, and it is reported:   FAIL  agents works: not running, not healthy or not reached
- AC11: agents-db is stopped, the platform is ready: {"status":"ready","timestamp":"2026-12-25T09:23:36.039Z","services":[{"service":"user","status":"ok","timestamp":"2026-12-25T09:23:36.036Z"},{"service":"event"
- AC11: agents-db is stopped, and it is reported:   FAIL  agents-db works: not running, not healthy or not reached
- AC11: agents-egress is stopped, the platform is ready: {"status":"ready","timestamp":"2026-12-25T09:23:57.914Z","services":[{"service":"user","status":"ok","timestamp":"2026-12-25T09:23:57.907Z"},{"service":"ev
- AC11: agents-egress is stopped, and it is reported:   FAIL  agents-egress works: not running, not healthy or not reached
- AC11: unit-host is stopped, the platform is ready: {"status":"ready","timestamp":"2026-12-25T09:24:00.033Z","services":[{"service":"user","status":"ok","timestamp":"2026-12-25T09:24:00.028Z"},{"service":"event"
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
- AC7: it took 58 seconds, at most 900
- AC7: the older agents run on the newer database: migrations_unknown_to_this_build
- AC7: and answer a question: a question was answered
- AC7: what was written before is there: {"proposals":5,"notes":3,"papers":1,"documents":1,"deliveries":1}
- AC7: and what was written without the agents: {"organizations":4,"workspaces":2,"projects":5,"datasets":2}
- AC7: forward again, a question is answered: a question was answered
- AC16: the agents run out of memory and start again
- AC16: no run hangs after it: runs: completed after Resume, completed after Resume, completed after Resume, completed after Resume
- AC16: the report service runs out of memory during a check, and starts again
- AC16: the check was interrupted by it: Verification run 1fe4e2e1-3bd1-420b-9243-606f1d1fa233, attempt 1: REPORT_VERIFIER_UNAVAILABLE (Error), will retry
- AC16: its second attempt completes: the check is completed
- AC16: no run hangs after the agents were replaced: runs: completed after Resume, completed after Resume, completed after Resume, completed
- AC16: a check begins while the report service is away: Verification run 1f495cd7-dc74-4666-bd21-d7b0a8d1a714, attempt 1: REPORT_VERIFIER_UNAVAILABLE (Error), will retry
- AC16: it completes once the service is replaced: the check is completed
- AC17: agent routes say that the agents are away: an agent route answers 503
- AC17: proposals, notes, papers and reports can be read: {"proposals":5,"notes":3,"papers":1,"documents":1,"deliveries":1}
- AC7: the version of main has what was written, after the agents were used: {"organizations":4,"workspaces":2,"projects":5,"datasets":2}
- AC7: and people work with it: made project 6eaf60ad-feb2-4b22-872e-b70821571b93
- AC7: forward again, nothing is lost: {"organizations":4,"workspaces":2,"projects":6,"datasets":2}
- AC17: turned on again, with what was there: {"proposals":5,"notes":3,"papers":1,"documents":1,"deliveries":1}
- AC17: and a question is answered: a question was answered
- Before the panel: the platform answers over HTTPS: PASS  the application (/): DENY
- AC3: without the panel no page may be shown in a frame: FAIL  the panel (/word-panel/taskpane.html): 200, DENY
- AC14: Caddy answers after the release: PASS  the application (/): DENY
- AC14: Microsoft's addresses may show the panel, nobody any other page: WORD_PANEL_CHECK_OK
- The panel says its version: {"build_sha":"38cbb8e0b0cd2c998a1417ae49be3f5d2c0d0a06"}
- A second release replaces the panel
- and leaves Caddy alone
- and the pages are as before: WORD_PANEL_CHECK_OK
- Rules that Caddy refuses change nothing, also after Caddy starts again: WORD_PANEL_CHECK_OK
- Way back to the version before: the panel is replaced
- and the pages are as before: WORD_PANEL_CHECK_OK
- A release of the platform keeps the panel: WORD_PANEL_CHECK_OK
- MEMORY word-panel: peak 5 MB of 32 MB, 16% (files read by it included)
- The panel is stopped, the platform is ready: PASS  the application (/): DENY
- Way back: the platform answers: PASS  the application (/): DENY
- Way back: the panel is gone, and no page may be shown in a frame: FAIL  the panel (/word-panel/taskpane.html): 200, DENY
