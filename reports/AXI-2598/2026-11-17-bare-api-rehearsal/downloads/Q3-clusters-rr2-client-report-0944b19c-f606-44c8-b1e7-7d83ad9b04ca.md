# Client report — Dunn's post-hoc test

Project: E2E AXI-2601 handover rehearsal 20261117T132942-055b (a388bbe6-c316-4702-bb6f-46482e1c20a6) · Run 0944b19c-f606-44c8-b1e7-7d83ad9b04ca
Generated: 17/11/2026 13:29 UTC — automatically, when the run completed
Report SHA-256: sha256:4fa52cc1b333105cd1347a2365416a6199103069a1b0d83bcc5b320b547f38f0
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run 897d3162-1de2-4815-a6fe-8c58e9c719ea, which ran version 1 of the project's Statistical Analysis Plan.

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

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run 897d3162-1de2-4815-a6fe-8c58e9c719ea (GET /api/v1/projects/a388bbe6-c316-4702-bb6f-46482e1c20a6/saps/9d855a70-9099-4103-b5ff-51118174cb03/runs/897d3162-1de2-4815-a6fe-8c58e9c719ea/report, or Download report on the SAP run's page).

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

- Data hash: sha256:ba2797488bc3a65ecca77692a6bfc7d46468bd7e245dd71c801e53eb82cc259f (dataset afabadd7-00bf-4e22-92a5-53cfa9440476, version 2)
- Method: stats.dunn_posthoc · rule STAT-DUNN-POSTHOC version 2 · determinism hash sha256:845f3a53ab3c4e8d41da7b0447431da5a74a58efd7393af748b98d6abb23b23f
- Software: library axiome-bio-compute/stats_execution 1.0.0 · executor 1.0.0 · build not recorded
- Run fingerprint: sha256:4eec76bb46d71287a890247f57a8e881de3fedb53106afd6174eb02c8d764252
- Result snapshot: ef72a1e8-1228-41af-9695-d57bc86dd346
- SAP run: 897d3162-1de2-4815-a6fe-8c58e9c719ea · SAP version a507693b-084b-4ee1-8e3c-c0f7a485c1fa · version 1 · content hash sha256:65c1e14060d0eacfb59b07479bd98896352cf72aa6d9d9d670710ca8c5c29c5a · question Q3 (91bff604-b54b-4f28-ae67-ad2fd42fe96c)
