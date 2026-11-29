# MAG4 reproduction via API (AXI-2663)

Verdict: **ALL VALUES MATCH** (exit 0)

129 values match. Known residual: image-4.MAG4-22 x IgG4-RD RI.rho reads 0.49 against 0.50 on the slide.

## Steps

- 0 inputs: `{"files":[{"key":"T1_LONG","sha256":"bc98a928ef3bce6a44b8bb2a180e16fb24f20bb72710697dd1ef3169e3f64b36","rows":462},{"key":"T2","sha256":"42fede8a595e05f09589910d5ba91f1602d4a5762c4f834de075d472743e3cbc","rows":23}]}`
- 1 project: `{"projectId":"e6ca55cc-c690-4d92-bebe-ee9d1088e2f3","name":"AXI-2663 MAG4 reproduction 208ccec1"}`
- 2 protocol: `{"title":"MAG4 — IgG4 anti-microbiota references in IgG4-related disease"}`
- 3 questions: `{"sapId":"9cc0b8a1-d3aa-41fe-a076-3e5b2f07d6de","questionIds":{"image-1":"7532c5ec-ef29-4843-82c8-fefe0aaba173","image-2":"b8cbda65-55a6-4507-89be-32319952b17a","image-3":"b087b60b-8c50-472d-90fd-05abc886cbe4","image-4":"483d796a-b5ca-4557-84d0-5986c578e683"}}`
- 4 variables: `{"configVersion":"additions_e2f053a67d654dd181e1f40b5d3709a3+immune_mediated_microbiota@1.0.0~1.0.0+cid1:6d872fd73403b923209c343031b01b60b33a68eb4f222ce725fcc112861be48e","fieldIds":{"group":"8dadfd4f-3e0f-4d0e-a376-c0a45373afe7","reference":"c2c77a84-cb29-4639-b891-7f914b949071","pct":"a0d01bb5-dc24-4f2c-8c81-2a7177b018ce","atteinte_pancreatique":"1451f55d-dcda-4d0d-b11b-86ebbca861a5","cluster_selon_acr_eular_2019":"60eabcc2-5456-4f56-b95d-c24e4f8fc7d4","microbiote_igg4_ent_059":"47f0fb1f-da58-471a-adb3-1b6181ad4038","microbiote_igg4_cer_228":"d0fe86cb-c7d4-43f0-974d-fdc3797a34f5","microbiote_igg4_mag4_27":"f446d693-d03c-40ee-9805-610ab707af98","microbiote_igg4_mag4_22":"88157b27-67ff-4f88-931b-89e9813b8053","microbiote_igg4_mag4_13":"013c49cf-9540-4258-ad8d-1c6245e0a3b7","microbiote_igg4_cer_215_et_234":"2174523c-772c-4e48-b740-ebc272c4fc5a","microbiote_igg4_cer_229":"0eab282f-96ad-4776-8de5-5d049bbdb730","igg4_g_l":"1f28fc58-fca7-4413-9107-198491c7e793","igg4_rd_ri":"db3e588d-9697-476a-9ae4-513dcb6b6f90","igg4_hpf":"2e38fc80-4715-40f5-a7a0-f480c617334d","eosinophils":"331c4e26-e8e7-4b31-9e89-8d64df0db29c","plasmablasts_cd19_cd38_cd27_mm3":"d2e030ec-dd14-47ae-9155-f430e02f8a8c","tfh_cxcr5_pd1_cd4":"9311d12c-9a4f-4ee9-ba7a-5e0dab9fa7d1"}}`
- 5 planning: `{"revision":10}`
- 6 finalise: `{"sapVersionId":"b35b6b27-e5e7-4ff6-939d-f8f100820598"}`
- 7 column meaning T2: `{"datasetId":"6b91f9dc-30a2-4ab6-9b96-bfbf22373587","choices":[{"sourceField":"eosinophils","canonicalField":"cell_count_eosinophils"}]}`
- 7 data: `{"datasetIds":{"T1_LONG":"8b568747-e373-49fc-a4ca-2feccd9493b4","T2":"6b91f9dc-30a2-4ab6-9b96-bfbf22373587"}}`
- 8 run: `{"runIds":{"image-1":"GR-a2fe0470","image-2":"GR-df95ef6a","image-3":"GR-85727626","image-4":"GR-35e04d35"},"verdicts":[{"questionId":"7532c5ec-ef29-4843-82c8-fefe0aaba173","role":"primary","position":1,"alpha":0.05,"state":"finished","viewAnalysisId":"b90270c7-9558-4770-ac88-d2ff882270fd","governedRunId":"GR-a2fe0470","mainPValue":null,"effectSign":null,"rejected":false,"reusedSource":"source_no_access","verdict":"failed_to_run","descriptiveOnly":false},{"questionId":"b8cbda65-55a6-4507-89be-32319952b17a","role":"secondary","position":2,"alpha":0.05,"state":"finished","viewAnalysisId":"72c9fe33-1000-494d-9d78-c64922fb96d9","governedRunId":"GR-df95ef6a","mainPValue":null,"effectSign":null,"rejected":false,"reusedSource":"source_no_access","verdict":"failed_to_run","descriptiveOnly":false},{"questionId":"b087b60b-8c50-472d-90fd-05abc886cbe4","role":"secondary","position":3,"alpha":0.05,"state":"finished","viewAnalysisId":"f574cd70-c3c9-402a-91d3-826111a2814d","governedRunId":"GR-85727626","mainPValue":null,"effectSign":null,"rejected":false,"reusedSource":"source_no_access","verdict":"failed_to_run","descriptiveOnly":false},{"questionId":"483d796a-b5ca-4557-84d0-5986c578e683","role":"exploratory","position":4,"alpha":0.05,"state":"finished","viewAnalysisId":"0342454f-a071-44fa-ae4d-b19b3881fecd","governedRunId":"GR-35e04d35","mainPValue":null,"effectSign":null,"rejected":null,"reusedSource":"source_no_access","verdict":"failed_to_run","descriptiveOnly":false}]}`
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
