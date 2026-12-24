# Agent browser tests under the memory limits of the server (2026-12-24)

Stack from empty, 18:53 to 19:53 Paris, same commits as stack run 3 (`commits.txt`). Limits per service: `limits.yml`
(those of `providers/aws/onbox`, with organization-service raised to 1,408 MB and a Node heap of 768 MB). No swap.

m1, the search in a study of 500 papers: passed. m2: 222 passed, 3 failed, 2 skipped, 141 not run. The run was stopped on
purpose after 225 tests, because the corrected version was ready; the test it was in counts as interrupted.
The failed ones are the journeys report-check and signed-certificate (known from run 3) and study-to-report (a run ended
too early when the decision came in as it chose to wait; corrected in axiome-agents aaaadfa).

No service ran out of memory and none restarted unplanned; the stops in `oom.txt` are made by the tests.

| Service | Limit MB | Own memory, peak MB | Median MB |
| --- | --- | --- | --- |
| organization-service | 1408 | 587 | 323 |
| biocompute | 1500 | 325 | 309 |
| user-service | 512 | 309 | 81 |
| mongodb | 512 | 259 | 90 |
| postgres | none | 231 | 185 |
| rabbitmq | 384 | 196 | 140 |
| minio | none | 183 | 90 |
| gateway | 512 | 153 | 139 |
| agents | 512 | 126 | 74 |
| unit-host | 1024 | 80 | 50 |
| event-service | 384 | 68 | 62 |
| agents-db | 256 | 54 | 43 |
| web | 128 | 5 | 5 |
| redis | 128 | 5 | 3 |

Measured every 10 seconds, without the file cache. organization-service reached 904 MB with its cache.
One test at a time: many people at once are not covered.
