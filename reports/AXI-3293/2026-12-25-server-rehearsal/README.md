# Rehearsal of installing the agents on a server (2026-12-25)

`axiome-infra/tests/agents-server-drill.sh`, run in the cloud (Docker 4 CPUs, 16 GB, cgroup v1) from 07:12 to 07:22 Paris. It starts the server's own compose files, not those of the local stack, and follows `docs/agents-runbook.md`.

**Result: 43 checks passed, none failed (SERVER_DRILL_OK).** The way back to the version before took 46 seconds (limit: 15 minutes). `tests/mongo-replica-set-drill.sh` passed too (MONGO_DRILL_OK, `mongo.log`).

Commits: axiome-back 430980ea, axiome-front 305111b6, axiome-agents 1664904d, axiome-bio-compute b19a4223, axiome-infra 1e12cc03.

A first rehearsal the same night failed and led to the corrections of FR2, FR6, FR11 and FR19: a failed migration took the platform down, no entry reached the audit log, three services never counted as healthy.

What it cannot show: AWS itself (roles, parameters, S3, alarms, Terraform), a certificate and a real address, Bedrock, and the memory of the real server. The answers of the model are those of the demo model, and those of the guided analysis are recorded.

## Checks

- Step 4: the platform is ready: {"status":"ready","timestamp":"2026-12-25T06:13:40.755Z","services":[{"service":"user","status":"ok","timestamp":"2026-12-25T06:13:40.750Z"},{"service":"event","status":"ok","timestamp":"2026-12-25T06:13:40.748Z"},{"service
- Step 4: agent routes say that the agents are away: an agent route answers 503
- Step 5: no required setting is missing: OK: every required setting is there
- AC2, step 6: agents-check.sh passes for each service:   PASS  agents are off where nobody turned them on
- Step 7: proposals, notes, papers and reports are there: {"proposals":3,"notes":3,"papers":1,"documents":1,"deliveries":1}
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
- AC5: the agents were not touched by a platform release
- AC5: agent routes answer after it: a question was answered
- AC5: a release of the agents replaces them
- AC5: and leaves the gateway alone
- AC5: a question is answered by the new version: a question was answered
- AC6: the platform's migration fails, the version before serves: a question was answered
- AC6: a memory migration fails, the version before serves: a question was answered
- AC7: it took 46 seconds, at most 900
- AC7: what was written before is there: {"proposals":5,"notes":3,"papers":1,"documents":1,"deliveries":1}
- AC16: the agents run out of memory and start again
- AC16: the report service runs out of memory and starts again
- AC16: nothing hangs after it: runs: completed after Resume, completed after Resume, completed after Resume, completed after Resume; check of the report: completed
- AC16: nothing hangs after both were replaced: runs: completed after Resume, completed after Resume, completed after Resume, completed; check of the report: completed
- AC17: agent routes say that the agents are away: an agent route answers 503
- AC17: proposals, notes, papers and reports can be read: {"proposals":5,"notes":3,"papers":1,"documents":1,"deliveries":1}
- AC17: turned on again, with what was there: a question was answered
