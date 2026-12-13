# SAP-run report — MAG4 Tableau 2 — statistical analysis plan, version 1

Project: E2E AXI-2601 handover rehearsal 20261117T142156-nel0 (7ed761ee-2ce8-407d-91ef-ac04bca2ad93) · SAP run 2248b59c-260e-411f-ae57-7495ff90e647
Generated: 17/11/2026 14:22 UTC — automatically, when the SAP run completed
Report SHA-256: sha256:766378ff600929270b2af3ab4ca682fdcbb167c9a692c13ab1a97132a5d4c154
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.
Research Use Only. Not for use in diagnostic procedures.

## Statistical Analysis Plan — version 1

Title, verbatim:

```
MAG4 Tableau 2 — statistical analysis plan
```

- SAP: 7cd202bc-2db4-40ad-9014-1cddd826c4f1 · version 1 (7f3c01f3-6227-4175-a15c-215e1695bd66)
- Content hash: sha256:74db726cffe4e91acc4363ead2e684cdbef9a9b538efc03bbcbc0ba3502ce71a (hash version 3)
- Finalised: 17/11/2026 14:21 UTC by user bfbff2ac-054a-4db7-a836-4de3fb3c34d9
- Plan timing: before data — no data binding existed when this version was finalised
- Data uploaded before this version was finalised: no — informational only; it never changes the plan timing above

## Amendment history

- Version 1 (final, finalised 17/11/2026 14:21 UTC, plan timing: before data — no data binding existed when this version was finalised): no amendment reason recorded

## SAP run

- Status: completed
- Started: 17/11/2026 14:22 UTC by user bfbff2ac-054a-4db7-a836-4de3fb3c34d9
- Completed: 17/11/2026 14:22 UTC
- Dataset version: f371c2a3-271a-4d7a-ac68-4a773efa96bd (dataset 60751602-f087-451a-ad36-3499c6113f21)
- Classification: planned final look — no earlier SAP run of this project made this a reproduction, an amendment after results or an unplanned look
- SAP analysis: 14280149-8b32-4a68-ac48-54402922d681

## Data mapping

- Dataset: 60751602-f087-451a-ad36-3499c6113f21 · dataset version (ingestion): f371c2a3-271a-4d7a-ac68-4a773efa96bd
- Binding hash: sha256:a2f27c7b2b6c1275ec3028ffc1c3ddf26da7b04cf5962616613b0532619f62a4
- Confirmed: 17/11/2026 14:22 UTC by user bfbff2ac-054a-4db7-a836-4de3fb3c34d9
- Conformance outcome: pass

| Field | Column |
| --- | --- |
| 0480c71d-7fe6-407a-8cad-3ef63be99cc7 | atteinte_pancreatique |
| 0d2879c5-d0a7-47ac-8e5c-a2f20a11c87c | tfh_cxcr5_pd1_cd4 |
| 117061fa-c266-4a57-ba5f-e4fa74a0531d | microbiote_igg4_cer_215_et_234 |
| 152fad32-2bc5-4c58-8e59-9a1c50c96491 | microbiote_igg4_cer_228 |
| 5ece4792-6a94-4c5a-ac79-a412f7ef9208 | igg4_hpf |
| 68fa7cb5-29bb-4306-aa00-8a7c5071f2e5 | microbiote_igg4_mag4_27 |
| 858b8641-368e-436a-876e-f1893d4fc475 | cluster_selon_acr_eular_2019 |
| 9571904d-c21c-4a1b-b04d-8557391e5539 | microbiote_igg4_cer_229 |
| acebc375-b580-40a9-9c65-9877523514b9 | microbiote_igg4_mag4_22 |
| b00045c8-8c2a-4b51-86aa-860d9360cc7e | microbiote_igg4_ent_059 |
| b7016768-cdfd-4c25-90e6-c5962b4c8189 | microbiote_igg4_mag4_13 |
| bb7279f2-1864-427b-bc3e-67a708aaa699 | plasmablasts_cd19_cd38_cd27_mm3 |
| c0ebf1db-d260-43b2-8f3e-0a711231b339 | eosinophils |
| d77afff8-c76b-4097-8f03-95d8aa29009e | igg4_g_l |
| e6fcda54-ed7d-485c-8a48-9ebc17fa9dd5 | igg4_rd_ri |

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

- Question id: cf772fe4-8b10-4256-9cfb-dce1f1c56133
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
- Child run: GR-35ad03fb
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

- Question id: 7326b843-0680-4c5a-8b4a-87b98b231858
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
- Child run: GR-f1af5b14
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

- Question id: 8ba94f07-b41d-4c24-968d-cb0936f26dbf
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
- Child run: GR-623bed1e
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

- Question id: 266bad48-d556-46d0-ac59-0b887a886cd9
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
- Child run: GR-2cbe88d2
- Sensitivity analyses: none declared

## Record

- SAP run: 2248b59c-260e-411f-ae57-7495ff90e647 · SAP version 7f3c01f3-6227-4175-a15c-215e1695bd66 · version 1 · content hash sha256:74db726cffe4e91acc4363ead2e684cdbef9a9b538efc03bbcbc0ba3502ce71a
- Decision engine version: 1.3.0
- Report hash: SHA-256 of this file without its "Generated" and "Report SHA-256" header lines.
