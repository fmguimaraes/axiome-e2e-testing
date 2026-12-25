#!/usr/bin/env bash
# AXI-3194 (epic AXI-2913 — FR130, FR131, AC21; @SI-042) — the ONE documented command that runs
# the whole `tests/AXI-2913` acceptance suite on an isolated, throwaway stack:
#
#   BACK_SRC=<clean axiome-back checkout>  FRONT_SRC=<clean axiome-front checkout> \
#   BIO_SRC=<clean axiome-bio-compute checkout> \
#   stacks/axi2913-acceptance/run.sh [up|test|report|down|all] [-- <extra playwright args>]
#
# `all` (default) = guard → up → wait healthy → seed → run the suite → write the report → down
# (down runs even when a step fails). Every source must be a clean, LINKED worktree — never a
# primary checkout: the primaries serve the shared demo, and the backend builds into its source.
# E2E_SRC defaults to this repository; E2E_NODE_MODULES to its installed node_modules;
# PLAYWRIGHT_BROWSERS to ~/.cache/ms-playwright. REPORT_DIR defaults to
# reports/AXI-2913/<today>-acceptance-run. STACK_MIN_GB (default 8) is the free memory `up` needs.
# E2E_WORKERS (default 1) sets the Playwright workers.
#
# FR130 guard: before the first `up`, the resolved `docker compose config` is searched for any
# shared or demo resource name; a hit stops the run before anything starts. Every command runs the
# guard. `down` removes ONLY this compose project (`axi2913acc`), and first proves that every volume
# it would delete carries this project's compose label; otherwise it refuses.
# Exit codes: 64 usage, 65 isolation guard, 66 source checkout, 75 not enough free memory.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
PROJECT=axi2913acc
FORBIDDEN='axiome-localhost|axiome-shared|axi-1233|axiome-global-axi|axiome-w5val|axiome-demo-(backend|frontend|biocompute)|shared-net'

export E2E_SRC="${E2E_SRC:-$REPO}"
[ -d "$REPO/node_modules" ] && : "${E2E_NODE_MODULES:=$(readlink -f "$REPO/node_modules")}"
: "${E2E_NODE_MODULES:?set E2E_NODE_MODULES to an installed axiome-e2e-testing node_modules}"
export E2E_NODE_MODULES
export PLAYWRIGHT_BROWSERS="${PLAYWRIGHT_BROWSERS:-$HOME/.cache/ms-playwright}"
: "${BACK_SRC:?set BACK_SRC to a clean axiome-back checkout}"
: "${FRONT_SRC:?set FRONT_SRC to a clean axiome-front checkout}"
: "${BIO_SRC:?set BIO_SRC to a clean axiome-bio-compute checkout}"
export BACK_SRC FRONT_SRC BIO_SRC
export BIO_SHA="$(git -C "$BIO_SRC" rev-parse HEAD)"
export HOST_UID="$(id -u)" HOST_GID="$(id -g)"
REPORT_DIR="${REPORT_DIR:-$REPO/reports/AXI-2913/$(date +%F)-acceptance-run}"
BIO_IMAGE_SOURCE="${BIO_IMAGE_SOURCE:-axiome-axiome-global-axi-1233-biocompute:test}"

compose() { docker compose -p "$PROJECT" -f "$HERE/docker-compose.yml" "$@"; }

guard() {
  local cfg hits
  cfg="$(compose --profile run config)"
  hits="$(grep -nE "$FORBIDDEN" <<<"$cfg" || true)"
  if [ -n "$hits" ]; then
    echo "FR130 GUARD: the resolved compose config names a shared/demo resource — refusing to start:" >&2
    echo "$hits" >&2
    exit 65
  fi
  if grep -nE '^\s+- "?(0\.0\.0\.0:)?[0-9]+:(5432|27017|5672|6379|9000)"?$' <<<"$cfg"; then
    echo "FR130 GUARD: a data store publishes a host port — refusing to start" >&2
    exit 65
  fi
  if grep -nE 'ANTHROPIC_API_KEY|OPENAI_API_KEY|LLM_API_KEY' <<<"$cfg"; then
    echo "FR118 GUARD: a model key is configured — refusing to start" >&2
    exit 65
  fi
  echo "FR130 guard: clean (no shared/demo resource, no data-store host port, no model key)"
}

clean_checkouts() {
  local src
  for src in "$BACK_SRC" "$FRONT_SRC" "$BIO_SRC"; do
    if [ "$(git -C "$src" rev-parse --absolute-git-dir)" = "$(cd "$src" && cd "$(git rev-parse --git-common-dir)" && pwd)" ]; then
      echo "source $src is a primary checkout (it may serve the shared demo) — give a linked worktree" >&2
      exit 66
    fi
    if [ -n "$(git -C "$src" status --porcelain --untracked-files=no)" ]; then
      echo "source $src has local modifications — the report must name a real commit" >&2
      exit 66
    fi
  done
}

check_memory() {
  local free min="${STACK_MIN_GB:-8}"
  free="$(awk '/^MemAvailable:/{print int($2/1048576)}' /proc/meminfo)"
  if [ "$free" -lt "$min" ]; then
    echo "only ${free} GB of memory available, the stack needs ${min} — not starting" >&2
    exit 75
  fi
}

up() {
  clean_checkouts
  guard
  check_memory
  # A local alias of the bio-compute image, so the resolved config never names the shared one.
  docker image inspect axi2913acc-biocompute:local >/dev/null 2>&1 || docker tag "$BIO_IMAGE_SOURCE" axi2913acc-biocompute:local
  compose up -d --wait --wait-timeout 1800 postgres mongo rabbitmq redis minio biocompute backend frontend
}

test_suite() {
  local rc=0
  guard
  compose --profile run run --rm -e E2E_ARGS="${EXTRA_ARGS:-}" e2e || rc=$?
  echo "playwright exit code: $rc"
  return 0
}

report() {
  mkdir -p "$REPORT_DIR"
  node "$HERE/write-report.mjs" \
    --results "$E2E_SRC/test-results/results.json" \
    --out "$REPORT_DIR" \
    --sha "axiome-back=$(git -C "$BACK_SRC" rev-parse HEAD)" \
    --sha "axiome-front=$(git -C "$FRONT_SRC" rev-parse HEAD)" \
    --sha "axiome-bio-compute=$BIO_SHA" \
    --sha "axiome-e2e-testing=$(git -C "$E2E_SRC" rev-parse HEAD)"
  find "$REPORT_DIR" -name 'trace.zip' -delete
}

# Every volume `down -v` would delete must have been created by THIS compose project.
own_volumes_only() {
  local v project
  for v in $(docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT"; docker volume ls -q --filter "name=^${PROJECT}_"); do
    project="$(docker volume inspect -f '{{ index .Labels "com.docker.compose.project" }}' "$v")"
    if [ "$project" != "$PROJECT" ] || [ "${v#"${PROJECT}_"}" = "$v" ]; then
      echo "FR130 GUARD: volume $v was not created by $PROJECT — refusing to remove volumes" >&2
      exit 65
    fi
  done
}

down() {
  guard
  own_volumes_only
  compose --profile run down -v --remove-orphans
}

CMD="${1:-all}"; shift || true
[ "${1:-}" = "--" ] && shift
EXTRA_ARGS="$*"
case "$CMD" in
  guard) guard ;;
  up) up ;;
  test) test_suite ;;
  report) guard; report ;;
  down) down ;;
  all) trap down EXIT; up; test_suite; report ;;
  *) echo "usage: $0 [guard|up|test|report|down|all] [-- playwright args]" >&2; exit 64 ;;
esac
