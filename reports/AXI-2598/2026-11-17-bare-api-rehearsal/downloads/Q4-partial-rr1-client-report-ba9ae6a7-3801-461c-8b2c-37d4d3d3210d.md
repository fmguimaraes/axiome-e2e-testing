# Client report — Partial correlation

Project: E2E AXI-2601 handover rehearsal 20261117T132942-055b (a388bbe6-c316-4702-bb6f-46482e1c20a6) · Run ba9ae6a7-3801-461c-8b2c-37d4d3d3210d
Generated: 17/11/2026 13:29 UTC — automatically, when the run completed
Report SHA-256: sha256:e508022ec982b28bb6c39055510ffb11ef586ebc354d46b07fd81fe1225687bd
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.

## Question

Not recorded — no guided plan is recorded for the analysis this run ran in.

## Statistical Analysis Plan — SAP run, version 1

This run is part of SAP run 897d3162-1de2-4815-a6fe-8c58e9c719ea, which ran version 1 of the project's Statistical Analysis Plan.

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

Verdict: not stated in this report. The verdict of this question under the declared procedure is in the SAP-run report of SAP run 897d3162-1de2-4815-a6fe-8c58e9c719ea (GET /api/v1/projects/a388bbe6-c316-4702-bb6f-46482e1c20a6/saps/9d855a70-9099-4103-b5ff-51118174cb03/runs/897d3162-1de2-4815-a6fe-8c58e9c719ea/report, or Download report on the SAP run's page).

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

- Data hash: sha256:ba2797488bc3a65ecca77692a6bfc7d46468bd7e245dd71c801e53eb82cc259f (dataset afabadd7-00bf-4e22-92a5-53cfa9440476, version 2)
- Method: stats.partial_correlation · rule STAT-PARTIAL-CORRELATION version 2 · determinism hash sha256:7516ec977f4528ed70c3638f6b3a71196833cd2e7565b9eb22274b607719961b
- Software: library pingouin 0.5.5 · executor 0.5.5 · build not recorded
- Run fingerprint: sha256:a20dba9836fecfca5b8ed20866f4cac8fac91096f9f589148bb19ffa91149f91
- Result snapshot: d9b5678f-fb96-4480-90eb-7bd626ac9cd3
- SAP run: 897d3162-1de2-4815-a6fe-8c58e9c719ea · SAP version a507693b-084b-4ee1-8e3c-c0f7a485c1fa · version 1 · content hash sha256:65c1e14060d0eacfb59b07479bd98896352cf72aa6d9d9d670710ca8c5c29c5a · question Q4 (7a749ec6-3c6a-4088-8b92-2ee8a6829e57)
