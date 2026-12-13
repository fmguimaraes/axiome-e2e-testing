# Client report — Kruskal-Wallis test

Project: E2E AXI-2601 handover rehearsal 20261117T142156-nel0 (7ed761ee-2ce8-407d-91ef-ac04bca2ad93) · Run 6b1adbc8-3d47-49bb-bf91-2dd7b3710923
Generated: 17/11/2026 14:22 UTC — automatically, when the run completed
Report SHA-256: sha256:d5b6dfddfd343fd5db6c942854bfd1a761bb9d3850a65365956696a10546ce24
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run 2248b59c-260e-411f-ae57-7495ff90e647, which ran version 1 of the project's Statistical Analysis Plan.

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

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run 2248b59c-260e-411f-ae57-7495ff90e647 (GET /api/v1/projects/7ed761ee-2ce8-407d-91ef-ac04bca2ad93/saps/7cd202bc-2db4-40ad-9014-1cddd826c4f1/runs/2248b59c-260e-411f-ae57-7495ff90e647/report, or Download report on the SAP run's page).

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

- Data hash: sha256:0f4e2c0e366d1d917d8162d48ea93aaedab1b882b0ee8cf9eb59bbfd7c085d67 (dataset 60751602-f087-451a-ad36-3499c6113f21, version 2)
- Method: stats.kruskal_wallis · rule STAT-KRUSKAL-WALLIS version 3 · determinism hash sha256:b4e7074be9c3323f2866cc4b8d854d6c54947e3b3a785304082a32c9cd794288
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:eb57a6a8792105d7c583834a6716c69c6352c59519ca0f4c34376f50dc3f166f
- Result snapshot: 3533b429-b53e-431f-bc50-7c442d707a3a
- SAP run: 2248b59c-260e-411f-ae57-7495ff90e647 · SAP version 7f3c01f3-6227-4175-a15c-215e1695bd66 · version 1 · content hash sha256:74db726cffe4e91acc4363ead2e684cdbef9a9b538efc03bbcbc0ba3502ce71a · question Q3 (8ba94f07-b41d-4c24-968d-cb0936f26dbf)
