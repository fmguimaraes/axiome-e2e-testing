# Client report — Dunn's post-hoc test

Project: E2E AXI-2601 handover rehearsal 20261117T192113-w54a (0aac6001-72f5-4f4e-83d1-aa70714d8b8f) · Run 462c57b8-b7ed-459c-be84-b3bebbc306ca
Generated: 17/11/2026 19:21 UTC — automatically, when the run completed
Report SHA-256: sha256:0ccc650807c4256bf899a8fe8390f10d58b9547f93552058d4dfed298560532d
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run c443a6a7-e78a-47f3-b335-e89c542d1c13, which ran version 1 of the project's Statistical Analysis Plan.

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

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run c443a6a7-e78a-47f3-b335-e89c542d1c13 (GET /api/v1/projects/0aac6001-72f5-4f4e-83d1-aa70714d8b8f/saps/c67f286c-6b4c-4f18-8392-b91f0b077252/runs/c443a6a7-e78a-47f3-b335-e89c542d1c13/report, or Download report on the SAP run's page).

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

- Data hash: sha256:1fcdd41422b615e5bec86814f90570bc381b80de157903ad16152914e9f26cf4 (dataset 3ddf697f-09f7-4d0a-a490-fbe5438d007f, version 2)
- Method: stats.dunn_posthoc · rule STAT-DUNN-POSTHOC version 2 · determinism hash sha256:845f3a53ab3c4e8d41da7b0447431da5a74a58efd7393af748b98d6abb23b23f
- Software: library axiome-bio-compute/stats_execution 1.0.0 · executor 1.0.0 · build not recorded
- Run fingerprint: sha256:e3ecd363fb7af33047b5926edf8b6e5999a66acf1c56363125dfee37f41c996d
- Result snapshot: 3d5cba79-58ee-4656-9180-7ac42af05e34
- SAP run: c443a6a7-e78a-47f3-b335-e89c542d1c13 · SAP version 3c637366-d7e2-4125-b328-d613bd99f04b · version 1 · content hash sha256:697c33b044a82cf76627412b0ab43ba4e95542a049e1a32719c5ae5c04590445 · question Q3 (ef0df90a-929f-46b2-9e24-d15ab9f9a254)
