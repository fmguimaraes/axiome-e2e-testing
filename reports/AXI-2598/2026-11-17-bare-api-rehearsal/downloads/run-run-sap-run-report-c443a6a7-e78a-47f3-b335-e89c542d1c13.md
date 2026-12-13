# SAP-run report — MAG4 Tableau 2 — statistical analysis plan, version 1

Project: E2E AXI-2601 handover rehearsal 20261117T192113-w54a (0aac6001-72f5-4f4e-83d1-aa70714d8b8f) · SAP run c443a6a7-e78a-47f3-b335-e89c542d1c13
Generated: 17/11/2026 19:21 UTC — automatically, when the SAP run completed
Report SHA-256: sha256:0e15b25dd81ed7e9759b30d595f7c269acea5f68edb799dd104d36f0fac862fa
Language: English. No text in this report is AI-written: every value is a stored record or a fixed template.
Research Use Only. Not for use in diagnostic procedures.

## Statistical Analysis Plan — version 1

Title, verbatim:

```
MAG4 Tableau 2 — statistical analysis plan
```

- SAP: c67f286c-6b4c-4f18-8392-b91f0b077252 · version 1 (3c637366-d7e2-4125-b328-d613bd99f04b)
- Content hash: sha256:697c33b044a82cf76627412b0ab43ba4e95542a049e1a32719c5ae5c04590445 (hash version 3)
- Finalised: 17/11/2026 19:21 UTC by user bfbff2ac-054a-4db7-a836-4de3fb3c34d9
- Plan timing: before data — no data binding existed when this version was finalised
- Data uploaded before this version was finalised: no — informational only; it never changes the plan timing above

## Amendment history

- Version 1 (final, finalised 17/11/2026 19:21 UTC, plan timing: before data — no data binding existed when this version was finalised): no amendment reason recorded

## SAP run

- Status: completed
- Started: 17/11/2026 19:21 UTC by user bfbff2ac-054a-4db7-a836-4de3fb3c34d9
- Completed: 17/11/2026 19:21 UTC
- Dataset version: ba6b883c-7667-4882-894f-c7e2473c7dd9 (dataset 3ddf697f-09f7-4d0a-a490-fbe5438d007f)
- Classification: planned final look — no earlier SAP run of this project made this a reproduction, an amendment after results or an unplanned look
- SAP analysis: f2f88d7b-a68b-40be-a007-ee47ff9bc6b5

## Data mapping

- Dataset: 3ddf697f-09f7-4d0a-a490-fbe5438d007f · dataset version (ingestion): ba6b883c-7667-4882-894f-c7e2473c7dd9
- Binding hash: sha256:aca0051102cbd5db8877f36616d8a61a54f47e7474aec2e11b7b156b84d541cf
- Confirmed: 17/11/2026 19:21 UTC by user bfbff2ac-054a-4db7-a836-4de3fb3c34d9
- Conformance outcome: pass

| Field | Column |
| --- | --- |
| 4c08a4a0-9e4f-4e25-8329-a7db1fcdf8d3 | igg4_rd_ri |
| 51ec4257-a5f2-4eb9-9e00-1bf40e70f0c7 | plasmablasts_cd19_cd38_cd27_mm3 |
| 675d8b7e-1966-49ea-8741-d89439fac49e | igg4_g_l |
| 6a5d936b-7d3b-4a3e-b534-ba828d77e8b3 | microbiote_igg4_cer_229 |
| 6ea52d71-2d9c-40bc-a10d-001c16c98410 | microbiote_igg4_cer_228 |
| 800c694f-4355-49b7-a499-632263dc1c55 | microbiote_igg4_ent_059 |
| 8db077f1-acf7-4925-af3b-55688f91ab27 | eosinophils |
| 8f9e1839-ee40-4ad9-80fe-c73579341f25 | igg4_hpf |
| 9fec7786-d0a4-4286-854b-72cd05d20986 | microbiote_igg4_mag4_27 |
| a37b6a93-b4bb-4510-aedc-3e3536fd2995 | microbiote_igg4_mag4_13 |
| ad49725d-5c0f-4907-befc-48b3b2ea38ee | cluster_selon_acr_eular_2019 |
| c8aa6a64-e131-4cb2-b371-26ca074fd670 | microbiote_igg4_mag4_22 |
| ca155033-bca3-4685-8d06-ffe16f4df74d | tfh_cxcr5_pd1_cd4 |
| d2b539e0-3289-49f3-85b1-e8434d922c3b | atteinte_pancreatique |
| d8a2b81a-6cd9-499b-b3a3-6a2b0a4ffec0 | microbiote_igg4_cer_215_et_234 |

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

- Question id: bbd15563-5136-4246-befa-b0c6ebc1af01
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
- Child run: GR-464d9c41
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

- Question id: 6ff8d68d-d1cd-42d1-8a87-3477030dd2a1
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
- Child run: GR-7573d115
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

- Question id: ef0df90a-929f-46b2-9e24-d15ab9f9a254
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
- Child run: GR-e787b595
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

- Question id: 35810b5a-e300-4434-8315-11cc1ea37449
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
- Child run: GR-f1764f5c
- Sensitivity analyses: none declared

## Record

- SAP run: c443a6a7-e78a-47f3-b335-e89c542d1c13 · SAP version 3c637366-d7e2-4125-b328-d613bd99f04b · version 1 · content hash sha256:697c33b044a82cf76627412b0ab43ba4e95542a049e1a32719c5ae5c04590445
- Decision engine version: 1.3.0
- Report hash: SHA-256 of this file without its "Generated" and "Report SHA-256" header lines.
