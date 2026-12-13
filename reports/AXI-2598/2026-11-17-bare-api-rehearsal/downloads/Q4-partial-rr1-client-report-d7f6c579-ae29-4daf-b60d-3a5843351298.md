# Client report — Partial correlation

Project: E2E AXI-2601 handover rehearsal 20261117T192113-w54a (0aac6001-72f5-4f4e-83d1-aa70714d8b8f) · Run d7f6c579-ae29-4daf-b60d-3a5843351298
Generated: 17/11/2026 19:21 UTC — automatically, when the run completed
Report SHA-256: sha256:ca564ded2b84d1be91df8f47f5ab58a45cd40a2ec59d43792e47e29bef5c69c3
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run c443a6a7-e78a-47f3-b335-e89c542d1c13, which ran version 1 of the project's Statistical Analysis Plan.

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

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run c443a6a7-e78a-47f3-b335-e89c542d1c13 (GET /api/v1/projects/0aac6001-72f5-4f4e-83d1-aa70714d8b8f/saps/c67f286c-6b4c-4f18-8392-b91f0b077252/runs/c443a6a7-e78a-47f3-b335-e89c542d1c13/report, or Download report on the SAP run's page).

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

- Data hash: sha256:1fcdd41422b615e5bec86814f90570bc381b80de157903ad16152914e9f26cf4 (dataset 3ddf697f-09f7-4d0a-a490-fbe5438d007f, version 2)
- Method: stats.partial_correlation · rule STAT-PARTIAL-CORRELATION version 2 · determinism hash sha256:7516ec977f4528ed70c3638f6b3a71196833cd2e7565b9eb22274b607719961b
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:c6d9d3f770dd07ec0bbe079021bb7580be8b0a9a0be874d36300d4d2ef93e928
- Result snapshot: ec79d8e2-bb09-4f17-a134-fdb62d0f3cdf
- SAP run: c443a6a7-e78a-47f3-b335-e89c542d1c13 · SAP version 3c637366-d7e2-4125-b328-d613bd99f04b · version 1 · content hash sha256:697c33b044a82cf76627412b0ab43ba4e95542a049e1a32719c5ae5c04590445 · question Q4 (35810b5a-e300-4434-8315-11cc1ea37449)
