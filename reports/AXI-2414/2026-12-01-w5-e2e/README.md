# AXI-2414 Guided Wizard Follow-up: W5 E2E run (2026-12-01)

Stack: an isolated per-run compose stack (`axi2414w5`, fresh database) serving `main` as of 2026-12-01. It never used the shared demo gateway or frontend, and it never wrote to the demo DB.
Run mode: one spec at a time, `--workers=1`, recorded LLM transport. Logs and traces stay out of the repo (traces carry a bearer token).

## Results per spec (final fresh-DB pass, with the spec fixes on this branch)

Specs use serial describes, so the first failure in a file stops the rest of it ("did not run").

| Spec | Passed | Failed | Did not run | Failing test | Triage |
| --- | --- | --- | --- | --- | --- |
| AXI-2406 chart presets | 4 | 1 | 5 | 2406.3 expects 18 bracket shapes, gets 36 | **Product defect, filed as AXI-2845** (bracket drawn twice: `group_comparison` builder + preset overlay) |
| AXI-2407 restrictTo | 10 | 1 | 0 | 2407.9 `recording_missing` | Environment: no LLM recording for the fresh tenant's vocabulary |
| AXI-2408 stratifyBy | 2 | 1 | 7 | 2408.1 expects 3 KW + 3 Dunn nodes, gets 1 | Spec drift: AXI-2643 compiles stratified post-hoc to one run with a per-reference pivot |
| AXI-2409 T2 groups | 3 | 1 | 4 | 2409.2 expects no `filter` node for the full level set | Spec drift: AXI-2453 narrows observed-but-undeclared levels away with an `in` filter |
| AXI-2410 display labels | 4 | 0 | 2 skipped | (none) | 2410.1 and 2410.2 are manual by design |
| AXI-2411 post-hoc choice | 7 | 1 | 2 | 2411.5b: `microbiote_igg4_cer_228` is "not a continuous column" | Spec drift (likely): the AXI-2390 semantic profile pivots the wide `microbiote_igg4_*` columns to a long `pct` measure keyed by a `reference` qualifier. The spec should name `pct` restricted to `reference=cer_228` |
| AXI-2412 variant + evidence | 8 | 1 | 0 | 2412.7 times out on `input[type=email]` | Harness drift: `/login` sends a signed-in browser to the dashboard, so the second-user sign-in needs a fresh context |
| AXI-2413 no-question title | 3 | 0 | 0 | (none) | (none) |

Earlier individual reruns (before this pass) also showed failures in tests that this pass never reached:
- 2406.6 expects chart type `box_plot` and gets `group_comparison`. This is drift from AXI-2642.
- 2408.8, 2409.6 and 2411.6 fail with `recording_missing`. This is an environment gap.

## Spec-only fixes on this branch
1. AXI-2406.1: strip `variants` before the `toEqual` (the field was added by AXI-2412).
2. AXI-2408.4: read the KW and Dunn rows by `feature` from the single pivoted result (post-AXI-2643). Not yet exercised, because 2408.1 still fails first.
3. AXI-2412.1: whitespace-tolerant `fillcolor` match. Verified green.
4. AXI-2413: T1 now needs a `groups` slot. Verified green (3/3).

Still stale and not fixed: 2406.6, 2408.1, 2409.2, 2411.5b, 2412.7 (see the triage above).
`AXI-2414-w5-golden-slide3.spec.ts` and the fixture `mag4-final-tableau2-synthetic.csv` are an **unrun draft**.

## Golden checks
- **AC56 (slide2_Q1, stratified T2): matches.** These values were read from the result-page API of run GR-e7d80e6d on the isolated stack, which used the synthetic reference fixture, not the real data.
  - Kruskal-Wallis p: ENT 059 = 0.003927 (H=11.08), CER 229 = 0.009269 (H=9.36), CER 215 et 234 = 0.1805 (n.s.).
  - Dunn, Holm-adjusted p:
    - ENT 059: HD vs IgG4-RD 0.0217, IgG4-RD vs SD 0.0217, HD vs SD 0.967.
    - CER 229: 0.0378, 0.0378, 0.934.
    - CER 215 et 234: 0.437, 0.211, 0.325.
  - One answer sentence per stratum (n=46).
  - Not re-derived independently.
- **AC60 slide 3 (slide3_clusters, slide3_heatmap): NOT DONE.** No analyses with those names exist in the demo DB. The reference values to verify are in `axiome-docs/demo/mag4-microbiote/final/final-trace.json`:
  - slide3_clusters: KW H=4.871, p=0.1815, n=23, no Dunn.
  - Mann-Whitney: p=0.371.
  - slide3_heatmap: 42 rows; ENT059 x TFH rho 0.43, p 0.045, q 0.054.

## Manual-E2E residue (needs human eyes or recordings)
- 2410.1 and 2410.2.
- 2409.7, 2408.9, 2412.8 (the slide-3 visual).
- The UI scenarios that depend on LLM recordings: 2407.9, 2408.8, 2409.6, 2411.6.
