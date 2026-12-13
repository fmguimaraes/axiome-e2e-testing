# Client report — Kruskal-Wallis test

Project: E2E AXI-2601 handover rehearsal 20261117T132942-055b (a388bbe6-c316-4702-bb6f-46482e1c20a6) · Run 2ddba373-3c49-4428-b455-558e27ab2d54
Generated: 17/11/2026 13:29 UTC — automatically, when the run completed
Report SHA-256: sha256:a9199e461970058d5104fdf205dc26be0a03850c18a79f1aaab6932d032682c2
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
- Family size (multiple-testing correction): not applicable — this test declares no multiple-testing correction
- Mode: not recorded

## Methods

The groups of cluster_selon_acr_eular_2019 were compared on microbiote_igg4_ent_059 with the Kruskal-Wallis test, computed with pingouin 0.5.5. Group sizes: C1: 7, C2: 3, C3: 3, C4: 10.

## Record

- Data hash: sha256:ba2797488bc3a65ecca77692a6bfc7d46468bd7e245dd71c801e53eb82cc259f (dataset afabadd7-00bf-4e22-92a5-53cfa9440476, version 2)
- Method: stats.kruskal_wallis · rule STAT-KRUSKAL-WALLIS version 3 · determinism hash sha256:b4e7074be9c3323f2866cc4b8d854d6c54947e3b3a785304082a32c9cd794288
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:67f466a2f261b00983a83457c2c595a4dcb80270c3c108217d18fd15758782fc
- Result snapshot: eee8dd9f-3ca3-42a5-ba4a-393bd7f538ad
- SAP run: 897d3162-1de2-4815-a6fe-8c58e9c719ea · SAP version a507693b-084b-4ee1-8e3c-c0f7a485c1fa · version 1 · content hash sha256:65c1e14060d0eacfb59b07479bd98896352cf72aa6d9d9d670710ca8c5c29c5a · question Q3 (91bff604-b54b-4f28-ae67-ad2fd42fe96c)
