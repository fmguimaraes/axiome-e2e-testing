# AXI-2903 (Area B — PRECISE-MED provisioning) — Unit Tests (SI-044, tag `STAGE`)

Range `UT-STAGE-300..349` pre-allocated (Feature §11a); the review round 1
rework needed new assertions beyond the fully-used pre-allocated range (its
root cause — REST shapes/headers/routes asserted against a mocked
`ActingClient` that never encoded the real contract — needed new assertions,
not replacements of the old, still-correct pure-function tests). Those new
IDs originally ran `UT-STAGE-350..380`, which **collided with sibling story
AXI-2904's pre-allocated `UT-STAGE-350..437`**; in review round 2 they were
renumbered (+88) to **`UT-STAGE-438..468`** to clear the collision. Within
that block, `UT-STAGE-438..458` were written against the backend source
(controllers/DTOs/contracts) before any live run; `UT-STAGE-459..468` pin
EXTRA shape/behaviour defects found only by actually running
`npm run stage:precise-med:provision` against the real local demo stack (see
each test's own doc comment for the exact real-world symptom it reproduces).
Runner: `npm run stage:unit` (`node:test` via `tsx --test`, picks up every
`staging/**/*.spec.ts` with no new dependency). HTTP is mocked at the
boundary (`ActingClient`, `httpActor.ts`) per NFR8, but every new test below
asserts the exact method+path+header+body shape **cited against the real
gateway controller / `@libs/contracts` DTO line** named in its own test file
— never a shape the author assumed. Every idempotency/naming/exit-code
decision is a pure function tested directly, with no network or filesystem
I/O except where the test itself builds a tiny on-disk fixture
(`fixtureLoader.spec.ts`).

| ID | File | Description | Status |
|----|------|-------------|--------|
| UT-STAGE-300 | config.spec.ts | every required §10.7 var present -> ok | Pass |
| UT-STAGE-301 | config.spec.ts | base URL trailing slash stripped | Pass |
| UT-STAGE-302 | config.spec.ts | first missing var named, in declared order | Pass |
| UT-STAGE-303 | config.spec.ts | no default is ever substituted (NFR4) | Pass |
| UT-STAGE-304 | config.spec.ts | `isRecordedLlmTransport` exact-match only | Pass |
| UT-STAGE-305 | manifestVerify.spec.ts | no mismatch when every hash matches | Pass |
| UT-STAGE-306 | manifestVerify.spec.ts | mismatch names file + both hashes | Pass |
| UT-STAGE-307 | manifestVerify.spec.ts | missing file reported as "missing" | Pass |
| UT-STAGE-308 | manifestVerify.spec.ts | sha256Hex deterministic | Pass |
| UT-STAGE-309 | csv.spec.ts | header mapped onto every row | Pass |
| UT-STAGE-310 | csv.spec.ts | empty cell is "" not undefined | Pass |
| UT-STAGE-311 | csv.spec.ts | header-only input -> no rows | Pass |
| UT-STAGE-312 | csv.spec.ts | empty input -> no rows | Pass |
| UT-STAGE-313 | decisions.spec.ts | name collision: create on no match | Pass |
| UT-STAGE-314 | decisions.spec.ts | name collision: reuse accessible match | Pass |
| UT-STAGE-315 | decisions.spec.ts | name collision: refuse inaccessible (EC15) | Pass |
| UT-STAGE-316 | decisions.spec.ts | rowUnchanged true on full match | Pass |
| UT-STAGE-317 | decisions.spec.ts | rowUnchanged false on one diff | Pass |
| UT-STAGE-318 | decisions.spec.ts | rowUnchanged empty==missing | Pass |
| UT-STAGE-319 | decisions.spec.ts | rowUnchanged ignores key columns | Pass |
| UT-STAGE-320 | decisions.spec.ts | reuse promotion: false with no prior | Pass |
| UT-STAGE-321 | decisions.spec.ts | reuse promotion: true, no later change | Pass |
| UT-STAGE-322 | decisions.spec.ts | reuse promotion: false, later change | Pass |
| UT-STAGE-323 | decisions.spec.ts | reuse promotion: true, no records at all | Pass |
| UT-STAGE-324 | decisions.spec.ts | duplicate dataset id extracted on 409 | Pass |
| UT-STAGE-325 | decisions.spec.ts | duplicate dataset: unrelated 409 code -> undefined | Pass |
| UT-STAGE-326 | decisions.spec.ts | duplicate dataset: non-409 -> undefined | Pass |
| UT-STAGE-327 | exitCodes.spec.ts | ProvisionError's own code is read | Pass |
| UT-STAGE-328 | exitCodes.spec.ts | un-typed Error defaults to 1 | Pass |
| UT-STAGE-329 | exitCodes.spec.ts | non-Error throw defaults to 1 | Pass |
| UT-STAGE-330 | exitCodes.spec.ts | messageFor reads/stringifies | Pass |
| UT-STAGE-331 | rung2.spec.ts | originNotes field order (FR16) | Pass |
| UT-STAGE-332 | rung2.spec.ts | upload meta names Krakow centre | Pass |
| UT-STAGE-333 | rung2.spec.ts | upload meta names Malaga centre | Pass |
| UT-STAGE-334 | rung2.spec.ts | copy hash match is exact | Pass |
| UT-STAGE-335 | deepLink.spec.ts | workspace deep link trims slash | Pass |
| UT-STAGE-336 | deepLink.spec.ts | organization deep link shape — **superseded by UT-STAGE-502 (AXI-2908)**: `/system/organizations/:id` is not a front route | Retired |
| UT-STAGE-337 | deepLink.spec.ts | dataset deep link nests under workspace — **superseded by UT-STAGE-503 (AXI-2908)**: `/workspaces/:ws/datasets/:id` is not a front route | Retired |
| UT-STAGE-338 | seedManifest.spec.ts | assertNoSecrets passes a clean payload | Pass |
| UT-STAGE-339 | seedManifest.spec.ts | assertNoSecrets throws on "password" (AC11) | Pass |
| UT-STAGE-340 | seedManifest.spec.ts | assertNoSecrets throws on "email" | Pass |
| UT-STAGE-341 | seedManifest.spec.ts | serializeSeedManifest refuses a widened token field | Pass |
| UT-STAGE-342 | organizations.spec.ts | create when no exact-name match | Pass |
| UT-STAGE-343 | organizations.spec.ts | refuse inaccessible collision (EC15) | Pass |
| UT-STAGE-344 | organizations.spec.ts | type check vacuous for non-consortium | Pass |
| UT-STAGE-345 | organizations.spec.ts | type check for consortium tenant | Pass |
| UT-STAGE-346 | schema.spec.ts | schemaMatches false with no active schema | Pass |
| UT-STAGE-347 | schema.spec.ts | schemaMatches true on byte-identical columns | Pass |
| UT-STAGE-348 | schema.spec.ts | schemaMatches false on a changed column | Pass |
| UT-STAGE-349 | httpActor.spec.ts | withReauth re-logs in once on 401 (EC11) | Pass |
| UT-STAGE-438 | rung2.spec.ts | buildRung2UploadMeta carries the consortium siteId (finding 6) | Pass |
| UT-STAGE-439 | schema.spec.ts | ensurePublishedSchema saves+publishes with the real draft-version token + X-Workspace-Id (findings 1/5) | Pass |
| UT-STAGE-440 | workspaces.spec.ts | ensureWorkspace creates with a real WorkspaceType member, never "standard" (finding 2) | Pass |
| UT-STAGE-441 | workspaces.spec.ts | ensureWorkspace creates the consortium workspace with type "consortium" (finding 2) | Pass |
| UT-STAGE-442 | promotion.spec.ts | ensurePromotion reuses via the dataset list, not a promotions list route (finding 7) | Pass |
| UT-STAGE-443 | promotion.spec.ts | ensurePromotion reads version/fileHash off the dataset after create (finding 4) | Pass |
| UT-STAGE-444 | promotion.spec.ts | verifyPromotedFileShape row-count/header check (unchanged, re-pinned) | Pass |
| UT-STAGE-445 | datasetUpload.spec.ts | uploadDataset sends X-Workspace-Id on initiate+finalize, forwards siteId (findings 1/6) | Pass |
| UT-STAGE-446 | rung2Copy.spec.ts | copy download reads the real {url} field + X-Workspace-Id (findings 1/3) | Pass |
| UT-STAGE-447 | rung2Copy.spec.ts | copy refuses on a fileHash mismatch (unchanged, re-pinned through the fixed path) | Pass |
| UT-STAGE-448 | subjectsAndRows.spec.ts | every subjects/rows call sends X-Workspace-Id; no change -> anyRecordChanged false (finding 1 + NFR6 fix) | Pass |
| UT-STAGE-449 | subjectsAndRows.spec.ts | a newly created subject counts as a change (NFR6 fix) | Pass |
| UT-STAGE-450 | glossary.spec.ts | importDictionary sends X-Workspace-Id (finding 1) | Pass |
| UT-STAGE-451 | timepoints.spec.ts | ensureTimepoints sends X-Workspace-Id on list+create (finding 1) | Pass |
| UT-STAGE-459 | identities.spec.ts | ensureOrgMembership calls the real department-users route with {userId} (live-run finding) | Pass |
| UT-STAGE-460 | workspaces.spec.ts | ensureWorkspaceMember sends roleId (not role) for a WORKSPACE-scoped custom role (live-run finding) | Pass |
| UT-STAGE-461 | workspaces.spec.ts | ensureWorkspaceMember still sends role for a base WorkspaceRole | Pass |
| UT-STAGE-462 | timepoints.spec.ts | ensureTimepoints reuses from the real {timepoints,total} envelope, never a bare array (live-run finding) | Pass |
| UT-STAGE-463 | subjectsAndRows.spec.ts | row PUT sends {state,value} cells + EC3 expectedVersion, never flat strings (live-run finding) | Pass |
| UT-STAGE-464 | subjectsAndRows.spec.ts | listSubjects reuses from the real {subjects,total} envelope, never {data} (live-run finding) | Pass |
| UT-STAGE-465 | promotion.spec.ts | ensurePromotion downloads+hashes bytes when the server fileHash is null (proposed gap G23) | Pass |
| UT-STAGE-466 | datasetUpload.spec.ts | uploadDataset reuses on a FINALIZE-time (never initiate-time) DUPLICATE_DATASET_CONTENT 409 (live-run finding) | Pass |
| UT-STAGE-467 | glossary.spec.ts | importDictionary sends a single-wrapped {terms:[...]} body with real column_name rows (live-run finding) | Pass |
| UT-STAGE-468 | schema.spec.ts | schemaMatches is order-independent across the server's own column-key echo order (live-run finding, NFR6) | Pass |

Also updated (no new ID, pre-existing tests kept correct, call-site signature
changed): `rung2.spec.ts` UT-STAGE-332/333 (`buildRung2UploadMeta` now takes
`consortiumSiteId`); `schema.spec.ts` UT-STAGE-346-348 unchanged
(`schemaMatches` signature untouched); `decisions.spec.ts` UT-STAGE-316-319
re-written for the real `{state,value}` cell shape + `SubjectSchemaColumn`
type coercion (live-run finding), UT-STAGE-324-326 re-written for the real
`errorCode` field (never `code`, live-run finding).

Supplementary (no new UT ID — same decisions wired to real files on disk):
`fixtureLoader.spec.ts` — manifest verification pass/fail and fixture parsing,
including the real `{terms:[...]}` dictionary shape.

Run: `npx tsx --test $(find staging/precise-med/provision -name '*.spec.ts')`
— 87/87 pass (2026-12-06, review round 1 rework + round 2 UT-ID renumber, after the live smoke run).
`npm run typecheck` — clean.

**Live smoke run (lead-authorized override for this story only):** two
consecutive full runs of `npm run stage:precise-med:provision` against the
local demo stack (`http://localhost:3000`), both exit 0; the second run's
`seed-manifest.json` is byte-identical to the first's (every id, version and
`fileHash`, modulo the `sharedAt`/`generatedAt` timestamps) — FR13/FR14/
AC10/AC11 confirmed empirically, not just by mocked UTs.

## AXI-2908 (Area G — live run) — `UT-STAGE-500..503`

Found while preparing the live run (read-only demo-DB evidence + front route table), fixed in
`AXI-2908-live-run`. Run: `npx tsx --test $(find staging/precise-med/provision -name '*.spec.ts')` — 89/89 pass (2026-12-06).

| ID | File | Behaviour | Status |
| --- | --- | --- | --- |
| UT-STAGE-500 | datasetUpload.spec.ts | uploadDataset reuses an available same-name, same-`rawFileHash` dataset found by `GET /workspaces/:ws/datasets?search=` and never initiates (NFR6: each re-run used to leave 5 soft-deleted `failed` placeholder rows) | Pass |
| UT-STAGE-501 | datasetUpload.spec.ts | pickExistingUpload ignores another name, another hash, or a non-available row | Pass |
| UT-STAGE-502 | deepLink.spec.ts | organizationDeepLink is the `/organizations/:id` front route (`App.tsx:457`) | Pass |
| UT-STAGE-503 | deepLink.spec.ts | datasetDeepLink is the `/datasets/:datasetId` front route (`App.tsx:491`) | Pass |
