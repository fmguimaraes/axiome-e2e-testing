# SAP-run report — MAG4 Tableau 2 — statistical analysis plan, version 1

Project: E2E AXI-2601 handover rehearsal 20261117T132117-jy9f (6a09bcb7-ee3d-44b7-bcef-c6629e5d837a) · SAP run f95a9a10-d838-410f-a6fe-c5df256f364c
Generated: 17/11/2026 13:21 UTC — automatically, when the SAP run completed
Report SHA-256: sha256:e2149f477a5a8e71bb7d545eab1fffa8a3805a4460119bfbfd05b9f573d799f4
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.
Research Use Only. Not for use in diagnostic procedures.

## Statistical Analysis Plan — version 1

Title, verbatim:

```
MAG4 Tableau 2 — statistical analysis plan
```

- SAP: dc97fcbf-1242-41fd-b0f0-bde35e9c96ef · version 1 (676df717-ccf0-4909-9005-185598410ab3)
- Content hash: sha256:55d2acb7b9f6e2b8190108133f381a999ea74249bf2f4f062c297d2630cfc0ed (hash version 3)
- Finalised: 17/11/2026 13:21 UTC by user bfbff2ac-054a-4db7-a836-4de3fb3c34d9
- Plan timing: before data — no data binding existed when this version was finalised
- Data uploaded before this version was finalised: no — informational only; it never changes the plan timing above

## Amendment history

- Version 1 (final, finalised 17/11/2026 13:21 UTC, plan timing: before data — no data binding existed when this version was finalised): no amendment reason recorded

## SAP run

- Status: completed
- Started: 17/11/2026 13:21 UTC by user bfbff2ac-054a-4db7-a836-4de3fb3c34d9
- Completed: 17/11/2026 13:21 UTC
- Dataset version: 124f40c1-8552-44c9-805f-fcb2f7091944 (dataset 2a8fe4e0-5700-4b76-aedc-0e9b6c23d141)
- Classification: planned final look — no earlier SAP run of this project made this a reproduction, an amendment after results or an unplanned look
- SAP analysis: e3737ea9-a9c0-49f4-9a6d-b3a52685137f

## Data mapping

- Dataset: 2a8fe4e0-5700-4b76-aedc-0e9b6c23d141 · dataset version (ingestion): 124f40c1-8552-44c9-805f-fcb2f7091944
- Binding hash: sha256:1acdfd9543f1d24a052b5de0109b9800ba70437064b302a223ee7e7943fc4a9e
- Confirmed: 17/11/2026 13:21 UTC by user bfbff2ac-054a-4db7-a836-4de3fb3c34d9
- Conformance outcome: pass

| Field | Column |
| --- | --- |
| 0076dcdd-9daa-4880-a6d3-002cf6ecd094 | eosinophils |
| 01ba963a-2631-47c1-a420-c09dd60e2657 | cluster_selon_acr_eular_2019 |
| 1c596828-cff6-4ab1-9d6f-8a4d1caabef3 | microbiote_igg4_mag4_13 |
| 2c0900c0-59ad-4dfb-8e7f-9f27bbaeff18 | tfh_cxcr5_pd1_cd4 |
| 432ffa54-6968-49c4-8f60-3b4c4e392714 | plasmablasts_cd19_cd38_cd27_mm3 |
| 783e91d8-9b8f-49e1-bba4-7dfdd19f9874 | microbiote_igg4_mag4_22 |
| 7edfb7cb-3988-4ca6-b08e-38386f3e8d0d | microbiote_igg4_cer_228 |
| 86419fe1-eddf-4aa1-964d-ec7354806ab5 | microbiote_igg4_cer_229 |
| 932615ea-f3b9-4434-97ed-16dd1decf513 | igg4_rd_ri |
| a742b80e-6c3f-4e14-9f46-4fd69d7dd78a | microbiote_igg4_mag4_27 |
| c3b94d94-2a74-45c7-8204-d9c490bee8e2 | igg4_g_l |
| ce6488d0-f519-494d-8c9c-79d1a53a254b | igg4_hpf |
| e6f86a6b-fb84-49c5-89ae-a6652e0efe1f | atteinte_pancreatique |
| f4129c26-d790-4cf4-a57f-d0475c58fdf9 | microbiote_igg4_cer_215_et_234 |
| f607b6e9-110f-49cb-986e-6718b9c7a47d | microbiote_igg4_ent_059 |

## Multiplicity procedure

Confirmatory questions (primary, key secondary, secondary) were tested by fixed-sequence testing across families in ascending position, with Holm's step-down procedure within each family, at the common alpha 0.05. A family is tested only when every hypothesis of every earlier family was rejected; a question whose child run failed counts as p = 1 in Holm and stops the sequence after its family. A rejected hypothesis is Met only when the effect sign matches the declared direction, if one is declared.

Exploratory questions are outside the procedure: each is judged on its own main p-value against its own alpha, and the direction if one is declared.

Sensitivity analyses are reported beside their question and affect no verdict and no step of the procedure.

Families, in testing order:

- Family 1 (position 2): Q2
- Family 2 (position 3): Q3
- Family 3 (position 4): Q4

## Verdicts

| Question | Role | Position | Main p-value | Effect sign | Verdict |
| --- | --- | --- | --- | --- | --- |
| Q1 | exploratory | 1 | not recorded | not recorded | Not tested |
| Q2 | primary | 2 | 0.3705118456507039 | positive | Not met |
| Q3 | secondary | 3 | 0.1815048344896971 | not recorded | Not tested |
| Q4 | secondary | 4 | 0.5126480774194776 | positive | Not tested |

- Met: the pre-specified criterion was met under the declared procedure.
- Not met: the pre-specified criterion was not met under the declared procedure.
- Not tested: not tested: the fixed sequence stopped before this family was reached; its numbers are descriptive only.
- Failed to run: failed to run: the child run did not complete or produced no main p-value.

## Q1 — exploratory, position 1

Question, verbatim:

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

- Question id: dcee233a-0e92-443d-9612-662ec3fc79b6
- Post-data question: no
- Template: T5 version 0.3
- Bindings:
  - references → column microbiote_igg4_cer_228 (continuous)
  - references → column microbiote_igg4_mag4_27 (continuous)
  - references → column microbiote_igg4_mag4_22 (continuous)
  - references → column microbiote_igg4_mag4_13 (continuous)
  - references → column microbiote_igg4_cer_215_et_234 (continuous)
  - references → column microbiote_igg4_cer_229 (continuous)
  - references → column microbiote_igg4_ent_059 (continuous)
  - y → column igg4_g_l (continuous)
  - y → column igg4_rd_ri (continuous)
  - y → column igg4_hpf (continuous)
  - y → column eosinophils (continuous)
  - y → column plasmablasts_cd19_cd38_cd27_mm3 (continuous)
  - y → column tfh_cxcr5_pd1_cd4 (continuous)
- Parameters:
  - alpha: 0.05
  - sidedness: two_sided
- Decision criterion: main p-value at or below alpha 0.05 (two_sided)
- Main p-value: not recorded
- Effect sign: not recorded
- Multiplicity procedure: outside the procedure (exploratory)
- Verdict: Not tested — not tested: the fixed sequence stopped before this family was reached; its numbers are descriptive only
- Child run: GR-c262ee60
- Sensitivity analyses: none declared

## Q2 — primary, position 2

Question, verbatim:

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

- Question id: 7143080c-45dd-4478-8c4b-766ec1872c1b
- Post-data question: no
- Template: T1 version 0.4
- Bindings:
  - groupingColumn → column atteinte_pancreatique (grouping_two_levels)
  - outcome → column microbiote_igg4_ent_059 (continuous)
- Parameters:
  - alpha: 0.05
  - sidedness: two_sided
- Decision criterion: main p-value at or below alpha 0.05 (two_sided)
- Main p-value: 0.3705118456507039
- Effect sign: positive
- Multiplicity procedure: hypothesis not rejected
- Verdict: Not met — the pre-specified criterion was not met under the declared procedure
- Child run: GR-bc7fb032
- Sensitivity analyses: none declared

## Q3 — secondary, position 3

Question, verbatim:

```
Does the IgG4 anti-microbiota reference ENT-059 differ between ACR/EULAR 2019 clusters?
```

Estimand (ICH E9(R1)), verbatim:

```
Population: Patients with IgG4-related disease in the MAG4 cohort
Variable: IgG4 anti-microbiota reference ENT-059
Intercurrent events: None anticipated (cross-sectional measurement)
Population-level summary: Difference in distributions across clusters (Kruskal-Wallis, Dunn post-hoc)
Treatment comparison: Clusters C1, C2, C3, C4
```

- Question id: a9a6a4eb-3d10-4c99-9604-c05cebdd2978
- Post-data question: no
- Template: T2 version 0.3
- Bindings:
  - groupingColumn → column cluster_selon_acr_eular_2019 (grouping_three_plus_levels)
  - outcome → column microbiote_igg4_ent_059 (continuous)
- Parameters:
  - alpha: 0.05
  - sidedness: two_sided
- Decision criterion: main p-value at or below alpha 0.05 (two_sided)
- Main p-value: 0.1815048344896971
- Effect sign: not recorded
- Multiplicity procedure: hypothesis not rejected
- Verdict: Not tested — not tested: the fixed sequence stopped before this family was reached; its numbers are descriptive only
- Child run: GR-d49f3236
- Sensitivity analyses: none declared

## Q4 — secondary, position 4

Question, verbatim:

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

- Question id: a9c440e9-f321-47df-a7de-57ad1271ceed
- Post-data question: no
- Template: T4 version 0.4
- Bindings:
  - x → column microbiote_igg4_ent_059 (continuous)
  - y → column igg4_rd_ri (continuous)
  - adjustFor → column igg4_g_l (continuous)
- Parameters:
  - alpha: 0.05
  - sidedness: two_sided
- Decision criterion: main p-value at or below alpha 0.05 (two_sided)
- Main p-value: 0.5126480774194776
- Effect sign: positive
- Multiplicity procedure: hypothesis not rejected
- Verdict: Not tested — not tested: the fixed sequence stopped before this family was reached; its numbers are descriptive only
- Child run: GR-4eddaec4
- Sensitivity analyses: none declared

## Record

- SAP run: f95a9a10-d838-410f-a6fe-c5df256f364c · SAP version 676df717-ccf0-4909-9005-185598410ab3 · version 1 · content hash sha256:55d2acb7b9f6e2b8190108133f381a999ea74249bf2f4f062c297d2630cfc0ed
- Decision engine version: 1.3.0
- Report hash: SHA-256 of this file without its "Generated" and "Report SHA-256" header lines.
