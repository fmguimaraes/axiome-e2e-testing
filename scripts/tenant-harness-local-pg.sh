#!/usr/bin/env bash
# AXI-1305 — start/stop an EPHEMERAL Postgres for local runs of the live-DB
# cross-tenant harness (tests/AXI-1292/harness/**). Never the shared demo
# Postgres (`axiome-localhost`) — a fresh, unique, --rm container every time
# (owner safety rule). CI instead uses a GitHub Actions service container
# (see .github/workflows/ci.yml, job `tenant-segregation-harness`).
#
# Usage:
#   scripts/tenant-harness-local-pg.sh start   # prints TENANT_HARNESS_ADMIN_URL
#   scripts/tenant-harness-local-pg.sh stop
set -euo pipefail

CONTAINER_NAME="axi1305-tenant-pg-$$"
PORT="${TENANT_HARNESS_PG_PORT:-55432}"
STATE_FILE="${TMPDIR:-/tmp}/axi1305-tenant-harness-pg.container"

start() {
  docker run --rm -d \
    --name "$CONTAINER_NAME" \
    -e POSTGRES_PASSWORD=postgres \
    -p "${PORT}:5432" \
    postgres:16 >/dev/null
  echo "$CONTAINER_NAME" > "$STATE_FILE"

  echo "waiting for Postgres to accept connections..." >&2
  for _ in $(seq 1 30); do
    if docker exec "$CONTAINER_NAME" pg_isready -U postgres >/dev/null 2>&1; then
      echo "TENANT_HARNESS_ADMIN_URL=postgresql://postgres:postgres@localhost:${PORT}/postgres"
      return 0
    fi
    sleep 1
  done
  echo "Postgres did not become ready in time" >&2
  docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
  exit 1
}

stop() {
  if [[ -f "$STATE_FILE" ]]; then
    docker rm -f "$(cat "$STATE_FILE")" >/dev/null 2>&1 || true
    rm -f "$STATE_FILE"
  fi
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  *) echo "usage: $0 {start|stop}" >&2; exit 1 ;;
esac
