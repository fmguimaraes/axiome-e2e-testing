# Client report — Mann-Whitney U test

Project: E2E AXI-2601 handover rehearsal 20261117T192113-w54a (0aac6001-72f5-4f4e-83d1-aa70714d8b8f) · Run 338a11a3-6f8c-4a9f-950c-f4942e486874
Generated: 17/11/2026 19:21 UTC — automatically, when the run completed
Report SHA-256: sha256:c51361e743b80c4826637419022311968e1b505e0baf424d968bdbd5c4bb2b7f
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run c443a6a7-e78a-47f3-b335-e89c542d1c13, which ran version 1 of the project's Statistical Analysis Plan.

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

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run c443a6a7-e78a-47f3-b335-e89c542d1c13 (GET /api/v1/projects/0aac6001-72f5-4f4e-83d1-aa70714d8b8f/saps/c67f286c-6b4c-4f18-8392-b91f0b077252/runs/c443a6a7-e78a-47f3-b335-e89c542d1c13/report, or Download report on the SAP run's page).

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

- Data hash: sha256:1fcdd41422b615e5bec86814f90570bc381b80de157903ad16152914e9f26cf4 (dataset 3ddf697f-09f7-4d0a-a490-fbe5438d007f, version 2)
- Method: stats.mann_whitney_u · rule STAT-MANN-WHITNEY-U version 3 · determinism hash sha256:397e0bc0c0e34701530ee79f9a8582f54e3414b421680090984798e1e40b3451
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:9f3edc71551c4343283e50f6e91283e790a222171e0d31b44421469c7de0691d
- Result snapshot: a477bccb-6d0b-4738-9ed5-3c12d4230a86
- SAP run: c443a6a7-e78a-47f3-b335-e89c542d1c13 · SAP version 3c637366-d7e2-4125-b328-d613bd99f04b · version 1 · content hash sha256:697c33b044a82cf76627412b0ab43ba4e95542a049e1a32719c5ae5c04590445 · question Q2 (6ff8d68d-d1cd-42d1-8a87-3477030dd2a1)
