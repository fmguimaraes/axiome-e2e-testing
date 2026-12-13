# Client report — Correlation matrix

Project: E2E AXI-2601 handover rehearsal 20261117T132117-jy9f (6a09bcb7-ee3d-44b7-bcef-c6629e5d837a) · Run 542ae224-a4fa-40a6-b04b-0e5f2a2a153f
Generated: 17/11/2026 13:21 UTC — automatically, when the run completed
Report SHA-256: sha256:035d20e0cfc54e25ef982e6d16d7b70b8ab824647d8db0e34c185e557f0e4d8f
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run f95a9a10-d838-410f-a6fe-c5df256f364c, which ran version 1 of the project's Statistical Analysis Plan.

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

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run f95a9a10-d838-410f-a6fe-c5df256f364c (GET /api/v1/projects/6a09bcb7-ee3d-44b7-bcef-c6629e5d837a/saps/dc97fcbf-1242-41fd-b0f0-bde35e9c96ef/runs/f95a9a10-d838-410f-a6fe-c5df256f364c/report, or Download report on the SAP run's page).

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

- Data hash: sha256:8ed420ead1eb359256e72394c67636a070b2cba9d678e53ffde0d73374e9c5ef (dataset 2a8fe4e0-5700-4b76-aedc-0e9b6c23d141, version 2)
- Method: stats.correlation_matrix · rule STAT-CORRELATION-MATRIX version 2 · determinism hash sha256:3a0f03a3f2ebd1581fd16732db2e66fdf9edbba3126a1f1519a5f7919467f64f
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:3216d32edb117a3684f5656575cf109769d5641d0a84b357d75655b17ad5b669
- Result snapshot: bc9b2ccc-14ca-493e-8250-2d6260ce0f4f
- SAP run: f95a9a10-d838-410f-a6fe-c5df256f364c · SAP version 676df717-ccf0-4909-9005-185598410ab3 · version 1 · content hash sha256:55d2acb7b9f6e2b8190108133f381a999ea74249bf2f4f062c297d2630cfc0ed · question Q1 (dcee233a-0e92-443d-9612-662ec3fc79b6)
