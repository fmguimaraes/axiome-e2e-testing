# AXI-2598 provision — local demo stack :5173/:3000 (idempotency re-run)

Verdict: **OK** — started 2026-12-01T10:16:42.084Z

Platform version (FR33/AC16): `0.0.1+bc.0.1.0` (hash 44815d)
_GET /api/v1/version names back + bio-compute only; there is no equivalent endpoint for the frontend build — record HANDOVER_COMMITS (front=…) if that fact is needed too_

## Facts

- target: org e2f053a6-7d65-4dd1-81e1-f40b5d3709a3, workspace 1eebb49b-a1f6-4e69-b880-20d0e7d1f739, study "AXI-2605 throwaway local-demo verification"
- study already exists (16fa6c37-9b61-4c66-b2b8-da371710208b) — provisioning is idempotent, nothing re-created

## Problems

none
