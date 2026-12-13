# Client report — Dunn's post-hoc test

Project: E2E AXI-2601 handover rehearsal 20261117T132117-jy9f (6a09bcb7-ee3d-44b7-bcef-c6629e5d837a) · Run eba74752-7dcd-4fef-9bcb-ae20fe1f1055
Generated: 17/11/2026 13:21 UTC — automatically, when the run completed
Report SHA-256: sha256:9a411c2532ecaa31dddb1867ead6e42c152c518734a0389bb31210b9a9005dcb
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run f95a9a10-d838-410f-a6fe-c5df256f364c, which ran version 1 of the project's Statistical Analysis Plan.

SAP title, verbatim:

```
MAG4 Tableau 2 — statistical analysis plan
```

Question Q3 (secondary), verbatim:

```
Does the IgG4 anti-microbiota reference ENT-059 differ between ACR/EULAR 2019 clusters?
```

Estimand (ICH E9(R1)), verbatim:

```
Population: Patients with IgG4-related disease in the MAG4 cohort
Variable: IgG4 anti-microbiota reference ENT-059
Intercurrent events: None anticipated (cross-sectional measurement)
Population-level summary: Difference in distributions across clusters (Kruskal-Wallis, Dunn post-hoc)
Treatment comparison: Clusters C1, C2, C3, C4
```

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run f95a9a10-d838-410f-a6fe-c5df256f364c (GET /api/v1/projects/6a09bcb7-ee3d-44b7-bcef-c6629e5d837a/saps/dc97fcbf-1242-41fd-b0f0-bde35e9c96ef/runs/f95a9a10-d838-410f-a6fe-c5df256f364c/report, or Download report on the SAP run's page).

## Answer

Not recorded — no answer sentence was rendered for this run.

## Figure

- Figure: the run's recommended chart, rendered at download with the run's chart style — image charts/figure.png (manifest.json records whether it was produced)

## Results

- n per test: C1: 7, C2: 3, C3: 3, C4: 10
- Parameters as run: none recorded
- Family size (multiple-testing correction): 6 comparisons (Holm correction within this run)
- Mode: not recorded

## Methods

The groups of cluster_selon_acr_eular_2019 were compared pairwise on microbiote_igg4_ent_059 with Dunn's post-hoc test; p-values were adjusted with the Holm method over a family of 6 comparisons, computed with axiome-bio-compute/stats_execution 1.0.0. Group sizes: C1: 7, C2: 3, C3: 3, C4: 10.

## Record

- Data hash: sha256:8ed420ead1eb359256e72394c67636a070b2cba9d678e53ffde0d73374e9c5ef (dataset 2a8fe4e0-5700-4b76-aedc-0e9b6c23d141, version 2)
- Method: stats.dunn_posthoc · rule STAT-DUNN-POSTHOC version 2 · determinism hash sha256:845f3a53ab3c4e8d41da7b0447431da5a74a58efd7393af748b98d6abb23b23f
- Software: library axiome-bio-compute/stats_execution 1.0.0 · executor 1.0.0 · build not recorded
- Run fingerprint: sha256:a6c031bcc18bcbb99a4cb56d05a9e63ce6575584d58ef0cea2a36e0bea658992
- Result snapshot: 4baf8449-155d-4ab7-9d29-ff7ffc619af5
- SAP run: f95a9a10-d838-410f-a6fe-c5df256f364c · SAP version 676df717-ccf0-4909-9005-185598410ab3 · version 1 · content hash sha256:55d2acb7b9f6e2b8190108133f381a999ea74249bf2f4f062c297d2630cfc0ed · question Q3 (a9a6a4eb-3d10-4c99-9604-c05cebdd2978)
