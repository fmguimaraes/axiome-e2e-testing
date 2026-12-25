#!/bin/bash
# AXI-3194 (FR131): the seed, then the Playwright runner, inside the throwaway network. Outputs go
# to /e2e/test-results (gitignored); run.sh turns them into the committed report. Traces OFF: a
# trace records the bearer token (NFR6), and a failing scenario is never retried (FR131).
set -euo pipefail
cd /e2e
host_of() { node -e "try { console.log(new URL(process.argv[1]).hostname) } catch { console.log('') }" "$1"; }
# FR130: the runner refuses to point at anything but this project's own services.
if [ "$(host_of "${API_BASE_URL:-}")" != backend ] || [ "$(host_of "${BASE_URL:-}")" != frontend ] || [ "${AXI2913_THROWAWAY_STACK:-}" != axi2913acc ]; then
  echo "[e2e] REFUSING: API_BASE_URL/BASE_URL/AXI2913_THROWAWAY_STACK do not name the throwaway stack" >&2
  exit 64
fi
rm -f test-results/results.json # a report is never written from an earlier run's results
npx tsx stacks/axi2913-acceptance/seed.ts
# shellcheck disable=SC2086
exec npx playwright test ${E2E_TARGET:-tests/AXI-2913} --retries=0 --trace=off --workers="${E2E_WORKERS:-1}" ${E2E_ARGS:-}
