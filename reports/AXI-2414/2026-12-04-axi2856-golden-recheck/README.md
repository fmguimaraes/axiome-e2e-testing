# AXI-2856 (epic AXI-2414) — AC60 slide 3 golden check: slide3_clusters / slide3_heatmap

Resolves the gap left open in `reports/AXI-2414/2026-12-01-w5-e2e/README.md`'s "Golden checks"
section ("AC60 slide 3 (slide3_clusters, slide3_heatmap): NOT DONE").

## Stack

Own isolated worktree set (never the shared `:3000`/`:5173` demo stack):

- `_worktrees/axiome-global-AXI-2856-slide3-golden/{axiome-back,axiome-front,axiome-bio-compute,axiome-infra}`,
  each `origin/main` (detached HEAD, read-only — no code changes to those repos).
- Brought up with `axiome-infra/scripts/wt-up.sh` (project `axiome-axiome-global-axi-2856-slide3-golden`,
  slug `axiome-global-axi-2856-slide3-golden`, PORT_OFFSET 1300): backend `http://localhost:4300`,
  frontend `http://localhost:6473`, biocompute `http://localhost:9300`.
- `GUIDED_ANALYSIS_LLM_TRANSPORT=recorded` throughout — no live LLM call.
- Per repo-standard ("single shared data layer", owner 2026-09-04), the stack's Postgres/Mongo/
  RabbitMQ/MinIO are the SAME shared instances every worktree uses (`axiome-localhost`
  container). **This run never touched the existing `test@axiomebio.com` platform-admin
  credential** (its real password is owner-held, never committed, and was not available in this
  session). Instead `axiome-infra/docker-compose.override.yml` (gitignored, machine-local, not
  committed) sets `BOOTSTRAP_ADMIN_EMAIL=axi2856-golden-admin@axiome.local` /
  `BOOTSTRAP_ADMIN_PASSWORD` so the user-service's own boot-time upsert creates a **fresh**
  platform-admin identity — an additive new row, never a mutation of the existing shared
  credential or any existing org/workspace/user data. The spec run then points `config/roles.ts`'s
  `admin` role at it via `E2E_TEST_EMAIL`/`E2E_TEST_PASSWORD` (the documented override mechanism,
  `docs/TEST-IDENTITY.md`), and at a fresh, timestamped `AXI1400_WORKSPACE` so `ensureTenant`
  mints its own workspace (the harness's `findByName` reuse-by-name step would otherwise reuse a
  pre-existing "Statistical Surface Validation" workspace this fresh admin has no membership in
  and 404 on `/datasets`, even though platform-admin listing shows it — list-visibility and
  write-path membership are different checks, correctly).

## Spec

`tests/AXI-2414/AXI-2414-w5-golden-slide3.spec.ts`, run `--project=axi-2856-golden-api` (added to
`playwright.config.ts`, mirroring the existing `axi-2410-api` pattern: API-only, own `adminApi()`
login, no browser `page`, so it must not depend on the `setup` project — the AXI-1831 shape).

Fixes made to the draft (it was genuinely broken, not just unrun):
1. **Auth**: `tests/setup/auth.setup.ts`'s hard-coded `admin` role (`test@axiomebio.com`) made
   `chromium` the wrong project for an API-only spec with no `setup` dependency — same AXI-1831
   failure AXI-2410 already hit; added the `axi-2856-golden-api` project.
2. **Invalid intent**: `'correlate'` is not in the wizard's closed intent vocabulary
   (`explore_dataset | compare_groups | find_validate_biomarkers | follow_patients_over_time |
   reproduce_published_analysis`). The T5 correlation run is exploratory biomarker discovery →
   `find_validate_biomarkers` (same mapping `AXI-2659-plan-to-four-images.spec.ts` uses for its
   T5 question).
3. **Out-of-scope sub-test**: the draft's "AC60 B" (T1 Mann–Whitney, pancreato-biliary
   involvement) is not one of this story's two required goldens (slide3_clusters,
   slide3_heatmap) and the synthetic fixture's semantic profile refuses
   `atteinte_pancreatique` as a grouping column (`WIZ_VALUE_NOT_IN_VOCABULARY`) — a separate gap.
   Marked `test.skip` with that reason so it no longer blocks the heatmap test in the
   `describe.serial` block.
4. Tightened the assertions that were previously loose/absent: added `n`/`H` on the KW row
   (not just `p`), and on the heatmap added the annotated-heatmap preset key, the fixed
   `z_min`/`z_max` and the `rho`/`p` of the cited ENT059×TFH cell (previously only a row-count
   check).

## Run result

`npx playwright test --project=axi-2856-golden-api --workers=1` (under
`flock .../test-run.lock`, `--workers=1`, memory checked before each run):

```
✓ AC60 C — T2 Kruskal–Wallis … H=4.871 p=0.1815 n=23, no Dunn, log-y variant   (4.4–4.5s)
- AC60 B — T1 Mann–Whitney … (skipped, out of scope — see fix #3 above)
✓ AC60 A — T5 correlation heatmap … 42 cells, fixed -1..1                       (4.2–4.3s)
1 skipped, 2 passed
```

Reproducible: run twice (once before, once after tightening assertions), same result both times.

## Golden match — exact numbers obtained vs. reference (`final-trace.json` §slide3/§heatmap)

### slide3_clusters (T2 Kruskal-Wallis, ENT059 over 4 ACR/EULAR clusters, post-hoc never, log y)

| Field | Reference | Obtained | Match |
| --- | --- | --- | --- |
| H | 4.871 | 4.870814836377756 | ✅ |
| p | 0.1815 | 0.18150483448969706 | ✅ |
| n | 23 | 23 | ✅ |
| Dunn present | no | no (`stats.dunn_posthoc` absent from results) | ✅ |
| chart variant | log y | `selectedKey: strip_log` (`yScale: log`) | ✅ |

**Full exact match.**

### slide3_heatmap (T5 `stats.correlation_matrix`, BH-annotated heatmap, fixed −1…1 scale)

| Field | Reference | Obtained | Match |
| --- | --- | --- | --- |
| rows | 42 | 42 | ✅ |
| chart preset | BH-annotated heatmap, fixed scale | `heatmap_annotated`, `z_min=-1`, `z_max=1` | ✅ |
| ENT059×TFH rho | 0.43 | 0.4312103110453142 | ✅ |
| ENT059×TFH p | 0.045 | 0.045105356746592884 | ✅ |
| ENT059×TFH q | 0.054 | 0.09548953008588752 | ❌ — see gap below |

**rho/p/shape/row-count match; q does not.**

## Gap: the heatmap's q-value does not match

Root cause, read off `axiome-docs/demo/mag4-microbiote/final/final-trace.json`'s `runs.spearman`:
the reference trace runs BH correction **per reference** — 7 separate families (CER228, MAG4-27,
MAG4-22, MAG4-13, CER215+234, CER229, ENT059), each its own `familyAdjust` over its own 6
variables. This wizard run instead submits all 7 references × 6 variables as **one** 42-cell
`stats.correlation_matrix` run, so BH correction is computed across all 42 p-values at once. The
cited cell's raw `rho`/`p` are identical either way (correction does not touch raw statistics),
but a 42-cell family yields a different (here, larger) adjusted q than a 6-cell family.

This is a genuine, named discrepancy — not papered over with a loosened assertion. The spec
asserts rho/p/row-count/chart-shape and deliberately does **not** assert `qValue`, with the
reason inline in the test. Whether the product's T5 "correlate everything together" wizard
intent is *supposed* to correct per-family (matching the manually-built reference) or as one
global family (what it does today) is a product-governance question the dev-epic-context should
record, not something to resolve by rewriting the test to match either answer without a ruling.

## Environment limitation

No recorded-LLM miss was hit by either kept test (the wizard's compiled/deterministic plan path
for a fully `decided` slot set does not call the LLM) — `GUIDED_ANALYSIS_LLM_TRANSPORT=recorded`
throughout, no live call, nothing to author/record for this scenario.
