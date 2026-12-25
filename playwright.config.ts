import { defineConfig, devices } from '@playwright/test';
import { BASE_URL, IS_CI } from './config/env';
import { storageStateFor } from './config/roles';

// A spec file both the 'shadow-run-api' and 'chromium' projects must never
// both pick up (AXI-1831) — declared once and reused by both projects'
// testMatch/testIgnore so they can never silently drift apart.
const SHADOW_RUN_SPEC = /AXI-1462\/AXI-1614-compiled-planner-shadow-run\.spec\.ts$/;

// AXI-2065 — same AXI-1831 shape: a read-only API-only spec against the
// demo stack's own seeded Microbiote project (its own admin login over the
// API, never the fixture-org `setup` project's storageState). Excluded from
// 'chromium' so the shared `setup` project (which authenticates against the
// FIXTURE org, not the demo stack) is never a dependency for it. AXI-2244's
// heatmap-dataset spec is the SAME shape (same project, same own-login),
// so it joins the same pattern/project rather than forking a third one.
// AXI-2262 joins the same pattern (own admin login over the API, no `page`/
// browser `context`, no business depending on the `setup` project's
// storageState) — same reasoning as AXI-2243/AXI-2244/AXI-2065 above, just a
// different epic folder (AXI-2073). AXI-2248 is the SAME shape again (own
// admin login over the API via `apiRequest.newContext()`, renders through
// `/exports/render-charts` directly, no browser page).
// AXI-2084 joins the same pattern: own admin login over the API, no `page`,
// no dependency on the fixture-org `setup` project's storageState — it races
// two finalizes against the demo stack's own seeded Microbiote workspace.
const EVIDENCE_API_SPEC =
  /AXI-2060\/(AXI-2065-evidence-and-charts|AXI-2244-heatmap-dataset|AXI-2243-pairwise-pvalue-brackets|AXI-2248-pdf-export-display-params|AXI-2084-deferred-auto-ingestion)\.spec\.ts$|AXI-2073\/AXI-2262-chart-export-title-fallback\.spec\.ts$/;

// AXI-2315 — same AXI-1831 shape again: a fresh account is self-registered
// per test (never the fixture-org `setup` project's storageState, and no
// `page`/browser context at all — `request.newContext()` only).
const AUTH_SUITE_SPEC = /AXI-2309\/AXI-2315-auth-suite\.spec\.ts$/;

// AXI-2960 (epic AXI-2957) — same AXI-1831 shape again: own admin login over
// the API (`adminToken()`), no `page`/browser `context`, no `setup`
// storageState dependency.
const AXI_2960_SPEC = /AXI-2957\/AXI-2960-job-token-key\.spec\.ts$/;

// AXI-2410 (epic AXI-2414) — same AXI-1831 shape again: own admin login over the
// API via `adminApi()`/`apiRequest.newContext()`, no `page`/browser `context`, so
// it has no business depending on the fixture-org `setup` project's persisted
// storageState. Without its own project it inherited 'chromium's storageState
// path and failed `ENOENT .auth/admin.json` before any API call (the same
// AXI-1831 failure mode) whenever run with `--no-deps` to skip `setup`.
const AXI_2410_SPEC = /AXI-2414\/AXI-2410-column-level-display-labels\.spec\.ts$/;

// AXI-2856 (epic AXI-2414) — AC60 slide-3 golden check: API-only, own `adminApi()` login
// (tests/AXI-1400/harness/api), no `page`/browser context, no dependency on the fixture-org
// `setup` project's storageState. Same AXI-1831 shape as AXI_2410_SPEC above — without its own
// project it would inherit `chromium`'s `setup` dependency and fail on the `admin` role's seeded
// (not fixture-org) login before any API call.
const AXI_2856_SPEC = /AXI-2414\/AXI-2414-w5-golden-slide3\.spec\.ts$/;

// AXI-2424 (epic AXI-2422) — same AXI-1831 shape again: the Registry v0 specs (AXI-2423 read
// routes, AXI-2424 recipe-variant endpoint) are API-only, each role logging in over the API
// (`tests/AXI-2422/harness/registry-api.ts`), no `page`/browser `context`, no `setup`
// storageState dependency.
const AXI_2422_REGISTRY_SPEC = /AXI-2422\/AXI-242[34]-[^/]+\.spec\.ts$/;

// AXI-2549 (epic AXI-2540) — same AXI-1831 shape again: own admin login over the
// API (plus `PrivateProjectsWorld`'s own self-registered actors for §5.3), no
// `page`/browser `context`, no `setup` storageState dependency.
const AXI_2549_SPEC = /AXI-2540\/AXI-2549-ingestion-watchdog-retry\.spec\.ts$/;

// AXI-2958 (epic AXI-2957, area A1) — hits bio-compute's own job API directly
// with a self-signed job token (`tests/AXI-2957/harness/job-token.ts`); no
// platform login at all, no `page`/browser `context`, no `setup` storageState
// dependency.
const AXI_2958_SPEC = /AXI-2957\/AXI-2958-durable-jobs\.spec\.ts$/;

// AXI-2318 — the prod E2E daily suite and its infra verification spec: API-only
// (the harness's own fetch client, never a `page`), no `setup` storageState
// dependency, and NO trace/video/screenshot — a trace records the test user's
// bearer token (NFR6) and the daily run happens against production. The daily
// workflow runs only the daily spec, via `--project=prod-suite-api`.
// AXI-2319 — its pass-rule stand-in verification spec runs in the same project.
const PROD_SUITE_SPEC = /AXI-2309\/(AXI-2318-prod-(daily-suite|suite-infra)|AXI-2319-prod-pass-rule)\.spec\.ts$/;

// AXI-2601 (epic AXI-2598) — the investigator handover suite: API-only (its own fetch
// client, signs in as the `investigator` role of config/roles.ts), no `setup` storageState
// dependency, and NO trace/video/screenshot (FR7, NFR4 — a trace would record the bearer token).
// Run via `--project=handover-api` (tests/AXI-2598/harness/run-local.sh).
// AXI-2612 widened this from an AXI-2601-only pattern: any spec built on the SAME
// `harness/rehearsal.ts` + `harness/world.ts` harness (own fetch client, investigator sign-in,
// no `setup` storageState, no trace) needs this project too, or it falls into `chromium` with
// `setup` as a dependency and `trace: 'retain-on-failure'` — the exact NFR4 violation this spec
// exists to prevent. NOT every tests/AXI-2598/* spec qualifies: AXI-2595/AXI-2596/AXI-2613-* use
// their own, unrelated harnesses and are correctly left on `chromium`. Keep this pattern in sync
// with which specs actually `import ... from './harness/rehearsal'` (or `./harness/world`), not
// with the epic folder alone.
// AXI-2663: the MAG4 API reproduction is built on the same harness and must never record a trace.
const HANDOVER_SPEC = /(AXI-2598\/AXI-26(01|06|12)|AXI-2630\/AXI-2663)-[^/]+\.spec\.ts$/;

// AXI-2647 (epic AXI-2630) — same AXI-1831 shape, widened: its own two API logins
// (admin + investigator, via `apiRequest.newContext()`) for every API-only test, PLUS
// one real browser `page` for the AC3 custom-chart flow, signed in via the same
// localStorage-seeding pattern AXI-2060's specs use (`signInBrowser`) — never the
// fixture-org `setup` project's storageState (the spec logs in against w5val, not the
// fixture org `setup` authenticates against). Needs its own project either way, or the
// `page` test would inherit `chromium`'s `setup` dependency and its storageState path
// for nothing this spec uses (the AXI-1831 failure mode once more).
const AXI_2647_SPEC = /AXI-2630\/AXI-2647-adr002-acceptance\.spec\.ts$/;

// AXI-2609/AXI-2610 (epic AXI-2600 — E3 "What else can your data answer?") — same shape as
// AXI-2647: own API logins plus a real browser `page` signed in by the spec itself; no `setup`
// dependency, no inherited storageState.
const AXI_2600_E3_SPEC = /AXI-2598\/AXI-26(09|10)-[^/]+\.spec\.ts$/;

// AXI-2659 (epic AXI-2630) — plan-to-four-images rehearsal: real browser `page`
// throughout, own investigator/provisioner login via `signInBrowser`/API tokens,
// never the fixture-org `setup` project's storageState (same shape as AXI_2647_SPEC).
const AXI_2659_SPEC = /AXI-2630\/AXI-2659-plan-to-four-images\.spec\.ts$/;

// AXI-2607 (epic AXI-2599) — preset-built-through-the-screens showcase: real browser
// `page` throughout, its own throwaway-workspace investigator/owner sign-in
// (`PrivateProjectsWorld`/`person`), never the fixture-org `setup` project's
// storageState (same shape as AXI_2647_SPEC).
const AXI_2607_SPEC = /AXI-2599\/AXI-2607-ui-preset-showcase\.spec\.ts$/;

// AXI-2608 (epic AXI-2599, validation debt — FR49) — Study page states capture: real browser
// `page` plus its own API logins (admin + the seeded investigator), never the fixture-org
// `setup` storageState (same shape as AXI_2647_SPEC). Runs against a throwaway project in the
// existing shared "Mag4 - Investigator" workspace; never a client study.
const AXI_2608_SPEC = /AXI-2608\/axi-2608-study-states-capture\.spec\.ts$/;

// AXI-2680 (epic AXI-2679) — save as workflow: real browser `page` plus own API logins (the
// admin, and a self-registered workspace Viewer), never the fixture-org `setup` storageState
// (same shape as AXI_2647_SPEC). It WRITES a template, so it runs against an isolated stack.
const AXI_2680_SPEC = /AXI-2679\/AXI-2680-save-as-workflow\.spec\.ts$/;

// AXI-2704 (epic AXI-2679, bug fix) — the result page of a saved-workflow run: real browser
// `page` plus an API login for the API-level assertion, never the fixture-org `setup`
// storageState (same shape as AXI_2680_SPEC). Runs against an isolated stack carrying the
// AXI-2680 reference workflow and its pinned SAP-question run.
const AXI_2704_SPEC = /AXI-2679\/AXI-2704-result-page-workflow\.spec\.ts$/;

// AXI-2705 (epic AXI-2679, bug fix) — a stratified Dunn run's per-reference summary/evidence:
// real browser `page` plus an API login for the API-level assertions, same shape as
// AXI_2704_SPEC. Runs against an isolated stack carrying the AXI-2712-fixed Dunn-only replay run.
const AXI_2705_SPEC = /AXI-2679\/AXI-2705-stratified-result\.spec\.ts$/;

// AXI-1051 (Workflow 5) — poster removal epic spec: API-only, signs itself in, no storageState.
const AXI_1051_EPIC_SPEC = /AXI-1051\/epic-poster-removal\.spec\.ts$/;

// AXI-2734 (epic AXI-2733, area S1) — user-creation / department-user authority: API-only,
// its own logins (a seeded client admin, users it creates, a freshly self-registered stranger),
// never the fixture-org `setup` storageState (the AXI-1831 shape).
const AXI_2734_SPEC = /AXI-2733\/AXI-2734-user-create-authz\.spec\.ts$/;

// AXI-2803 (epic AXI-2802) — API-only A/B over two gateways (own admin login, no `page`, no
// `setup` storageState dependency) — same AXI-1831 shape.
const AXI_2803_SPEC = /AXI-2802\/AXI-2803-profile-identity\.spec\.ts$/;
// AXI-2804 (epic AXI-2802) — API-only A/B: the branch sidecar (profiles from a THROWAWAY database)
// against `main` (profiles from the files); seed CLI + read-only SQL on the throwaway DB only.
const AXI_2804_SPEC = /AXI-2802\/AXI-2804-profile-db-store\.spec\.ts$/;
// AXI-2805 (epic AXI-2802) — API-only A/B: the branch sidecar on a THROWAWAY organization + user
// database against `main`; SQL writes on the throwaway DB only (own admin login, no `setup` state).
const AXI_2805_SPEC = /AXI-2802\/AXI-2805-profile-scope-access\.spec\.ts$/;
// AXI-2806 (epic AXI-2802) — API-only A/B: the branch sidecar on a THROWAWAY organization + user
// database (the migration under test is its cutover) against `main`; SQL on the throwaway DB only.
const AXI_2806_SPEC = /AXI-2802\/AXI-2806-compose-profiles\.spec\.ts$/;
// AXI-2809 (epic AXI-2802, A7) — real browser against a WORKTREE front-end (own Vite,
// 5174+, never the shared :5173 demo), signs itself in as admin@cro-one.com; the demo
// gateway (:3000, already carries AXI-2806 on main) is the API. Run with
// `BASE_URL=http://localhost:5174 npx playwright test --project=axi-2809-profile-pickers`.
const AXI_2809_SPEC = /AXI-2802\/AXI-2809-profile-pickers\.spec\.ts$/;
// AXI-2807 (epic AXI-2802) — API-only A/B: the branch sidecar on a THROWAWAY organization + user
// database, with its own canonical-file directory (E2E_2807_SEED_DIR); SQL on the throwaway DB only.
const AXI_2807_SPEC = /AXI-2802\/AXI-2807-profile-versions\.spec\.ts$/;
// AXI-2813 (epic AXI-2802, A4b) — API-only A/B: the branch sidecar on a THROWAWAY organization +
// user database against `main`; create refuses the legacy `semanticProfileId` field outright.
const AXI_2813_SPEC = /AXI-2802\/AXI-2813-create-profile-list-only\.spec\.ts$/;
// AXI-2810 (epic AXI-2802, A8) — the semantic profile CRUD page in a real browser: a WORKTREE
// front-end (own Vite, 5174+) on the branch's backend sidecar (own RabbitMQ vhost) over a THROWAWAY
// organization + user database; SQL on that database only. Run with
// `BASE_URL=http://localhost:5176 API_BASE_URL=http://localhost:3016 npx playwright test --project=axi-2810-profile-crud-page`.
const AXI_2810_SPEC = /AXI-2802\/AXI-2810-profile-crud-page\.spec\.ts$/;
// AXI-2811 (epic AXI-2802, A9) — the project-level variables page and the extension retarget in a
// real browser: a WORKTREE front-end (own Vite, 5174+) on the branch's backend sidecar (own RabbitMQ
// vhost) over a THROWAWAY organization + user database; SQL on that database only. Run with
// `BASE_URL=http://localhost:5177 API_BASE_URL=http://localhost:3017 npx playwright test --project=axi-2811-project-variables`.
const AXI_2811_SPEC = /AXI-2802\/AXI-2811-project-variables\.spec\.ts$/;
const AXI_2812_SPEC = /AXI-2802\/AXI-2812-feature-e2e\.spec\.ts$/;
// AXI-2814 (epic AXI-2802, A11) — field-clash choices in the FR46 pickers, real browser: a WORKTREE
// front-end (own Vite, 5174+) on the branch's backend sidecar (own RabbitMQ vhost) over a THROWAWAY
// organization + user database; SQL on that database only. Run with
// `BASE_URL=http://localhost:5179 API_BASE_URL=http://localhost:3019 npx playwright test --project=axi-2814-resolve-clashes`.
const AXI_2814_SPEC = /AXI-2802\/AXI-2814-resolve-clashes\.spec\.ts$/;
// AXI-2815 (epic AXI-2802, A12) — choosing a column's meaning at link: its own sidecar + worktree Vite.
const AXI_2815_SPEC = /AXI-2802\/AXI-2815-column-meaning\.spec\.ts$/;
// AXI-2820 (epic AXI-2802, A12) — the investigator surface opens the column-meaning modal in
// place instead of navigating to the team-only route: its own sidecar + worktree Vite.
const AXI_2820_SPEC = /AXI-2802\/AXI-2820-investigator-meaning\.spec\.ts$/;

// AXI-1305 (epic AXI-1292) — live-DB cross-tenant harness: no `page`/browser `context`
// at all, no app under test (it proves DB-level tenant isolation directly against an
// ephemeral Postgres it provisions itself — RUN_TENANT_HARNESS=1), so it has no
// business depending on the fixture-org `setup` project's storageState (same AXI-1831
// shape as every spec above). `trace`/`video`/`screenshot` off: there is no page to
// capture and no bearer token to risk recording (NFR6).
const AXI_1305_SPEC = /AXI-1292\/AXI-1305-[^/]+\.spec\.ts$/;

// AXI-2838 (epic AXI-1293) — the AXI-1149 two-tenant REST harness: API-only, every
// spec provisions its own principals/tenants over the gateway (`harness/tenancy.ts`
// `provisionTopology`), no `page`/browser `context` anywhere, so (same AXI-1831
// shape as every spec above) it has no business depending on the fixture-org
// `setup` project's storageState. A dedicated project with no `dependencies` lets
// the new CI job (`tenant-hardening-api-probes`) run it against its own ephemeral
// stack without the browser-app preflight `setup` performs. `trace`/`video`/
// `screenshot` off — no page to capture, and a trace would record the bearer
// token of every principal the harness mints (NFR6).
const AXI_1149_SPEC = /AXI-1149\/epic-[^/]+\.spec\.ts$/;

// AXI-2833 (epic AXI-1293) — internal-listener credential: API-only, own login, no `page`, no
// `setup` storageState (the AXI-1831 shape).
const AXI_2833_SPEC = /AXI-1293\/AXI-2833-internal-listener-auth\.spec\.ts$/;

// AXI-2834 (epic AXI-1293) — workspace update/policy/restore on the admin tier: API-only,
// self-provisioned principals, no `page`, no `setup` storageState (the AXI-1831 shape).
const AXI_2834_SPEC = /AXI-1293\/AXI-2834-workspace-admin-tier\.spec\.ts$/;
// AXI-2835 (epic AXI-1293) — PATCH /users/:id refuses a password: API-only, registers its own
// throwaway accounts, no `page`, no `setup` storageState (the AXI-1831 shape).
const AXI_2835_SPEC = /AXI-1293\/AXI-2835-password-change-current-check\.spec\.ts$/;

// AXI-2843 (epic AXI-1293 — AXI-2835 follow-up) — the gateway/front edge no longer accepts a
// password on PATCH /users/:id: API-only, registers its own throwaway accounts, no `page`, no
// `setup` storageState (the AXI-1831 shape).
const AXI_2843_SPEC = /AXI-1293\/AXI-2843-drop-password-field\.spec\.ts$/;

// AXI-2829 (epic AXI-1293) — clients/sites host organization: API-only, own login, no `page`,
// no `setup` storageState (the AXI-1831 shape).
const AXI_2829_SPEC = /AXI-1293\/AXI-2829-clients-sites-host-org\.spec\.ts$/;

// AXI-2827 (epic AXI-1293) — teams tenant confinement: API-only, own logins, no `page`, no
// `setup` storageState (the AXI-1831 shape).
const AXI_2827_SPEC = /AXI-1293\/AXI-2827-teams-tenant-confined\.spec\.ts$/;

// AXI-2828 (epic AXI-1293) — by-id user visibility: API-only, own logins, no `page`, no
// `setup` storageState (the AXI-1831 shape). Runs against a gateway with the two AXI-2828
// tenancy checks set to `enforce` (see the spec header).
const AXI_2828_SPEC = /AXI-1293\/AXI-2828-[^/]+\.spec\.ts$/;

// AXI-2830 (epic AXI-1293) — summaries/layout-presets by-id ownership + threshold/annotation
// writes on an unresolvable owner (FR32/FR35, R10): API-only, self-provisioned principals/orgs,
// no `page`, no `setup` storageState (the AXI-1831 shape). `AXI_2830_TENANCY_MODE=enforce`
// exercises the enforce-mode assertions; the shipped default (dry_run) is what the spec checks
// absent that override.
const AXI_2830_SPEC = /AXI-1293\/AXI-2830-by-id-ownership\.spec\.ts$/;

// AXI-2831 (epic AXI-1293) — client-exploration child ids bound to the verified project: API-only,
// own login, no `page`, no `setup` storageState (the AXI-1831 shape).
const AXI_2831_SPEC = /AXI-1293\/AXI-2831-client-exploration-child-ids\.spec\.ts$/;
// AXI-2289 (epic AXI-2280) — API-only NestJS 11 / Express 5 / puppeteer 25 runtime
// smoke; own project so it never inherits the `setup` project's storageState.
const AXI_2289_SPEC = /AXI-2280\/AXI-2289-nestjs11-runtime\.spec\.ts$/;

// AXI-2836 (epic AXI-1293) — a refused cross-tenant attempt is durably audited (HDS G10):
// API-only, self-provisioned principals/orgs, no `page`, no `setup` storageState (the
// AXI-1831 shape).
const AXI_2836_SPEC = /AXI-1293\/AXI-2836-cross-tenant-refusal-audit\.spec\.ts$/;

// AXI-2837 (epic AXI-1293) — legacy null-scope audit rows backfilled to the platform
// scope at event-service boot (residual R16): API-only, self-provisioned member, no
// `page`, no `setup` storageState (the AXI-1831 shape). Needs the harness seed (spec header).
const AXI_2837_SPEC = /AXI-1293\/AXI-2837-audit-workspace-backfill\.spec\.ts$/;

// AXI-2964 (epic AXI-2957, Area D) — base image + harness: process-driven only
// (`child_process` spawning `docker build`/the harness CLI), no `page`/browser
// `context`, no API login, no `setup` storageState dependency — the AXI-1831
// shape taken to its logical end (no HTTP server involved at all).
const AXI_2964_SPEC = /AXI-2957\/AXI-2964-base-image-harness\.spec\.ts$/;
const AXI_2961_SPEC = /AXI-2957\/AXI-2961-output-content-hash\.spec\.ts$/;
const AXI_2963_SPEC = /AXI-2957\/AXI-2963-external-operation-access\.spec\.ts$/;
const AXI_2977_SPEC = /AXI-2957\/AXI-2977-job-protocol\.spec\.ts$/;
const AXI_2966_SPEC = /AXI-2957\/AXI-2966-worker-agent\.spec\.ts$/;
const AXI_2981_SPEC = /AXI-2957\/AXI-2981-reencryption-conversion\.spec\.ts$/;
const AXI_2998_SPEC = /AXI-2957\/AXI-2998-streamed-transfers\.spec\.ts$/;
// AXI-2972 (epic AXI-2957, area G) — API-only vetting-pipeline admin HTTP
// surface spec (bio-compute's /v1/vetting/*), same style as AXI_2966_SPEC
// above. No browser/storageState dependency.
const AXI_2972_SPEC = /AXI-2957\/AXI-2972-vetting-pipeline\.spec\.ts$/;
// AXI-3003 (epic AXI-2957, area M1c) — API-only gateway streamed-transfer
// tenancy/size-cap spec (see AXI_3003_SPEC below).
const AXI_3003_SPEC = /AXI-2957\/AXI-3003-streamed-transfer-gateway\.spec\.ts$/;
// AXI-2959 (epic AXI-2957, area A2) — offline shell-out spec (same AXI-1687
// W5-step-3 pattern as AXI_2961_SPEC above), no browser/storageState dependency.
const AXI_2959_SPEC = /AXI-2957\/AXI-2959-rule-run-cancel\.spec\.ts$/;
// AXI-2967 (epic AXI-2957, area F2) — API-only worker-reliability spec (same
// AXI-1831 shape as AXI_2977_SPEC/AXI_2966_SPEC above), no browser/storageState
// dependency.
const AXI_2967_SPEC = /AXI-2957\/AXI-2967-worker-reliability\.spec\.ts$/;
// AXI-2969 (epic AXI-2957, area J) — offline shell-out spec (rerun verdict),
// same AXI-2961/AXI-2959 shape.
const AXI_2969_SPEC = /AXI-2957\/AXI-2969-rerun-verification\.spec\.ts$/;
// AXI-2970 (epic AXI-2957, area K) — API-only usage-metering/quotas/export spec, no
// browser/storageState dependency (same AXI-2963 shape above). AUTHORED, NOT RUN.
const AXI_2970_SPEC = /AXI-2957\/AXI-2970-usage-quotas\.spec\.ts$/;
// AXI-2971 (epic AXI-2957, area I) — API-only external-operations UI spec, no
// browser/storageState dependency (same shape above). AUTHORED, NOT RUN — see
// the spec's own header.
const AXI_2971_SPEC = /AXI-2957\/AXI-2971-external-operations-ui\.spec\.ts$/;
// AXI-2978 (epic AXI-2957, area H2) — offline shell-out spec (encrypted
// outputs/logs reader chokepoint + F2 advisories), same AXI-2961/AXI-2969 shape.
const AXI_2978_SPEC = /AXI-2957\/AXI-2978-encrypted-outputs-logs\.spec\.ts$/;

// AXI-3117 (epic AXI-3009) — project memory on the local agents stack, whose accounts are its own: each
// test signs in by itself, with no `setup` storageState. See the epic's SCENARIOS.md.
const AXI_3009_SPEC = /AXI-3009\/.+\.spec\.ts$/;

// AXI-3105 (epic AXI-3006) — acceptance of the agent service on the same stack, with the same sign-in.
const AXI_3006_SPEC = /AXI-3006\/.+\.spec\.ts$/;

// AXI-3105 — the other agent epics (AXI-3007, 3008, 3010, 3011, 3019), and the journeys across them, on the same stack, one worker.
const AGENT_EPICS_SPEC = /(AXI-(3007|3008|3010|3011|3019)|AGENTS-JOURNEYS)\/.+\.spec\.ts$/;

// AXI-3012 to AXI-3018 — report verification and its evaluation on the same stack, with the same sign-in.
// `word-pane.spec.ts` starts the Word pane itself; the other specs of AXI-3016 have a project of their own.
const REPORTS_SPEC = /(AXI-(301[234578]|3223)\/.+|AXI-3016\/word-pane)\.spec\.ts$/;
// AXI-3270: not named *.setup.ts, which the projects of the demo stack would run.
const REPORTS_PREPARE = /AXI-3015\/harness\/own-password\.prepare\.ts$/;

// Epic AXI-2120, stories AXI-3317 to AXI-3320: they sign in with the accounts of the local agents stack.
// They need a server that has these methods, which waits for axiome-bio-compute's main branch: run them with
// CLINICAL_METHODS=1. Without it the project does not exist, so asking for it fails instead of passing empty.
const CLINICAL_LOCAL_SPEC = /AXI-2120\/AXI-33.+\.spec\.ts$/;
const HAS_CLINICAL_METHODS = process.env.CLINICAL_METHODS === '1';

/**
 * Root Playwright configuration (AXI-1261 scaffold).
 *
 * Shared, single-source config: stories add spec files under `tests/<EPIC-KEY>/`
 * and never fork this file (NFR11). Later stories extend it in place —
 * environment targeting (AXI-1262), a fail-closed preflight `globalSetup`
 * (AXI-1263), the auth `setup` project (AXI-1264), and the artifact/report
 * policy (AXI-1268) — each marked below.
 */
// AXI-3016 — the Word add-in: its own people and projects over the API, its own pages (the pane
// at WORD_ADDIN_URL), so nothing from the fixture-org `setup` project.
const WORD_ADDIN_SPEC = /AXI-3016\/(?!word-pane)[^/]+\.spec\.ts$/;

export default defineConfig({
  testDir: './tests',
  // Fail-closed preflight (AXI-1263): verifies front-end/API reachability and the
  // seed baseline before any test; aborts with the reserved infra-fault code (FR9/FR10).
  globalSetup: './preflight/global-setup.ts',
  // One folder per epic (tests/<EPIC-KEY>/); path filter runs full suite, a single
  // epic, or a single story with no config change (AC2, FR4).
  fullyParallel: true,
  forbidOnly: IS_CI,
  // Baseline timeout (AXI-1782). This governs TESTS that do not set their own, and —
  // the reason it is here — every `beforeAll`/`afterAll` HOOK in the suite:
  // `test.describe.configure({ timeout })` applies to tests only, never to hooks, so
  // before this line every AXI-1717 seeding hook ran on the Playwright default of 30s
  // while the tests it seeded were given 300s–420s. A hook that instantiates a plan and
  // waits on real backend runs cannot finish in 30s under load, which surfaced as hook
  // timeouts that moved between describe blocks from run to run. Per-describe overrides
  // still govern individual test budgets; this only raises the floor (NFR11: extend this
  // file in place, never fork it).
  timeout: 120_000,
  // Retry policy: capped at one in CI, zero locally, so a retry-pass stays visible
  // rather than hidden (FR40, formalized by AXI-1268).
  retries: IS_CI ? 1 : 0,
  workers: undefined,
  // Reporters (FR27): list for the console, JUnit XML for the CI gate, HTML for
  // humans. Both JUnit and HTML are emitted on every run and published as CI
  // artifacts (AXI-1267 upload step); retained 90 days as qualification evidence
  // for the release line (NFR9). JSON carries the per-test step detail (incl.
  // `page.goto` navigations) that `epic-acceptance.ts` reads to build the
  // Feature/Description/Deeplink table in the acceptance report.
  reporter: [
    ['list'],
    ['junit', { outputFile: 'test-results/junit.xml' }],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  use: {
    baseURL: BASE_URL,
    // A trace, screenshot, and video are retained for every FAILING test — kept
    // on failure regardless of retry, so a first-and-only failure still has full
    // artifacts (FR26/AC14). Passing tests keep nothing (cost).
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    // Auth setup project (AXI-1264): authenticates each role once and persists a
    // storageState the test project consumes (FR12).
    {
      name: 'setup',
      testMatch: /.*\.setup\.ts/,
    },
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Default to the admin role; a spec needing another role overrides with
        // `test.use({ storageState: storageStateFor('user') })`, and one testing
        // the login flow itself opts out with an empty storageState.
        storageState: storageStateFor('admin'),
      },
      dependencies: ['setup'],
      testIgnore: [/.*\.setup\.ts/, SHADOW_RUN_SPEC, EVIDENCE_API_SPEC, AUTH_SUITE_SPEC, PROD_SUITE_SPEC, AXI_2410_SPEC, AXI_2422_REGISTRY_SPEC, AXI_2549_SPEC, HANDOVER_SPEC, AXI_2647_SPEC, AXI_2659_SPEC, AXI_2608_SPEC, AXI_2680_SPEC, AXI_2704_SPEC, AXI_2705_SPEC, AXI_1051_EPIC_SPEC, AXI_2734_SPEC, AXI_2803_SPEC, AXI_2804_SPEC, AXI_2805_SPEC, AXI_2806_SPEC, AXI_2809_SPEC, AXI_2807_SPEC, AXI_2813_SPEC, AXI_2810_SPEC, AXI_2811_SPEC, AXI_2812_SPEC, AXI_2814_SPEC, AXI_2815_SPEC, AXI_2820_SPEC, AXI_1305_SPEC, AXI_1149_SPEC, AXI_2833_SPEC, AXI_2834_SPEC, AXI_2835_SPEC, AXI_2843_SPEC, AXI_2829_SPEC, AXI_2827_SPEC, AXI_2828_SPEC, AXI_2830_SPEC, AXI_2831_SPEC, AXI_2289_SPEC, AXI_2607_SPEC, AXI_2600_E3_SPEC, AXI_2856_SPEC, AXI_2836_SPEC, AXI_2837_SPEC, AXI_2960_SPEC, AXI_2964_SPEC, AXI_2961_SPEC, AXI_2963_SPEC, AXI_2977_SPEC, AXI_2981_SPEC, AXI_2959_SPEC, AXI_2966_SPEC, AXI_2967_SPEC, AXI_2998_SPEC, AXI_2972_SPEC, AXI_2969_SPEC, AXI_2970_SPEC, AXI_2971_SPEC, AXI_3003_SPEC, AXI_2978_SPEC, AXI_3009_SPEC, AXI_3006_SPEC, AGENT_EPICS_SPEC, CLINICAL_LOCAL_SPEC, REPORTS_SPEC, WORD_ADDIN_SPEC],
    },
    // AXI-1831 — the shadow-run spec is API-only (admin token via
    // `apiRequest.newContext()`, never a `page`/browser `context`): it has no
    // UI interaction and therefore no business depending on the `setup`
    // project's persisted `storageState`. Left under the `chromium` project,
    // `apiRequest.newContext()` (the bare `request` import from
    // `@playwright/test`, not a fixture) still inherits the ACTIVE project's
    // `use` config as its defaults, including `storageState` — so running
    // `--no-deps` (needed so `setup` doesn't hit the front-end/API the
    // shadow-run spec doesn't use) skipped the login that would have written
    // `.auth/admin.json`, and the inherited `storageState` path pointed at a
    // file that was never created: `ENOENT .auth/admin.json`, before any API
    // call. A dedicated project with no `storageState` and no `dependencies`
    // removes the inheritance entirely; the spec already does its own admin
    // login over the API (`createAdminShadowRunAuth`), so it needs nothing
    // from the `setup` project. `npx playwright test <shadow-run-spec>
    // --no-deps` now runs cleanly.
    {
      name: 'shadow-run-api',
      testMatch: SHADOW_RUN_SPEC,
    },
    // AXI-2065 (same AXI-1831 reasoning): read-only, demo-stack-only API spec.
    {
      name: 'evidence-api',
      testMatch: EVIDENCE_API_SPEC,
    },
    // AXI-2315 — API-only auth suite, no browser/storageState dependency.
    {
      name: 'auth-api',
      testMatch: AUTH_SUITE_SPEC,
    },
    // AXI-2318 — prod E2E daily suite + its infra verification (see PROD_SUITE_SPEC).
    {
      name: 'prod-suite-api',
      testMatch: PROD_SUITE_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2960 (epic AXI-2957) — API-only, own admin login, no browser/storageState
    // dependency (see AXI_2960_SPEC above).
    {
      name: 'axi-2960-api',
      testMatch: AXI_2960_SPEC,
    },
    // AXI-2410 (epic AXI-2414) — API-only, own admin login, no browser/storageState
    // dependency (see AXI_2410_SPEC above).
    {
      name: 'axi-2410-api',
      testMatch: AXI_2410_SPEC,
    },
    // AXI-2424 (epic AXI-2422) — API-only Registry v0 specs (see AXI_2422_REGISTRY_SPEC above).
    {
      name: 'axi-2422-registry-api',
      testMatch: AXI_2422_REGISTRY_SPEC,
    },
    // AXI-2549 (epic AXI-2540) — API-only ingestion watchdog/retry spec (see AXI_2549_SPEC above).
    {
      name: 'axi-2549-api',
      testMatch: AXI_2549_SPEC,
    },
    // AXI-2958 (epic AXI-2957, area A1) — API-only durable-jobs spec (see AXI_2958_SPEC above).
    {
      name: 'axi-2958-api',
      testMatch: AXI_2958_SPEC,
    },
    // AXI-2961 (epic AXI-2957, area B2) — offline shell-out spec, no browser/storageState
    // dependency (see AXI_2961_SPEC above).
    {
      name: 'axi-2961-api',
      testMatch: AXI_2961_SPEC,
    },
    // AXI-2963 (epic AXI-2957, area C2) — API-only external-operation-access spec, no
    // browser/storageState dependency (see AXI_2963_SPEC above).
    {
      name: 'axi-2963-api',
      testMatch: AXI_2963_SPEC,
    },
    // AXI-2977 (epic AXI-2957, area F3) — API-only ext.* job-protocol spec, no
    // browser/storageState dependency (see AXI_2977_SPEC above).
    {
      name: 'axi-2977-api',
      testMatch: AXI_2977_SPEC,
    },
    // AXI-2966 (epic AXI-2957, area F1) — API-only worker-agent spec (fingerprint
    // binding, pool equality, unclaimed-cancel, FR54 result forwarding), no
    // browser/storageState dependency (see AXI_2966_SPEC above).
    {
      name: 'axi-2966-api',
      testMatch: AXI_2966_SPEC,
    },
    // AXI-2972 (epic AXI-2957, area G) — API-only vetting-pipeline admin HTTP
    // surface spec (determinism-run/sign), no browser/storageState dependency
    // (see AXI_2972_SPEC above).
    {
      name: 'axi-2972-api',
      testMatch: AXI_2972_SPEC,
    },
    // AXI-2981 (epic AXI-2957, area M2) — API-only re-encryption conversion/key-removal
    // spec, no browser/storageState dependency (see AXI_2981_SPEC above). AUTHORED, NOT
    // RUN: targets story I's (AXI-2971) expected gateway routes.
    {
      name: 'axi-2981-api',
      testMatch: AXI_2981_SPEC,
    },
    // AXI-2959 (epic AXI-2957, area A2) — offline shell-out spec, no browser/storageState
    // dependency (see AXI_2959_SPEC above).
    {
      name: 'axi-2959-api',
      testMatch: AXI_2959_SPEC,
    },
    // AXI-2967 (epic AXI-2957, area F2) — API-only worker-reliability spec
    // (client-caused failure is terminal, never retried), no browser/storageState
    // dependency (see AXI_2967_SPEC above).
    {
      name: 'axi-2967-api',
      testMatch: AXI_2967_SPEC,
    },
    // AXI-2998 (epic AXI-2957, area M1b) — API-only streamed-transfers spec
    // (see AXI_2998_SPEC above). AUTHORED, NOT RUN: needs a reachable object
    // store + resolvable client-key secret this session's worktree did not
    // stand up; see the spec's file header.
    {
      name: 'axi-2998-api',
      testMatch: AXI_2998_SPEC,
    },
    // AXI-2969 (epic AXI-2957, area J) — offline shell-out spec, no browser/storageState
    // dependency (see AXI_2969_SPEC above).
    {
      name: 'axi-2969-api',
      testMatch: AXI_2969_SPEC,
    },
    // AXI-3003 (epic AXI-2957, area M1c) — API-only gateway streamed-transfer
    // tenancy/size-cap spec (see AXI_3003_SPEC above). AUTHORED, NOT RUN: no
    // reachable gateway in this session's environment; see the spec's file
    // header and the story's handoff report.
    {
      name: 'axi-3003-api',
      testMatch: AXI_3003_SPEC,
    },
    // AXI-2970 (epic AXI-2957, area K) — API-only usage-metering/quotas/export spec, no
    // browser/storageState dependency (see AXI_2970_SPEC above).
    {
      name: 'axi-2970-api',
      testMatch: AXI_2970_SPEC,
    },
    // AXI-2971 (epic AXI-2957, area I) — API-only external-operations UI spec, no
    // browser/storageState dependency (see AXI_2971_SPEC above).
    {
      name: 'axi-2971-api',
      testMatch: AXI_2971_SPEC,
    },
    // AXI-2978 (epic AXI-2957, area H2) — offline shell-out spec (encrypted
    // outputs/logs, reader chokepoint, F2 advisories), no browser/storageState
    // dependency (see AXI_2978_SPEC above).
    {
      name: 'axi-2978-api',
      testMatch: AXI_2978_SPEC,
    },
    // AXI-2601 (epic AXI-2598) — handover suite, rehearsal mode (see HANDOVER_SPEC above).
    {
      name: 'handover-api',
      testMatch: HANDOVER_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2647 (epic AXI-2630) — ADR-002 acceptance tests: API-only mostly, plus one
    // real browser `page` for AC3 (see AXI_2647_SPEC above). No `setup` dependency,
    // no inherited storageState — the spec signs itself in, API and browser alike.
    {
      name: 'axi-2647-adr002',
      testMatch: AXI_2647_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-2609/AXI-2610 (epic AXI-2600) — E3 post-run candidates (see AXI_2600_E3_SPEC above).
    {
      name: 'axi-2600-e3',
      testMatch: AXI_2600_E3_SPEC,
      use: { ...devices['Desktop Chrome'], trace: 'off', video: 'off' },
    },
    // AXI-2659 (epic AXI-2630) — plan-to-four-images rehearsal (see AXI_2659_SPEC above).
    // No `setup` dependency, no inherited storageState — the spec signs itself in.
    {
      name: 'axi-2659-plan-to-four-images',
      testMatch: AXI_2659_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-2607 (epic AXI-2599) — preset-built-through-the-screens showcase (see
    // AXI_2607_SPEC above). No `setup` dependency, no inherited storageState.
    {
      name: 'axi-2607-ui-preset-showcase',
      testMatch: AXI_2607_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-2608 (epic AXI-2599, validation debt) — Study page states capture (see
    // AXI_2608_SPEC above). No `setup` dependency, no inherited storageState.
    {
      name: 'axi-2608-study-states-capture',
      testMatch: AXI_2608_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-2680 (epic AXI-2679) — save as workflow (see AXI_2680_SPEC above). Signs itself in.
    {
      name: 'axi-2680-save-as-workflow',
      testMatch: AXI_2680_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-2704 (epic AXI-2679, bug fix) — result page names/draws the saved workflow (see
    // AXI_2704_SPEC above). Signs itself in.
    {
      name: 'axi-2704-result-page-workflow',
      testMatch: AXI_2704_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-2705 (epic AXI-2679, bug fix) — per-stratum answer/evidence (see AXI_2705_SPEC
    // above). Signs itself in.
    {
      name: 'axi-2705-stratified-result',
      testMatch: AXI_2705_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-1051 (Workflow 5) — poster removal epic spec (see AXI_1051_EPIC_SPEC above). API-only.
    {
      name: 'axi-1051-poster-removal',
      testMatch: AXI_1051_EPIC_SPEC,
    },
    // AXI-2734 (epic AXI-2733) — API-only authority spec (see AXI_2734_SPEC above).
    {
      name: 'axi-2734-user-create-authz',
      testMatch: AXI_2734_SPEC,
    },
    // AXI-2803 (epic AXI-2802) — API-only profile identity A/B (see AXI_2803_SPEC above).
    {
      name: 'axi-2803-profile-identity',
      testMatch: AXI_2803_SPEC,
    },
    // AXI-2804 (epic AXI-2802) — database profile store A/B (see AXI_2804_SPEC above).
    {
      name: 'axi-2804-profile-db-store',
      testMatch: AXI_2804_SPEC,
    },
    // AXI-2805 (epic AXI-2802) — profile scope, organization access and permissions A/B (see AXI_2805_SPEC above).
    {
      name: 'axi-2805-profile-scope-access',
      testMatch: AXI_2805_SPEC,
    },
    // AXI-2806 (epic AXI-2802) — compose 1..N profiles per project A/B (see AXI_2806_SPEC above).
    {
      name: 'axi-2806-compose-profiles',
      testMatch: AXI_2806_SPEC,
    },
    // AXI-2813 (epic AXI-2802, A4b) — create refuses the legacy field A/B (see AXI_2813_SPEC above).
    {
      name: 'axi-2813-create-profile-list-only',
      testMatch: AXI_2813_SPEC,
    },
    // AXI-2809 (epic AXI-2802, A7) — multi-select profile pickers, real browser (see AXI_2809_SPEC above).
    {
      name: 'axi-2809-profile-pickers',
      testMatch: AXI_2809_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-2807 (epic AXI-2802) — profile versions and re-match A/B (see AXI_2807_SPEC above).
    {
      name: 'axi-2807-profile-versions',
      testMatch: AXI_2807_SPEC,
    },
    // AXI-2810 (epic AXI-2802, A8) — semantic profile CRUD page, real browser (see AXI_2810_SPEC above).
    {
      name: 'axi-2810-profile-crud-page',
      testMatch: AXI_2810_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-2811 (epic AXI-2802, A9) — project-level variables page, real browser (see AXI_2811_SPEC above).
    {
      name: 'axi-2811-project-variables',
      testMatch: AXI_2811_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-2812 (epic AXI-2802, A10) — feature-level cross-area E2E (see AXI_2812_SPEC above).
    {
      name: 'axi-2812-feature-e2e',
      testMatch: AXI_2812_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-2814 (epic AXI-2802, A11) — field-clash choices, real browser (see AXI_2814_SPEC above).
    {
      name: 'axi-2814-resolve-clashes',
      testMatch: AXI_2814_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-2815 (epic AXI-2802, A12) — a column's meaning chosen at link, real browser (see AXI_2815_SPEC above).
    {
      name: 'axi-2815-column-meaning',
      testMatch: AXI_2815_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-2820 (epic AXI-2802, A12) — investigator in-place column-meaning choice, real browser
    // (see AXI_2820_SPEC above).
    {
      name: 'axi-2820-investigator-meaning',
      testMatch: AXI_2820_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    // AXI-1305 (epic AXI-1292) — live-DB cross-tenant harness (see AXI_1305_SPEC above).
    // No browser, no `setup` dependency, no app-reachability preflight relevance.
    {
      name: 'axi-1305-tenant-harness',
      testMatch: AXI_1305_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2838 (epic AXI-1293) — the AXI-1149 two-tenant REST harness (see
    // AXI_1149_SPEC above). No browser, no `setup` dependency; the CI job runs
    // this project with BASE_URL/API_BASE_URL pointed at its own ephemeral stack.
    {
      name: 'axi-1149-tenant-hardening-api',
      testMatch: AXI_1149_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2833 (epic AXI-1293) — internal-listener credential (see AXI_2833_SPEC above).
    {
      name: 'axi-2833-internal-listener-auth',
      testMatch: AXI_2833_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2834 (epic AXI-1293) — workspace admin tier (see AXI_2834_SPEC above).
    {
      name: 'axi-2834-workspace-admin-tier',
      testMatch: AXI_2834_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2835 (epic AXI-1293) — password only with the current one (see AXI_2835_SPEC above).
    {
      name: 'axi-2835-password-change',
      testMatch: AXI_2835_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2843 (epic AXI-1293) — password dropped at the front/gateway edge (see
    // AXI_2843_SPEC above).
    {
      name: 'axi-2843-drop-password-field',
      testMatch: AXI_2843_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2829 (epic AXI-1293) — clients/sites host organization (see AXI_2829_SPEC above).
    {
      name: 'axi-2829-clients-sites-host-org',
      testMatch: AXI_2829_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2827 (epic AXI-1293) — teams tenant confinement (see AXI_2827_SPEC above).
    {
      name: 'axi-2827-teams-tenant-confined',
      testMatch: AXI_2827_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2828 (epic AXI-1293) — by-id user visibility (see AXI_2828_SPEC above).
    {
      name: 'axi-2828-users-by-id-visibility',
      testMatch: AXI_2828_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2830 (epic AXI-1293) — summaries/layout-presets/threshold by-id ownership (see
    // AXI_2830_SPEC above).
    {
      name: 'axi-2830-by-id-ownership',
      testMatch: AXI_2830_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2831 (epic AXI-1293) — client-exploration child ids (see AXI_2831_SPEC above).
    {
      name: 'axi-2831-client-exploration-child-ids',
      testMatch: AXI_2831_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2289 (epic AXI-2280) — runtime-migration smoke (see AXI_2289_SPEC above).
    {
      name: 'axi-2289-nestjs11-runtime',
      testMatch: AXI_2289_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2856 (epic AXI-2414) — AC60 slide-3 golden check (see AXI_2856_SPEC above).
    {
      name: 'axi-2856-golden-api',
      testMatch: AXI_2856_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2836 (epic AXI-1293) — durable cross-tenant refusal audit (see AXI_2836_SPEC above).
    {
      name: 'axi-2836-cross-tenant-refusal-audit',
      testMatch: AXI_2836_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2837 (epic AXI-1293) — audit scope backfill (see AXI_2837_SPEC above).
    {
      name: 'axi-2837-audit-workspace-backfill',
      testMatch: AXI_2837_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
    },
    // AXI-2964 (epic AXI-2957, Area D) — base image + harness (see AXI_2964_SPEC above).
    {
      name: 'axi-2964-base-image-harness',
      testMatch: AXI_2964_SPEC,
      use: { trace: 'off', video: 'off', screenshot: 'off' },
      timeout: 5 * 60 * 1000,
    },
    // AXI-3117 (epic AXI-3009) — project memory (see AXI_3009_SPEC above). A trace would hold a token.
    {
      name: 'axi-3009-agents-local',
      testMatch: AXI_3009_SPEC,
      dependencies: ['reports-agents-local-prepare'],
      use: { ...devices['Desktop Chrome'], locale: 'en-GB', trace: 'off', actionTimeout: 20_000 },
    },
    // AXI-3105 (epic AXI-3006) — one worker only: these tests switch agents off and stop the service.
    {
      name: 'axi-3006-agents-local',
      testMatch: AXI_3006_SPEC,
      dependencies: ['reports-agents-local-prepare'],
      use: { ...devices['Desktop Chrome'], locale: 'en-GB', trace: 'off', actionTimeout: 20_000 },
    },
    // AXI-3105 — the other agent epics (see AGENT_EPICS_SPEC above); each epic's SCENARIOS.md says what it proves.
    {
      name: 'agent-epics-agents-local',
      testMatch: AGENT_EPICS_SPEC,
      dependencies: ['reports-agents-local-prepare'],
      use: { ...devices['Desktop Chrome'], locale: 'en-GB', trace: 'off', actionTimeout: 20_000 },
    },
    // A password that the seed gave does not sign: the seeded signer makes it their own first. For a moment it is
    // another one, so every project that signs in as that person waits for this one.
    {
      name: 'reports-agents-local-prepare',
      testMatch: REPORTS_PREPARE,
      use: { trace: 'off' },
    },
    // Epics AXI-3012 to AXI-3018. Each spec makes its own report space. A trace would hold a token.
    // CHROMIUM_PATH: a browser that is already installed, where Playwright's own can't be downloaded.
    {
      name: 'reports-agents-local',
      testMatch: REPORTS_SPEC,
      dependencies: ['reports-agents-local-prepare'],
      expect: { timeout: 20_000 },
      use: {
        ...devices['Desktop Chrome'],
        locale: 'en-GB',
        trace: 'off',
        actionTimeout: 20_000,
        launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
      },
    },
    ...(HAS_CLINICAL_METHODS ? [{
      name: 'clinical-agents-local',
      testMatch: CLINICAL_LOCAL_SPEC,
      dependencies: ['reports-agents-local-prepare'],
      expect: { timeout: 20_000 },
      use: { ...devices['Desktop Chrome'], locale: 'en-GB', trace: 'off' as const, actionTimeout: 20_000, launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined } },
    }] : []),
    {
      name: 'axi-3016-word-addin',
      testMatch: WORD_ADDIN_SPEC,
      dependencies: ['reports-agents-local-prepare'],
      use: { ...devices['Desktop Chrome'], trace: 'off', video: 'off', launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined } },
    },
  ],
});
