# Client report — Mann-Whitney U test

Project: E2E AXI-2601 handover rehearsal 20261117T132942-055b (a388bbe6-c316-4702-bb6f-46482e1c20a6) · Run 2b1586c4-b117-4ffa-818b-43834807f736
Generated: 17/11/2026 13:29 UTC — automatically, when the run completed
Report SHA-256: sha256:f9aaa5ced6d0d2e890de7ba932e5558c5a96626b8014fb6ff8ab940758a07868
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run 897d3162-1de2-4815-a6fe-8c58e9c719ea, which ran version 1 of the project's Statistical Analysis Plan.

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

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run 897d3162-1de2-4815-a6fe-8c58e9c719ea (GET /api/v1/projects/a388bbe6-c316-4702-bb6f-46482e1c20a6/saps/9d855a70-9099-4103-b5ff-51118174cb03/runs/897d3162-1de2-4815-a6fe-8c58e9c719ea/report, or Download report on the SAP run's page).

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

- Data hash: sha256:ba2797488bc3a65ecca77692a6bfc7d46468bd7e245dd71c801e53eb82cc259f (dataset afabadd7-00bf-4e22-92a5-53cfa9440476, version 2)
- Method: stats.mann_whitney_u · rule STAT-MANN-WHITNEY-U version 3 · determinism hash sha256:397e0bc0c0e34701530ee79f9a8582f54e3414b421680090984798e1e40b3451
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:e5fde60787f5f2a65c2b2ea6cf28bf62dc40de4a3178dd4f11a7967bdc93e378
- Result snapshot: 5f8575a0-e962-4193-a465-3fc8acc40d2c
- SAP run: 897d3162-1de2-4815-a6fe-8c58e9c719ea · SAP version a507693b-084b-4ee1-8e3c-c0f7a485c1fa · version 1 · content hash sha256:65c1e14060d0eacfb59b07479bd98896352cf72aa6d9d9d670710ca8c5c29c5a · question Q2 (b57a542f-96fe-47e8-8164-38c551ca32ad)
