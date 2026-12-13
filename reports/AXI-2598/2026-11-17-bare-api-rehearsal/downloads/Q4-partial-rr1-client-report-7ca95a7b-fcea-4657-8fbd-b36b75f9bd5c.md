# Client report — Partial correlation

Project: E2E AXI-2601 handover rehearsal 20261117T132117-jy9f (6a09bcb7-ee3d-44b7-bcef-c6629e5d837a) · Run 7ca95a7b-fcea-4657-8fbd-b36b75f9bd5c
Generated: 17/11/2026 13:21 UTC — automatically, when the run completed
Report SHA-256: sha256:76a0ef1c2372ac80b5efc1e8a545eb7b284a647f3ba777ea88ac07cd48d44255
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run f95a9a10-d838-410f-a6fe-c5df256f364c, which ran version 1 of the project's Statistical Analysis Plan.

SAP title, verbatim:

```
MAG4 Tableau 2 — statistical analysis plan
```

Question Q4 (secondary), verbatim:

```
Is the IgG4 anti-microbiota reference ENT-059 associated with the IgG4-RD responder index independently of serum IgG4?
```

Estimand (ICH E9(R1)), verbatim:

```
Population: Patients with IgG4-related disease in the MAG4 cohort
Variable: IgG4 anti-microbiota reference ENT-059 and IgG4-RD responder index
Intercurrent events: None anticipated (cross-sectional measurement)
Population-level summary: Partial Spearman correlation adjusted for serum IgG4
Treatment comparison: Not a group comparison: association adjusted for serum IgG4
```

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run f95a9a10-d838-410f-a6fe-c5df256f364c (GET /api/v1/projects/6a09bcb7-ee3d-44b7-bcef-c6629e5d837a/saps/dc97fcbf-1242-41fd-b0f0-bde35e9c96ef/runs/f95a9a10-d838-410f-a6fe-c5df256f364c/report, or Download report on the SAP run's page).

## Answer

Not recorded — no answer sentence was rendered for this run.

## Figure

- Figure: the run's recommended chart, rendered at download with the run's chart style — image charts/figure.png (manifest.json records whether it was produced)

## Results

- n per test: overall: 23
- Parameters as run:
  - alternative: two_sided
  - method: spearman
- Family size (multiple-testing correction): not applicable — this test declares no multiple-testing correction
- Mode: not recorded

## Methods

The relationship between microbiote_igg4_ent_059 and igg4_rd_ri, controlling for igg4_g_l, was measured with a spearman partial correlation (two_sided alternative), computed with pingouin 0.5.5.

## Record

- Data hash: sha256:8ed420ead1eb359256e72394c67636a070b2cba9d678e53ffde0d73374e9c5ef (dataset 2a8fe4e0-5700-4b76-aedc-0e9b6c23d141, version 2)
- Method: stats.partial_correlation · rule STAT-PARTIAL-CORRELATION version 2 · determinism hash sha256:7516ec977f4528ed70c3638f6b3a71196833cd2e7565b9eb22274b607719961b
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:f404962da2af09a04d8c0a2d81408396fa00c75f9f98e8b690c641ab84b7f82c
- Result snapshot: 902a76e9-9002-476f-a1e3-ba1c0a4cd817
- SAP run: f95a9a10-d838-410f-a6fe-c5df256f364c · SAP version 676df717-ccf0-4909-9005-185598410ab3 · version 1 · content hash sha256:55d2acb7b9f6e2b8190108133f381a999ea74249bf2f4f062c297d2630cfc0ed · question Q4 (a9c440e9-f321-47df-a7de-57ad1271ceed)
