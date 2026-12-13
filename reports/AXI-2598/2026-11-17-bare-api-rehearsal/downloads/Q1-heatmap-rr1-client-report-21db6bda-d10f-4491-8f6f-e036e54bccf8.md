# Client report — Correlation matrix

Project: E2E AXI-2601 handover rehearsal 20261117T192113-w54a (0aac6001-72f5-4f4e-83d1-aa70714d8b8f) · Run 21db6bda-d10f-4491-8f6f-e036e54bccf8
Generated: 17/11/2026 19:21 UTC — automatically, when the run completed
Report SHA-256: sha256:d2083ab91f2f1a7cf3ec56f82c529391e11d135dfbc469678edfced397bdfe3b
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run c443a6a7-e78a-47f3-b335-e89c542d1c13, which ran version 1 of the project's Statistical Analysis Plan.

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

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run c443a6a7-e78a-47f3-b335-e89c542d1c13 (GET /api/v1/projects/0aac6001-72f5-4f4e-83d1-aa70714d8b8f/saps/c67f286c-6b4c-4f18-8392-b91f0b077252/runs/c443a6a7-e78a-47f3-b335-e89c542d1c13/report, or Download report on the SAP run's page).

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

- Data hash: sha256:1fcdd41422b615e5bec86814f90570bc381b80de157903ad16152914e9f26cf4 (dataset 3ddf697f-09f7-4d0a-a490-fbe5438d007f, version 2)
- Method: stats.correlation_matrix · rule STAT-CORRELATION-MATRIX version 2 · determinism hash sha256:3a0f03a3f2ebd1581fd16732db2e66fdf9edbba3126a1f1519a5f7919467f64f
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:fc3945a550c506c9cd6773ad8def13ba9b3ec6dea73ce9675dd01b10fb0767d8
- Result snapshot: 1e3b2b44-55a0-4d4e-8881-d7db02651bc6
- SAP run: c443a6a7-e78a-47f3-b335-e89c542d1c13 · SAP version 3c637366-d7e2-4125-b328-d613bd99f04b · version 1 · content hash sha256:697c33b044a82cf76627412b0ab43ba4e95542a049e1a32719c5ae5c04590445 · question Q1 (bbd15563-5136-4246-befa-b0c6ebc1af01)
