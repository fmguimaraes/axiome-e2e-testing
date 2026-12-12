# AXI-2957 — Local proof of external image execution (2026-12-12)

**Result: the execution half works. The platform cannot launch it yet.**

A container image holding a copy of the built-in `describe.count` method was vetted,
signed and run through the real bio-compute service, RabbitMQ queue and worker on a
developer machine. It returned the same table as the built-in method. All 13 proof
checks passed, in two full runs in a row on the same commit.

The run also confirmed four open gaps, and a separate backend check confirmed that
axiome-back refuses to launch an approved external operation. The full list is in
`axiome-docs/04 - architecture/external-execution-system/status-and-gaps.md`.

![Proof run](proof-run.png)

*Rendered from `run.txt` and the fixture file; it is not a screenshot.*

## What was run

| Item | Value |
|---|---|
| Command | `python -m scripts.external_exec.local_proof` in axiome-bio-compute |
| Commit | `0382ac3`, branch `AXI-2957-ext-image-proof` (not merged) |
| Docker | 29.1.3, runtime `runc` |
| cosign | 2.4.1 |
| Image | `client/demo/group-count@sha256:7a6759811b2c588b2d2c338d39169a68b71afc4cced4c0d2b7ba33c84352a785` |
| Input | `base-images/group-count/fixture/main.parquet`: 17 synthetic rows, 10 patients, one row with no patient id |
| Parameters | `group_by: [response, prior_treatment]`, `distinct_key: patient_id` |
| Output hash | `4a2a4b5cace345ba36dcc4658fc90a4e4e239cc8c88f3cf11f2aa239d56641e3` in both vetting runs and both job runs |

This commit contains a fix without which no container starts: the worker passed memory as
`512Mi`, which Docker rejects. `main` still has that bug until the branch is merged.

## Proof checks

| ID | Check | Observed |
|---|---|---|
| P1 | Vetting runs the image twice and the results match | `exact_match` |
| P2 | Vetting catches an image with random output | `nondeterministic` |
| P3 | An unsigned image is refused and never started | `FAILED` / `IMAGE_SIGNATURE_REFUSED` |
| P4 | The service signs the approved image | HTTP 200 |
| P5 | The signed image runs through queue and worker | `SUCCEEDED` |
| P6 | The result equals the built-in `describe.count` | equal |
| P7 | A rerun gives the same output hash | equal |
| P8 | Inside the container: no network, no secrets, read-only, not root | uid 65534, all blocked |
| P9 | Client code that fails is reported as such | `FAILED` / `CLIENT_EXIT_NONZERO` |
| P10 | A run past its time limit is stopped | `FAILED` / `JOB_TIMED_OUT` |
| P11 | Cancel stops a running container | `CANCELED` |
| P12 | The cancelled container is gone | gone |
| P13 | The worker keeps no job files after its runs | none left |

The table from both methods:

| response | prior_treatment | n |
|---|---|---|
| non_responder | naive | 4 |
| non_responder | treated | 1 |
| responder | naive | 3 |
| responder | treated | 2 |

## Gaps confirmed by the same run

| ID | Expected | Observed |
|---|---|---|
| G1 | Running out of memory is reported as `CLIENT_OOM` | `CLIENT_EXIT_NONZERO` |
| G2 | Vetting accepts the manifest format the backend stores | 422 `MALFORMED_MANIFEST` (`resources` missing) |
| G3 | The worker can run the job shape the backend builds | `FAILED` / `CLIENT_EXIT_NONZERO` |
| G4 | Signing works when the key password is configured | `FileNotFoundError` (cosign not found) |

## Backend check

A temporary jest spec was run against axiome-back `0ee862a4`. It is kept here as
`backend-seams.spec.ts.txt` and is not part of the backend's test suite. It printed:

```
DISPATCH: No bio-compute run_type is registered for statistical library 'ext.demo.group_count' (operation 'ext.demo.group_count').
MANIFEST: {"stage":"manifest","outcome":"refused","refusalCode":"MANIFEST_INVALID","detail":"Cannot read properties of undefined (reading 'length')"}
```

So the backend refuses to launch an `ext.*` operation, and refuses the manifest that the
SDK requires inside the image.

## What this does not prove

- The backend was replaced by a small receiver for result callbacks. No screen, gateway
  route or permission was exercised.
- The lineage check and the Trivy scan were not run.
- The container ran under `runc`, not the gVisor runtime (`runsc`) meant for production.
- The worker's firewall check ran in `dry-run`, and its job folder was not encrypted.
- The registry had no token authentication, and no client key was used.
- A wrapper kept the signatures off cosign's public log. The platform itself does not.
- CPU only. No GPU and no cloud provider.

## An earlier failed run

The first run on the committed code stopped before any check, because the throwaway
RabbitMQ container exited at start. Its health check could create the Erlang cookie file
as root before the server read it. The failure was reproduced on its own, the health check
was replaced (commit `0382ac3`), and the two runs after that passed.

## Files

| File | Content |
|---|---|
| `run.txt` | Full output of the second of the two passing runs |
| `evidence.json` | Commit, image digests, every check, both tables, the result callbacks |
| `service.log`, `worker.log` | Logs of the two real processes |
| `backend-seams.spec.ts.txt` | The temporary backend check |
| `proof-run.png` | The image above |
