# Client report — Mann-Whitney U test

Project: E2E AXI-2601 handover rehearsal 20261117T142156-nel0 (7ed761ee-2ce8-407d-91ef-ac04bca2ad93) · Run 31c22576-6b0d-46de-9ca1-527bf984b52b
Generated: 17/11/2026 14:22 UTC — automatically, when the run completed
Report SHA-256: sha256:b57e0cf77c6fbc48c155ef5627e43704c40fec883be4e5422ae91a538e087faf
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run 2248b59c-260e-411f-ae57-7495ff90e647, which ran version 1 of the project's Statistical Analysis Plan.

SAP title, verbatim:

```
MAG4 Tableau 2 — statistical analysis plan
```

Question Q2 (primary), verbatim:

```
Does the IgG4 anti-microbiota reference ENT-059 differ with pancreato-biliary involvement?
```

Estimand (ICH E9(R1)), verbatim:

```
Population: Patients with IgG4-related disease in the MAG4 cohort
Variable: IgG4 anti-microbiota reference ENT-059
Intercurrent events: None anticipated (cross-sectional measurement)
Population-level summary: Difference in distributions (Mann-Whitney)
Treatment comparison: Pancreato-biliary involvement (1) vs none (0)
```

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run 2248b59c-260e-411f-ae57-7495ff90e647 (GET /api/v1/projects/7ed761ee-2ce8-407d-91ef-ac04bca2ad93/saps/7cd202bc-2db4-40ad-9014-1cddd826c4f1/runs/2248b59c-260e-411f-ae57-7495ff90e647/report, or Download report on the SAP run's page).

## Answer

microbiote_igg4_ent_059: 1 (n = 14) versus 0 (n = 9); rank-biserial correlation 0.230. AUC 0.615, oriented 1 first. The AUC interval is withheld: it is only reported once the rows analysed are confirmed to be one per subject. Interval policy: seeded bootstrap, 95% level, withheld at complete separation or with fewer than 10 subjects in a group. For research use only; this output supports no clinical decision. This is an association in the data analysed; it does not establish that one measurement causes the other. This result describes the analysed cohort only; it does not establish a forecast of any individual's course or of response to a treatment. No treatment-by-marker interaction was tested, so a marker of outcome cannot be told apart from a marker of response to one treatment. AUC, sensitivity and specificity depend on the case mix of this cohort; they are not estimates for another population.

## Figure

- Figure: the run's recommended chart, rendered at download with the run's chart style — image charts/figure.png (manifest.json records whether it was produced)

## Results

- n per test: 0: 9, 1: 14
- Parameters as run:
  - alternative: two_sided
  - groupFrom: 0
  - groupTo: 1
- Family size (multiple-testing correction): not applicable — this test declares no multiple-testing correction
- Mode: not recorded

## Methods

Two groups (0 and 1) of atteinte_pancreatique were compared on microbiote_igg4_ent_059 with the Mann-Whitney U test (two_sided alternative), computed with pingouin 0.5.5. Group sizes: 0: 9, 1: 14.

## Record

- Data hash: sha256:0f4e2c0e366d1d917d8162d48ea93aaedab1b882b0ee8cf9eb59bbfd7c085d67 (dataset 60751602-f087-451a-ad36-3499c6113f21, version 2)
- Method: stats.mann_whitney_u · rule STAT-MANN-WHITNEY-U version 3 · determinism hash sha256:397e0bc0c0e34701530ee79f9a8582f54e3414b421680090984798e1e40b3451
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:23bce2f987b095f9dfeb3bce408ec9f886b54fcccb79245faeea6c36b5f14b6f
- Result snapshot: 3bbd4034-7484-4cff-a6bf-4aa7e007df96
- SAP run: 2248b59c-260e-411f-ae57-7495ff90e647 · SAP version 7f3c01f3-6227-4175-a15c-215e1695bd66 · version 1 · content hash sha256:74db726cffe4e91acc4363ead2e684cdbef9a9b538efc03bbcbc0ba3502ce71a · question Q2 (7326b843-0680-4c5a-8b4a-87b98b231858)
