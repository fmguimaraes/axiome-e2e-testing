# Client report — Partial correlation

Project: E2E AXI-2601 handover rehearsal 20261117T142156-nel0 (7ed761ee-2ce8-407d-91ef-ac04bca2ad93) · Run 1db90f7c-a008-4c10-b77b-c31858766589
Generated: 17/11/2026 14:22 UTC — automatically, when the run completed
Report SHA-256: sha256:47911f9e69bde0f1fddc0140de09031608817d60e6d9ad6f138df50a12fc2042
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run 2248b59c-260e-411f-ae57-7495ff90e647, which ran version 1 of the project's Statistical Analysis Plan.

SAP title, verbatim:

```
MAG4 Tableau 2 — statistical analysis plan
```

Question Q4 (secondary), verbatim:

```
Is the IgG4 anti-microbiota reference ENT-059 associated with the IgG4-RD responder index independently of serum IgG4?
```

Estimand (ICH E9(R1)), verbatim:

```
Population: Patients with IgG4-related disease in the MAG4 cohort
Variable: IgG4 anti-microbiota reference ENT-059 and IgG4-RD responder index
Intercurrent events: None anticipated (cross-sectional measurement)
Population-level summary: Partial Spearman correlation adjusted for serum IgG4
Treatment comparison: Not a group comparison: association adjusted for serum IgG4
```

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run 2248b59c-260e-411f-ae57-7495ff90e647 (GET /api/v1/projects/7ed761ee-2ce8-407d-91ef-ac04bca2ad93/saps/7cd202bc-2db4-40ad-9014-1cddd826c4f1/runs/2248b59c-260e-411f-ae57-7495ff90e647/report, or Download report on the SAP run's page).

## Answer

Not recorded — no answer sentence was rendered for this run.

## Figure

- Figure: the run's recommended chart, rendered at download with the run's chart style — image charts/figure.png (manifest.json records whether it was produced)

## Results

- n per test: overall: 23
- Parameters as run:
  - alternative: two_sided
  - method: spearman
- Family size (multiple-testing correction): not applicable — this test declares no multiple-testing correction
- Mode: not recorded

## Methods

The relationship between microbiote_igg4_ent_059 and igg4_rd_ri, controlling for igg4_g_l, was measured with a spearman partial correlation (two_sided alternative), computed with pingouin 0.5.5.

## Record

- Data hash: sha256:0f4e2c0e366d1d917d8162d48ea93aaedab1b882b0ee8cf9eb59bbfd7c085d67 (dataset 60751602-f087-451a-ad36-3499c6113f21, version 2)
- Method: stats.partial_correlation · rule STAT-PARTIAL-CORRELATION version 2 · determinism hash sha256:7516ec977f4528ed70c3638f6b3a71196833cd2e7565b9eb22274b607719961b
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:ab4d6640bda91435cc994efa950e36ebe481ee7d6da5f856fa6509d2e6feb369
- Result snapshot: 2667b58c-e6d2-4d1c-925b-655cee02f5d3
- SAP run: 2248b59c-260e-411f-ae57-7495ff90e647 · SAP version 7f3c01f3-6227-4175-a15c-215e1695bd66 · version 1 · content hash sha256:74db726cffe4e91acc4363ead2e684cdbef9a9b538efc03bbcbc0ba3502ce71a · question Q4 (266bad48-d556-46d0-ac59-0b887a886cd9)
