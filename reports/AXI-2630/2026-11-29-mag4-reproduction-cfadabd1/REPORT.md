# MAG4 reproduction via API (AXI-2663)

Verdict: **ALL VALUES MATCH** (exit 0)

129 values match. Known residual: image-4.MAG4-22 x IgG4-RD RI.rho reads 0.49 against 0.50 on the slide.

## Steps

- 0 inputs: `{"files":[{"key":"T1_LONG","sha256":"bc98a928ef3bce6a44b8bb2a180e16fb24f20bb72710697dd1ef3169e3f64b36","rows":462},{"key":"T2","sha256":"42fede8a595e05f09589910d5ba91f1602d4a5762c4f834de075d472743e3cbc","rows":23}]}`
- 1 project: `{"projectId":"a0982295-ddcd-4fc6-ac10-197fa17e07a2","name":"AXI-2663 MAG4 reproduction cfadabd1"}`
- 2 protocol: `{"title":"MAG4 — IgG4 anti-microbiota references in IgG4-related disease"}`
- 3 questions: `{"sapId":"22d71288-44af-4a9a-bf66-0df411835663","questionIds":{"image-1":"031ece80-32fb-43cd-8a08-665745172298","image-2":"3abad938-7d67-493b-bf77-be45eae7799a","image-3":"9b31315b-57f4-410d-a12f-370521ed5f72","image-4":"b3b2a96c-db69-4d32-9115-93382fd32714"}}`
- 4 variables: `{"configVersion":"additions_e2f053a67d654dd181e1f40b5d3709a3+immune_mediated_microbiota@1.0.0~1.0.0+cid1:6d872fd73403b923209c343031b01b60b33a68eb4f222ce725fcc112861be48e","fieldIds":{"group":"10e7d868-628f-4dc6-a86e-a2ce1836232d","reference":"51ed2035-9fd0-4044-895c-665ad4ccca3d","pct":"61a08c6d-301b-437e-b88c-30d50c49cde0","atteinte_pancreatique":"5e7b6db6-dab7-4abe-b5f1-9fce149cb009","cluster_selon_acr_eular_2019":"2dd167fb-af50-4b19-b26c-39cfd043b02c","microbiote_igg4_ent_059":"769d2318-2601-444e-9cc4-580962839dbb","microbiote_igg4_cer_228":"e5f4d722-908b-4053-bab9-0942507917dc","microbiote_igg4_mag4_27":"ada56277-0b30-4ac4-96ee-e9ed0012ea59","microbiote_igg4_mag4_22":"b5e4162d-aece-4314-a297-2ab2df6a59ce","microbiote_igg4_mag4_13":"9adedbee-6994-4a07-83b5-5c0d62464a0f","microbiote_igg4_cer_215_et_234":"a9a9e2a2-ecb1-4ab4-b50b-ab9b4ae3b22b","microbiote_igg4_cer_229":"783464c1-ea45-4136-8edb-5a996fda924c","igg4_g_l":"9b3933d6-4dab-450c-87ba-7e274f4e41e5","igg4_rd_ri":"a364505e-3b57-4190-8edf-2ffbc47ed8b1","igg4_hpf":"69fc43f1-9755-4c90-975e-99a8fb629b44","eosinophils":"25f9aaf6-b4f2-487a-9b70-6ceb65b2effc","plasmablasts_cd19_cd38_cd27_mm3":"6611d974-61d0-40ea-9e6e-140d08267b55","tfh_cxcr5_pd1_cd4":"97b94054-3d73-409f-a105-caf2b4482333"}}`
- 5 planning: `{"revision":10}`
- 6 finalise: `{"sapVersionId":"c59d05de-3561-4857-aac1-54e6756eb0a8"}`
- 7 column meaning T2: `{"datasetId":"6b91f9dc-30a2-4ab6-9b96-bfbf22373587","choices":[{"sourceField":"eosinophils","canonicalField":"cell_count_eosinophils"}]}`
- 7 data: `{"datasetIds":{"T1_LONG":"8b568747-e373-49fc-a4ca-2feccd9493b4","T2":"6b91f9dc-30a2-4ab6-9b96-bfbf22373587"}}`
- 8 run: `{"runIds":{"image-1":"GR-9f8012f2","image-2":"GR-f8315e27","image-3":"GR-6906ab2d","image-4":"GR-e77abe55"},"verdicts":[{"questionId":"031ece80-32fb-43cd-8a08-665745172298","role":"primary","position":1,"alpha":0.05,"state":"finished","viewAnalysisId":"236f5975-014c-4c71-ba2c-381749b35aa4","governedRunId":"GR-9f8012f2","mainPValue":null,"effectSign":null,"rejected":null,"verdict":"withheld","descriptiveOnly":false,"withheldReason":"stratified_main_result"},{"questionId":"3abad938-7d67-493b-bf77-be45eae7799a","role":"secondary","position":2,"alpha":0.05,"state":"finished","viewAnalysisId":"d72f8bf9-be58-4634-8b90-e87215bae7ec","governedRunId":"GR-f8315e27","mainPValue":null,"effectSign":null,"rejected":null,"reusedSource":"source_no_access","verdict":"failed_to_run","descriptiveOnly":false},{"questionId":"9b31315b-57f4-410d-a12f-370521ed5f72","role":"secondary","position":3,"alpha":0.05,"state":"finished","viewAnalysisId":"a2e2ac14-4df8-4718-94b2-8336132c2636","governedRunId":"GR-6906ab2d","mainPValue":null,"effectSign":null,"rejected":null,"reusedSource":"source_no_access","verdict":"failed_to_run","descriptiveOnly":false},{"questionId":"b3b2a96c-db69-4d32-9115-93382fd32714","role":"exploratory","position":4,"alpha":0.05,"state":"finished","viewAnalysisId":"2dde1996-8f67-4e06-81de-074dfe5633fa","governedRunId":"GR-e77abe55","mainPValue":null,"effectSign":null,"rejected":null,"reusedSource":"source_no_access","verdict":"failed_to_run","descriptiveOnly":false}]}`
- 9 results image-1: `{"verdictStates":["unbound"],"results":[{"ruleRunId":"bfa73c1b-bc5f-4db7-837c-359372ec946c","operationId":"stats.kruskal_wallis","hasChart":true,"method":"Kruskal-Wallis test","dataHash":"sha256:2da87eb48b126c770128ddd4db0929534bb915644abf18cdbcccfc3abe90f8d3","ruleVersion":"STAT-KRUSKAL-WALLIS v3"},{"ruleRunId":"36cab5a5-69cd-41c3-8f14-12831d0253a8","operationId":"stats.dunn_posthoc","hasChart":true,"method":"Dunn's post-hoc test","dataHash":"sha256:2da87eb48b126c770128ddd4db0929534bb915644abf18cdbcccfc3abe90f8d3","ruleVersion":"STAT-DUNN-POSTHOC v2"}]}`
- 9 results image-2: `{"verdictStates":["unbound"],"results":[{"ruleRunId":"8f7e869d-63ad-4935-80aa-c12ad16b8cf2","operationId":"stats.kruskal_wallis","hasChart":true,"method":"Kruskal-Wallis test","dataHash":"sha256:1ced7aab84387f8f63ed31ae91ceab7354b857f49b8bd224dba2caab961bfe19","ruleVersion":"STAT-KRUSKAL-WALLIS v3"},{"ruleRunId":"fe1f86da-8db7-4651-bc39-cedebc6e60f8","operationId":"stats.dunn_posthoc","hasChart":true,"method":"Dunn's post-hoc test","dataHash":"sha256:1ced7aab84387f8f63ed31ae91ceab7354b857f49b8bd224dba2caab961bfe19","ruleVersion":"STAT-DUNN-POSTHOC v2"}]}`
- 9 results image-3: `{"verdictStates":["unbound"],"results":[{"ruleRunId":"ad5efa9b-bed9-44e9-9f42-0e6da3c658dc","operationId":"stats.mann_whitney_u","hasChart":true,"method":"Mann-Whitney U test","dataHash":"sha256:1ced7aab84387f8f63ed31ae91ceab7354b857f49b8bd224dba2caab961bfe19","ruleVersion":"STAT-MANN-WHITNEY-U v3"}]}`
- 9 results image-4: `{"verdictStates":["unbound"],"results":[{"ruleRunId":"e10a4f74-8c39-403b-af18-83be7af5e0fd","operationId":"stats.correlation_matrix","hasChart":true,"method":"Correlation matrix","dataHash":"sha256:1ced7aab84387f8f63ed31ae91ceab7354b857f49b8bd224dba2caab961bfe19","ruleVersion":"STAT-CORRELATION-MATRIX v2"}]}`

## Known residuals

- image-4.MAG4-22 x IgG4-RD RI.rho: reads 0.49, slide 0.50

## Values compared

| Value | Expected | Actual | Outcome |
|---|---|---|---|
| image-1.operation | stats.dunn_posthoc | stats.dunn_posthoc | match |
| image-1.figure | true | true | match |
| image-1.ENT 059.IgG4-RD-vs-HD.adjusted-p | 0.0217 (platform), rounding to 0.022 (reference) | 0.021726630476149797 | match |
| image-1.ENT 059.IgG4-RD-vs-HD.adjustment-method | holm | holm | match |
| image-1.ENT 059.IgG4-RD-vs-HD.n-HD | 10 | 10 | match |
| image-1.ENT 059.IgG4-RD-vs-HD.n-IgG4-RD | 26 | 26 | match |
| image-1.ENT 059.IgG4-RD-vs-SD.adjusted-p | 0.0217 (platform), rounding to 0.022 (reference) | 0.021726630476149797 | match |
| image-1.ENT 059.IgG4-RD-vs-SD.adjustment-method | holm | holm | match |
| image-1.ENT 059.IgG4-RD-vs-SD.n-SD | 10 | 10 | match |
| image-1.ENT 059.IgG4-RD-vs-SD.n-IgG4-RD | 26 | 26 | match |
| image-1.CER 229.IgG4-RD-vs-HD.adjusted-p | 0.0378 (platform), rounding to 0.038 (reference) | 0.03780401963507184 | match |
| image-1.CER 229.IgG4-RD-vs-HD.adjustment-method | holm | holm | match |
| image-1.CER 229.IgG4-RD-vs-HD.n-HD | 10 | 10 | match |
| image-1.CER 229.IgG4-RD-vs-HD.n-IgG4-RD | 26 | 26 | match |
| image-1.CER 229.IgG4-RD-vs-SD.adjusted-p | 0.0378 (platform), rounding to 0.038 (reference) | 0.03780401963507184 | match |
| image-1.CER 229.IgG4-RD-vs-SD.adjustment-method | holm | holm | match |
| image-1.CER 229.IgG4-RD-vs-SD.n-SD | 10 | 10 | match |
| image-1.CER 229.IgG4-RD-vs-SD.n-IgG4-RD | 26 | 26 | match |
| image-1.CER 215 et 234.IgG4-RD-vs-HD.adjusted-p | 0.437 (platform) | 0.4372083002732873 | match |
| image-1.CER 215 et 234.IgG4-RD-vs-HD.adjustment-method | holm | holm | match |
| image-1.CER 215 et 234.IgG4-RD-vs-HD.n-HD | 10 | 10 | match |
| image-1.CER 215 et 234.IgG4-RD-vs-HD.n-IgG4-RD | 26 | 26 | match |
| image-1.CER 215 et 234.IgG4-RD-vs-HD.not-significant | true | true | match |
| image-1.CER 215 et 234.IgG4-RD-vs-SD.adjusted-p | 0.325 (platform) | 0.3246047657716078 | match |
| image-1.CER 215 et 234.IgG4-RD-vs-SD.adjustment-method | holm | holm | match |
| image-1.CER 215 et 234.IgG4-RD-vs-SD.n-SD | 10 | 10 | match |
| image-1.CER 215 et 234.IgG4-RD-vs-SD.n-IgG4-RD | 26 | 26 | match |
| image-1.CER 215 et 234.IgG4-RD-vs-SD.not-significant | true | true | match |
| image-2.operation | stats.kruskal_wallis | stats.kruskal_wallis | match |
| image-2.figure | true | true | match |
| image-2.n | 23 | 23 | match |
| image-2.groups | 4 | 4 | match |
| image-2.H | 4.871 (platform) | 4.870814836377756 | match |
| image-2.p | 0.1815 (platform), rounding to 0.182 (reference) | 0.18150483448969706 | match |
| image-3.operation | stats.mann_whitney_u | stats.mann_whitney_u | match |
| image-3.figure | true | true | match |
| image-3.n-absent | 9 | 9 | match |
| image-3.n-present | 14 | 14 | match |
| image-3.U | 77.5 (platform) | 77.5 | match |
| image-3.p | 0.3705 (platform), rounding to 0.371 (reference) | 0.37051184565070394 | match |
| image-4.operation | stats.correlation_matrix | stats.correlation_matrix | match |
| image-4.figure | true | true | match |
| image-4.method | spearman | spearman | match |
| image-4.family-scope | per_reference | per_reference | match |
| image-4.cells | 42 | 42 | match |
| image-4.CER228 x sIgG4.rho | 0.59 | 0.59 | match |
| image-4.CER228 x sIgG4.star | star (q < 0.05) | star (q = 0.011149097627387718) | match |
| image-4.CER228 x IgG4-RD RI.rho | 0.58 | 0.58 | match |
| image-4.CER228 x IgG4-RD RI.star | star (q < 0.05) | star (q = 0.011149097627387718) | match |
| image-4.CER228 x IgG4+/HPF.rho | 0.53 | 0.53 | match |
| image-4.CER228 x IgG4+/HPF.star | star (q < 0.05) | star (q = 0.019647656746707903) | match |
| image-4.CER228 x Eosinophils.rho | 0.23 | 0.23 | match |
| image-4.CER228 x Eosinophils.star | no star (q >= 0.05) | no star (q = 0.40676512700504014) | match |
| image-4.CER228 x Plasmablasts.rho | 0.17 | 0.17 | match |
| image-4.CER228 x Plasmablasts.star | no star (q >= 0.05) | no star (q = 0.45402436101288696) | match |
| image-4.CER228 x TFH.rho | 0.33 | 0.33 | match |
| image-4.CER228 x TFH.star | no star (q >= 0.05) | no star (q = 0.1915551251965436) | match |
| image-4.MAG4-27 x sIgG4.rho | 0.32 | 0.32 | match |
| image-4.MAG4-27 x sIgG4.star | no star (q >= 0.05) | no star (q = 0.26521290449973356) | match |
| image-4.MAG4-27 x IgG4-RD RI.rho | 0.42 | 0.42 | match |
| image-4.MAG4-27 x IgG4-RD RI.star | no star (q >= 0.05) | no star (q = 0.13641361440841074) | match |
| image-4.MAG4-27 x IgG4+/HPF.rho | 0.66 | 0.66 | match |
| image-4.MAG4-27 x IgG4+/HPF.star | star (q < 0.05) | star (q = 0.0033860887708800575) | match |
| image-4.MAG4-27 x Eosinophils.rho | 0.21 | 0.21 | match |
| image-4.MAG4-27 x Eosinophils.star | no star (q >= 0.05) | no star (q = 0.4517668075045667) | match |
| image-4.MAG4-27 x Plasmablasts.rho | 0.17 | 0.17 | match |
| image-4.MAG4-27 x Plasmablasts.star | no star (q >= 0.05) | no star (q = 0.4574770276215944) | match |
| image-4.MAG4-27 x TFH.rho | 0.24 | 0.24 | match |
| image-4.MAG4-27 x TFH.star | no star (q >= 0.05) | no star (q = 0.42308660864421427) | match |
| image-4.MAG4-22 x sIgG4.rho | 0.68 | 0.68 | match |
| image-4.MAG4-22 x sIgG4.star | star (q < 0.05) | star (q = 0.001874952285592132) | match |
| image-4.MAG4-22 x IgG4-RD RI.rho | 0.50 | 0.49 | known-residual |
| image-4.MAG4-22 x IgG4-RD RI.star | no star (q >= 0.05) | no star (q = 0.05517440741510771) | match |
| image-4.MAG4-22 x IgG4+/HPF.rho | 0.25 | 0.25 | match |
| image-4.MAG4-22 x IgG4+/HPF.star | no star (q >= 0.05) | no star (q = 0.30931069086821966) | match |
| image-4.MAG4-22 x Eosinophils.rho | 0.35 | 0.35 | match |
| image-4.MAG4-22 x Eosinophils.star | no star (q >= 0.05) | no star (q = 0.2493762551202777) | match |
| image-4.MAG4-22 x Plasmablasts.rho | 0.23 | 0.23 | match |
| image-4.MAG4-22 x Plasmablasts.star | no star (q >= 0.05) | no star (q = 0.313347333132429) | match |
| image-4.MAG4-22 x TFH.rho | 0.28 | 0.28 | match |
| image-4.MAG4-22 x TFH.star | no star (q >= 0.05) | no star (q = 0.30931069086821966) | match |
| image-4.MAG4-13 x sIgG4.rho | 0.36 | 0.36 | match |
| image-4.MAG4-13 x sIgG4.star | no star (q >= 0.05) | no star (q = 0.13211173396211162) | match |
| image-4.MAG4-13 x IgG4-RD RI.rho | 0.38 | 0.38 | match |
| image-4.MAG4-13 x IgG4-RD RI.star | no star (q >= 0.05) | no star (q = 0.13211173396211162) | match |
| image-4.MAG4-13 x IgG4+/HPF.rho | 0.47 | 0.47 | match |
| image-4.MAG4-13 x IgG4+/HPF.star | no star (q >= 0.05) | no star (q = 0.13211173396211162) | match |
| image-4.MAG4-13 x Eosinophils.rho | 0.29 | 0.29 | match |
| image-4.MAG4-13 x Eosinophils.star | no star (q >= 0.05) | no star (q = 0.24856250502258445) | match |
| image-4.MAG4-13 x Plasmablasts.rho | 0.25 | 0.25 | match |
| image-4.MAG4-13 x Plasmablasts.star | no star (q >= 0.05) | no star (q = 0.2705631402262356) | match |
| image-4.MAG4-13 x TFH.rho | 0.41 | 0.41 | match |
| image-4.MAG4-13 x TFH.star | no star (q >= 0.05) | no star (q = 0.13211173396211162) | match |
| image-4.CER215+234 x sIgG4.rho | 0.80 | 0.80 | match |
| image-4.CER215+234 x sIgG4.star | star (q < 0.05) | star (q = 0.000025882511107668867) | match |
| image-4.CER215+234 x IgG4-RD RI.rho | 0.61 | 0.61 | match |
| image-4.CER215+234 x IgG4-RD RI.star | star (q < 0.05) | star (q = 0.0064326066415827336) | match |
| image-4.CER215+234 x IgG4+/HPF.rho | 0.30 | 0.30 | match |
| image-4.CER215+234 x IgG4+/HPF.star | no star (q >= 0.05) | no star (q = 0.16225571581325918) | match |
| image-4.CER215+234 x Eosinophils.rho | 0.56 | 0.56 | match |
| image-4.CER215+234 x Eosinophils.star | star (q < 0.05) | star (q = 0.021683506490113785) | match |
| image-4.CER215+234 x Plasmablasts.rho | 0.45 | 0.45 | match |
| image-4.CER215+234 x Plasmablasts.star | no star (q >= 0.05) | no star (q = 0.05159991449117145) | match |
| image-4.CER215+234 x TFH.rho | 0.49 | 0.49 | match |
| image-4.CER215+234 x TFH.star | star (q < 0.05) | star (q = 0.03163387212894037) | match |
| image-4.CER229 x sIgG4.rho | 0.63 | 0.63 | match |
| image-4.CER229 x sIgG4.star | star (q < 0.05) | star (q = 0.0038711424854442353) | match |
| image-4.CER229 x IgG4-RD RI.rho | 0.63 | 0.63 | match |
| image-4.CER229 x IgG4-RD RI.star | star (q < 0.05) | star (q = 0.0038711424854442353) | match |
| image-4.CER229 x IgG4+/HPF.rho | 0.37 | 0.37 | match |
| image-4.CER229 x IgG4+/HPF.star | no star (q >= 0.05) | no star (q = 0.1706465259281645) | match |
| image-4.CER229 x Eosinophils.rho | 0.34 | 0.34 | match |
| image-4.CER229 x Eosinophils.star | no star (q >= 0.05) | no star (q = 0.2056088722565158) | match |
| image-4.CER229 x Plasmablasts.rho | 0.25 | 0.25 | match |
| image-4.CER229 x Plasmablasts.star | no star (q >= 0.05) | no star (q = 0.32467576827148276) | match |
| image-4.CER229 x TFH.rho | 0.10 | 0.10 | match |
| image-4.CER229 x TFH.star | no star (q >= 0.05) | no star (q = 0.6690506468846463) | match |
| image-4.ENT059 x sIgG4.rho | 0.78 | 0.78 | match |
| image-4.ENT059 x sIgG4.star | star (q < 0.05) | star (q = 0.00006658412220715134) | match |
| image-4.ENT059 x IgG4-RD RI.rho | 0.53 | 0.53 | match |
| image-4.ENT059 x IgG4-RD RI.star | star (q < 0.05) | star (q = 0.01811117334559813) | match |
| image-4.ENT059 x IgG4+/HPF.rho | 0.34 | 0.34 | match |
| image-4.ENT059 x IgG4+/HPF.star | no star (q >= 0.05) | no star (q = 0.11283239534677374) | match |
| image-4.ENT059 x Eosinophils.rho | 0.55 | 0.55 | match |
| image-4.ENT059 x Eosinophils.star | star (q < 0.05) | star (q = 0.01811117334559813) | match |
| image-4.ENT059 x Plasmablasts.rho | 0.55 | 0.55 | match |
| image-4.ENT059 x Plasmablasts.star | star (q < 0.05) | star (q = 0.01811117334559813) | match |
| image-4.ENT059 x TFH.rho | 0.43 | 0.43 | match |
| image-4.ENT059 x TFH.star | no star (q >= 0.05) | no star (q = 0.054126428095911464) | match |
| image-4.stars | 15 | 15 | match |
