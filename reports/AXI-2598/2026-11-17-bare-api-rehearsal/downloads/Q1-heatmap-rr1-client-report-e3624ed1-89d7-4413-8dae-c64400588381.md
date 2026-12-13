# Client report — Correlation matrix

Project: E2E AXI-2601 handover rehearsal 20261117T142156-nel0 (7ed761ee-2ce8-407d-91ef-ac04bca2ad93) · Run e3624ed1-89d7-4413-8dae-c64400588381
Generated: 17/11/2026 14:22 UTC — automatically, when the run completed
Report SHA-256: sha256:5caff79703c0cee9382f473c184068fd8adc1f140beb1c5b3a88a3a80cef8017
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run 2248b59c-260e-411f-ae57-7495ff90e647, which ran version 1 of the project's Statistical Analysis Plan.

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

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run 2248b59c-260e-411f-ae57-7495ff90e647 (GET /api/v1/projects/7ed761ee-2ce8-407d-91ef-ac04bca2ad93/saps/7cd202bc-2db4-40ad-9014-1cddd826c4f1/runs/2248b59c-260e-411f-ae57-7495ff90e647/report, or Download report on the SAP run's page).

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

- Data hash: sha256:0f4e2c0e366d1d917d8162d48ea93aaedab1b882b0ee8cf9eb59bbfd7c085d67 (dataset 60751602-f087-451a-ad36-3499c6113f21, version 2)
- Method: stats.correlation_matrix · rule STAT-CORRELATION-MATRIX version 2 · determinism hash sha256:3a0f03a3f2ebd1581fd16732db2e66fdf9edbba3126a1f1519a5f7919467f64f
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:dc1e29cb6af8d4f7b250b53a92aa8b10fff98e18908a70fe9d256369d13293ef
- Result snapshot: 6f920fd6-101d-454b-b654-e811a81c8413
- SAP run: 2248b59c-260e-411f-ae57-7495ff90e647 · SAP version 7f3c01f3-6227-4175-a15c-215e1695bd66 · version 1 · content hash sha256:74db726cffe4e91acc4363ead2e684cdbef9a9b538efc03bbcbc0ba3502ce71a · question Q1 (cf772fe4-8b10-4256-9cfb-dce1f1c56133)
