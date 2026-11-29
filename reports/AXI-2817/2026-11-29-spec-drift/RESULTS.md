# AXI-2817 — AXI-2802/AXI-2630 spec drift fixes — Results (2026-11-29)

**Scope:** re-derive two stale E2E assertions that drifted from shipped product behaviour.
No production code touched (test code only, per story scope).

## 1. `tests/AXI-2802/AXI-2803-profile-identity.spec.ts` (tests 4.1, 4.2)

Since AXI-2805 (FR27/FR34, workspace scoping) `GET /api/v1/semantic-profiles` and
`GET /api/v1/semantic-profiles/:id/resolved` require `X-Workspace-Id`. Tests 4.1 and 4.2 called
both routes with no workspace header and got 400. Fixed by sending `X-Workspace-Id: <WS_IO>`
(`81bc7740-7dd0-45d6-9b8e-b7fdef861078`, "Public Datasets — IO Benchmarks") on both calls, on
both the `ref` and `story` stacks. Verified both fixture organizations (`Mag4` and
`Public Datasets — IO Benchmarks`) are granted all 5 system profiles, so the workspace choice
does not change the asserted list/order/content.

**Run:** sidecar `axiome-axi2817-backend` (:3022, RMQ vhost `axi-2817`) as both
`REF_API_BASE_URL` and `API_BASE_URL`, `E2E_PG_DB=axiome_axi2803_2817` (a fresh
`pg_dump`/`pg_restore` clone of the demo DB).

```
npx playwright test tests/AXI-2802/AXI-2803-profile-identity.spec.ts --reporter=list
7 passed (7.8s)
```

A second run on the SAME (now-written-to) clone fails at 4.1: test 4.5 mints the org's
`additions_<hash>` profile as a side effect and that write is never torn down, so the org's
visible profile list permanently grows by one. This is pre-existing (not caused by this
story's change) and is exactly why the spec's own contract calls for one fresh clone per run —
confirmed by re-cloning and re-running clean. Not fixed here (outside this story's scope).

## 2. `tests/AXI-2630/AXI-2647-adr002-acceptance.spec.ts:165`

Since AXI-2803 the live `configVersion` identity suffix is `+cid1:<64 hex>`
(`formatProfileIdentity`/`CONTENT_IDENTITY_SCHEME`, organization-service `profile-identity.ts`),
not the legacy `+sha256:<hash>`. Changed the regex to `/\+cid1:[0-9a-f]{64}$/` — still anchored
to a real 64-hex-char identity suffix, not weakened to a bare presence check.

**Run:** same sidecar, reconfigured to `E2E_PG_DB`'s sibling clone `axiome_axi2647_2817`
(fresh `pg_dump`/`pg_restore` of the demo DB), gateway :3022, a worktree Vite on :5182
(`VITE_API_URL=http://localhost:3022/api/v1`), `HANDOVER_WORKSPACE_ID` = the shared
"Mag4 - Investigator" workspace (`1eebb49b-a1f6-4e69-b880-20d0e7d1f739`) already present in
the clone, `E2E_INVESTIGATOR_EMAIL=investigator@axiomebio.com` with that membership's password
hash overwritten (in the throwaway clone only) to match `admin@cro-one.com`'s own hash, so the
login is `admin`'s already-known password — no real credential was read or needed.

```
npx playwright test tests/AXI-2630/AXI-2647-adr002-acceptance.spec.ts --reporter=list
✓ AXI-2647.0 provision a minimal declared plan over platform-only fields and finalise it   (the changed assertion, line 165, passes with +cid1:)
✓ AXI-2647.0b upload + link the dataset, confirm per-question readiness resolves
✘ AXI-2647.1 AC2/AC5/AC6/AC35 — launching the question makes it an ordinary, unique analysis
2 passed, 1 failed, 5 did not run (serial mode stops after the first failure)
```

**The changed assertion (test .0) passes.** Test .1 fails on an UNRELATED, pre-existing
assertion (`expect(direct.sapRunId).toBeNull()` — line 321), **out of scope for this epic**
(confirmed with the lead — ADR-002/AXI-2633 drift, to be ticketed under its own epic, not
AXI-2802): `direct.sapRunId` is `undefined`, not `null`. Root cause, confirmed by reading the
schema comment at `apps/organization-service/src/prisma/schema.prisma:1696`: ADR-002 (AXI-2633)
deliberately removed `sapRunId` from the `ViewAnalysis` model entirely ("No `sapRunId` anywhere
on this model (ADR-002) — the new path never writes a `SapRun`"), and no gateway DTO in
`apps/gateway/src/proxy/view-analyses.controller.ts` restates the field, so the key is genuinely
absent from the response, not an explicit `null`. No production change is needed; it is a
test-only drift, just not this epic's. **Left alone, per the lead's instruction.**

## 3. `tests/AXI-2630/AXI-2673-workflow-fit-stub-draft.spec.ts:89`

Same defect class and same fix as item 2 above (AXI-2803's `+sha256:` → `+cid1:<64 hex>`).
Changed `expect(configVersion).toMatch(/\+sha256:/)` to
`expect(configVersion).toMatch(/\+cid1:[0-9a-f]{64}$/)`.

**Run:** same sidecar, reconfigured to a fresh clone `axiome_axi2673_2817` (`pg_dump`/`pg_restore`
of the demo DB, investigator password hash reset the same way as item 2), gateway :3022. This
spec runs under the generic `chromium` Playwright project (no dedicated project of its own, unlike
AXI-2647), which depends on the `setup` project's `admin` role login
(`test@axiomebio.com` by default) — overridden via `E2E_TEST_EMAIL=admin@cro-one.com
E2E_TEST_PASSWORD=admin` (the `ROLES` registry's documented override) so setup authenticates
against this throwaway clone instead of needing the real platform-admin credential.

```
npx playwright test tests/AXI-2630/AXI-2673-workflow-fit-stub-draft.spec.ts --reporter=list
✓ [setup] authenticate admin
✓ [setup] authenticate user
✘ [chromium] AXI-2673.1 a draft with one planned question and one true stub still matches workflows
```

**The changed assertion (line 89, the `configVersion` check) passes** — the failure is later in
the SAME test, at line 160 (`expect(match.status()).toBe(200)`, received `201`), an UNRELATED,
pre-existing assertion about the `opening-templates/match` route's status code — a different
defect class, not an identity-format drift, and outside this story's assigned diff. Not fixed
here; flagging for the lead to ticket separately.

## Whole-tree grep for the identity-literal defect class (as instructed)

`grep -rn '+sha256:' tests/` (the semantic-profile identity suffix shape, distinct from the many
unrelated `sha256`/`sha256:` content-hash literals elsewhere in the tree — evidence hashes,
dataset `versionHash`, grados corpus hashes, template/library version pins — which are a
different domain and were left alone):

| Hit | Verdict |
|---|---|
| `tests/AXI-2630/AXI-2647-adr002-acceptance.spec.ts:165` | **Fixed** (this story, confirmed live) |
| `tests/AXI-2630/AXI-2673-workflow-fit-stub-draft.spec.ts:89` | **Fixed** (this fold-in, confirmed live) |
| `tests/AXI-2422/harness/composition-api.ts:14` — `PINNED_VERSION = 'axiome-back@bf71900de6+sha256:cf185d347562'` | Not this defect class: a node-library/template-composition version pin (AXI-2422/AXI-2428), unrelated to semantic-profile identity. Left alone. |
| `tests/AXI-2455/AXI-2458-draft-keeps-library-pin.spec.ts:20` — `LEGACY_PIN = 'axiome-back@legacy-e2e+sha256:000000000000'` | Same as above — a template-library pin fixture (AXI-2455/AXI-2432), not a semantic-profile identity. Left alone. |

Also checked `tests/AXI-2630/harness/new-model-preset.ts` and `tests/AXI-2630/reproduction/procedure.ts`
(both read `profilePin`/`configVersion`): already on `+cid1:` since AXI-2816 — no stale literal
remains there.

## DBs / resources left for the lead to drop

- `axiome_axi2803_2817`, `axiome_axi2647_2817`, `axiome_axi2673_2817` (Postgres, `axiome-localhost`,
  user `axiome`).
- MinIO buckets `axiome-axi2817-uploads/-artifacts/-system` (empty, `axiome-shared-minio-1`) — torn
  down after each verification pass.
- RabbitMQ vhost `axi-2817` (`axiome-shared-rabbitmq-1`) — torn down after each verification pass.
