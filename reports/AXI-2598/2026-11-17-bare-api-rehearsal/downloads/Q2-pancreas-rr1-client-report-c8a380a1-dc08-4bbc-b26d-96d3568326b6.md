# Client report — Mann-Whitney U test

Project: E2E AXI-2601 handover rehearsal 20261117T132117-jy9f (6a09bcb7-ee3d-44b7-bcef-c6629e5d837a) · Run c8a380a1-dc08-4bbc-b26d-96d3568326b6
Generated: 17/11/2026 13:21 UTC — automatically, when the run completed
Report SHA-256: sha256:581d3fb6dc5d0b27b133db73c8db0ffce570b1d5ae4f54e20828935963d1090a
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run f95a9a10-d838-410f-a6fe-c5df256f364c, which ran version 1 of the project's Statistical Analysis Plan.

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

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run f95a9a10-d838-410f-a6fe-c5df256f364c (GET /api/v1/projects/6a09bcb7-ee3d-44b7-bcef-c6629e5d837a/saps/dc97fcbf-1242-41fd-b0f0-bde35e9c96ef/runs/f95a9a10-d838-410f-a6fe-c5df256f364c/report, or Download report on the SAP run's page).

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

- Data hash: sha256:8ed420ead1eb359256e72394c67636a070b2cba9d678e53ffde0d73374e9c5ef (dataset 2a8fe4e0-5700-4b76-aedc-0e9b6c23d141, version 2)
- Method: stats.mann_whitney_u · rule STAT-MANN-WHITNEY-U version 3 · determinism hash sha256:397e0bc0c0e34701530ee79f9a8582f54e3414b421680090984798e1e40b3451
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:cc46c56d4100f1de90760ad5704a602cb53a11893facac5e8c4bbfe15b48d4a5
- Result snapshot: 4afa4234-2ef9-4199-86a7-96b501e527af
- SAP run: f95a9a10-d838-410f-a6fe-c5df256f364c · SAP version 676df717-ccf0-4909-9005-185598410ab3 · version 1 · content hash sha256:55d2acb7b9f6e2b8190108133f381a999ea74249bf2f4f062c297d2630cfc0ed · question Q2 (7143080c-45dd-4478-8c4b-766ec1872c1b)
