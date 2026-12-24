# Agent browser tests, stack run 4 (2026-12-24)

Stack from empty, 20:00 to 21:55 Paris, with the memory limits of the server. The commits are in `commits.txt`: from part a3 on the agents service is 807ac3a, which only closes a race at the end of a run.

- a1: AXI-3019, 3009, 3008, 3010. a2: AXI-3007, 3011. a4: AXI-3100 again, with the corrected tests. a3: the journeys and AXI-3006. a5: the search in 500 papers. ec2: on a stack with `AGENTS_LOCAL_RUN_ACCESS_SECONDS=15`.
- The skips are the test ec2 (run apart, passed) and the 11-minute timer of AXI-3094 (passed in stack run 2).
- The journey signed-certificate went through every step up to the downloaded files. It then expected 8 open findings where the certificate rightly lists 9: 8 mismatches and 1 value without a source. The test is at fault.

Demo model, no paid call.

| Part | Passed | Failed | Skipped |
| --- | --- | --- | --- |
| a1 | 198 | 2 | 1 |
| a2 | 97 | 0 | 0 |
| a3 | 71 | 1 | 1 |
| a4 | 5 | 0 | 0 |
| a5 | 1 | 0 | 0 |
| ec2 | 1 | 0 | 0 |

## Failed

- a1: `AXI-3008/AXI-3100-application.spec.ts:38` AXI-3100: an approver without the right changes nothing, which is recorded, and somebody with the right can apply it
- a1: `AXI-3008/AXI-3100-application.spec.ts:54` AXI-3100: a change that is already in place ends as unchanged: nothing is written or marked, and the run is told
- a3: `AGENTS-JOURNEYS/signed-certificate.spec.ts:31` AC4 AC6 (AXI-3015), AC7 (AXI-3018), AC4 (AXI-3008) — the section leaves with the run, its approver and the mark of the assistant, and the certificate with who signed and issued it
