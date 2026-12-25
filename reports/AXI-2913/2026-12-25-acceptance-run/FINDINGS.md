# AXI-2913 acceptance run 2026-12-25 — classification of every failure (AXI-3194)

This file is hand-written. `README.md` and `scenarios.json` are generated from the Playwright JSON
results by `stacks/axi2913-acceptance/run.sh report`.

**Run details**
- Command: `stacks/axi2913-acceptance/run.sh test` (`E2E_WORKERS=1`).
- Stack: isolated compose project `axi2913acc`.
- Schema: `prisma migrate deploy` only. All 323 organization-service migrations were applied,
  including `20261224120000_add_comparability_metadata_stated_by`.
- LLM transport: recorded. No model key was set.
- Teardown: the stack was removed afterwards (containers, volumes and network).

**Result: 62 pass · 3 fail · 103 fixme · 49 skip (217 scenarios).**
- The 49 skips are made up of:
  - 30 scenarios that did not run, because a serial describe stopped after its failure;
  - 19 scenarios that need environment ids for pre-existing runs (AXI-2933, AXI-3195, AXI-3203).
- No scenario was retried. No known-failures entry was added.

## Earlier run (same stack, same commits, before the harness fixes): 57 pass · 8 fail

The 5 failures that were fixed in `tests/` (test or harness defects):

| Scenario | Cause | Fix |
|---|---|---|
| AXI-2936.3 | The second marker `ccl19_pg_ml` is not a column of the fixture (P22). | The second marker is now the fixture's continuous `microbiote_igg4_mag4_27`. |
| AXI-2940.14, AXI-2943.14, AXI-3205.4 | `afterAll` read `world.admin` after the D15 gate had skipped the hook, so `world` was undefined. | Cleanup now runs only when `world` exists. |
| AXI-3204 A36-3 | The governed run was submitted without serving carriers, so every node ended BLOCKED. | The run now goes through `serveCarriers`, so it is fixme on D15 like every other execution. |

## The 3 remaining failures: product findings (not patched; filed as AXI-3389 and AXI-3390)

The failures were filed as two bugs:
- **AXI-3389:** 403 `semantic_profile:create` on a clean install (AXI-2941.1, AXI-3196.1).
- **AXI-3390:** the B6 time-to-event duration is profiled as `timepoint` (AXI-2945 C10).

| Scenario | Evidence | Finding |
|---|---|---|
| AXI-2941.1 (and the 9 serial scenarios after it) | `POST /api/v1/semantic-profiles` returns 403 `Permission 'semantic_profile:create' required` for the bootstrap admin. | On a database built by migrations, the admin's workspace membership has the legacy `admin` role and no `role_id`. The legacy map does not grant `semantic_profile:create`. The grant migration `20261128150000_grant_semantic_profile_permissions` and `scripts/seed_workspace_roles.sql` step 26 give it only to an ORGANIZATION-scope role named "Super Admin". No code creates that role. A SYSTEM role granting the right does not count, because `WorkspacePermissionGuard` reads only the workspace member's role (probed on this stack). On a clean install, nobody can create an organization semantic profile. B11's required subject-key mapping (`patient_id`) therefore cannot be set up through the product. |
| AXI-3196.1 (and the 3 serial scenarios after it) | Same 403. | Same finding (the B11 precondition). |
| AXI-2945 C10 (and the 18 serial scenarios after it) | B6 compile returns `GUARD_UNMET` `B6.timeColumn`: `'time_to_relapse_days' is not a continuous column of the dataset`. | The profiler types a time-to-event duration as `timepoint`, so B6 refuses it. Seen on the 2026-12-24 run too. |

## Recorded-transport misses (no recording written)

15 question readings returned `recording_missing`:
- C01–C04, C10, C15;
- F01, F02, F04, F05, F10;
- M04–M06, M12.

The harness does not stop on a miss, because the scenario declares the template. Each miss is in
`README.md`. The request payloads were dumped to the stack's backend checkout under
`apps/organization-service/llm-debug/pending/`; they are gitignored and contain question text, so
they are not committed. Writing the recordings needs blind subagents, which this story had no way
to spawn.

## Governance acts

None. `D15_RULING` is `'pending'` in `tests/AXI-2913/harness/fixture-governance.ts`, so every act
was refused:
- 51 scenarios need carriers served;
- 24 need the review identities;
- 4 need AXI-3213 fixture QC rules served;
- the remaining fixme are the AXI-2945 scenarios that are not yet expressible.

Setting the one value to `'yes'` (the lead recommendation) would let these run on this stack only.
