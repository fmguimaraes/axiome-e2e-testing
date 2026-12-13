# Client report — Correlation matrix

Project: E2E AXI-2601 handover rehearsal 20261117T132942-055b (a388bbe6-c316-4702-bb6f-46482e1c20a6) · Run f6dabe26-c37d-43ab-bead-29fc9bbe3edb
Generated: 17/11/2026 13:29 UTC — automatically, when the run completed
Report SHA-256: sha256:ebf50ded1f50991a6f1c65e51e7f9ee50059f5a6a0b1482b75331a2ef37fe55b
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run 897d3162-1de2-4815-a6fe-8c58e9c719ea, which ran version 1 of the project's Statistical Analysis Plan.

SAP title, verbatim:

```
MAG4 Tableau 2 — statistical analysis plan
```

Question Q1 (exploratory), verbatim:

```
How does each IgG4 anti-microbiota reference correlate with the clinical and biological variables?
```

Estimand (ICH E9(R1)), verbatim:

```
Population: Patients with IgG4-related disease in the MAG4 cohort
Variable: IgG4 anti-microbiota references and clinical variables
Intercurrent events: None anticipated (cross-sectional measurement)
Population-level summary: Spearman correlation coefficient per reference-variable pair, Benjamini-Hochberg adjusted
Treatment comparison: Not a group comparison: correlation across patients
```

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run 897d3162-1de2-4815-a6fe-8c58e9c719ea (GET /api/v1/projects/a388bbe6-c316-4702-bb6f-46482e1c20a6/saps/9d855a70-9099-4103-b5ff-51118174cb03/runs/897d3162-1de2-4815-a6fe-8c58e9c719ea/report, or Download report on the SAP run's page).

## Answer

Not recorded — no answer sentence was rendered for this run.

## Figure

- Figure: the run's recommended chart, rendered at download with the run's chart style — image charts/figure.png (manifest.json records whether it was produced)

## Results

- n per test: not recorded
- Parameters as run:
  - familyScope: global
  - method: spearman
- Family size (multiple-testing correction): not recorded (Benjamini-Hochberg correction declared)
- Mode: not recorded

## Methods

No fixed methods paragraph is declared for operation stats.correlation_matrix; the parameters as run are listed above.

## Record

- Data hash: sha256:ba2797488bc3a65ecca77692a6bfc7d46468bd7e245dd71c801e53eb82cc259f (dataset afabadd7-00bf-4e22-92a5-53cfa9440476, version 2)
- Method: stats.correlation_matrix · rule STAT-CORRELATION-MATRIX version 2 · determinism hash sha256:3a0f03a3f2ebd1581fd16732db2e66fdf9edbba3126a1f1519a5f7919467f64f
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:a9589c5de45a9b21b761dbd52160b518e52a72e3804cc0e0d75c4a28b1fe9a63
- Result snapshot: 7c45b893-4a16-4df2-a099-9eda4493e2f9
- SAP run: 897d3162-1de2-4815-a6fe-8c58e9c719ea · SAP version a507693b-084b-4ee1-8e3c-c0f7a485c1fa · version 1 · content hash sha256:65c1e14060d0eacfb59b07479bd98896352cf72aa6d9d9d670710ca8c5c29c5a · question Q1 (aed72166-b348-4950-bceb-cc0f1e6de926)
