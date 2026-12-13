# Client report — Kruskal-Wallis test

Project: E2E AXI-2601 handover rehearsal 20261117T132117-jy9f (6a09bcb7-ee3d-44b7-bcef-c6629e5d837a) · Run 4f690b3f-2479-45f6-b0f8-2aa31b2b806f
Generated: 17/11/2026 13:21 UTC — automatically, when the run completed
Report SHA-256: sha256:7bd65db5ae8e4d08dfbd8bc5b6ebaebcb3e3556553aefca3141bb8f9e479de05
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
- Family size (multiple-testing correction): not applicable — this test declares no multiple-testing correction
- Mode: not recorded

## Methods

The groups of cluster_selon_acr_eular_2019 were compared on microbiote_igg4_ent_059 with the Kruskal-Wallis test, computed with pingouin 0.5.5. Group sizes: C1: 7, C2: 3, C3: 3, C4: 10.

## Record

- Data hash: sha256:8ed420ead1eb359256e72394c67636a070b2cba9d678e53ffde0d73374e9c5ef (dataset 2a8fe4e0-5700-4b76-aedc-0e9b6c23d141, version 2)
- Method: stats.kruskal_wallis · rule STAT-KRUSKAL-WALLIS version 3 · determinism hash sha256:b4e7074be9c3323f2866cc4b8d854d6c54947e3b3a785304082a32c9cd794288
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:fbbb27d45a09c9263496dd83737bc76baecba3b5775b87d68b399111673e9b77
- Result snapshot: d69512fd-379e-4821-8658-32c297c26965
- SAP run: f95a9a10-d838-410f-a6fe-c5df256f364c · SAP version 676df717-ccf0-4909-9005-185598410ab3 · version 1 · content hash sha256:55d2acb7b9f6e2b8190108133f381a999ea74249bf2f4f062c297d2630cfc0ed · question Q3 (a9a6a4eb-3d10-4c99-9604-c05cebdd2978)
