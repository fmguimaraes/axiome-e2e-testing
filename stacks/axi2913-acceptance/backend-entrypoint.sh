#!/bin/bash
# AXI-3194 (FR130) throwaway-stack backend bootstrap:
#   refuse any endpoint that is not a container of THIS project -> npm ci (this project's own
#   node_modules volume; redone when package-lock.json changes) -> prisma generate -> prisma
#   migrate deploy x3 (the schema is built by migrations ONLY; never `migrate dev`, never
#   `db push`) -> build each service ONCE, one at a time -> run the five from dist.
# Low memory: five `nest start --watch` compilers side by side ran out of heap on the first run
# (2026-12-24), so the services are built sequentially and run without a watcher.
set -euo pipefail
cd /app
SERVICES="gateway user-service event-service organization-service control-plane"

require_host() {
  local var="$1" want="$2" host
  host=$(node -e "try { console.log(new URL(process.env['$var'] ?? '').hostname) } catch { console.log('') }")
  if [ "$host" != "$want" ]; then
    echo "[backend] REFUSING: $var host='$host', expected this project's '$want'" >&2
    exit 64
  fi
}
for v in DATABASE_URL USER_DATABASE_URL ORGANIZATION_DATABASE_URL CONTROL_PLANE_DATABASE_URL; do require_host "$v" postgres; done
require_host MONGODB_URL mongo
require_host RABBITMQ_URL rabbitmq
require_host REDIS_URL redis
require_host S3_ENDPOINT minio
require_host S3_PUBLIC_ENDPOINT minio
require_host BIO_COMPUTE_URL biocompute

lock=$(sha256sum package-lock.json | cut -d' ' -f1)
if [ "$(cat node_modules/.acceptance-lock 2>/dev/null)" != "$lock" ]; then
  echo "[backend] npm ci"
  npm ci --no-audit --no-fund
  echo "$lock" > node_modules/.acceptance-lock
fi
for s in user-service organization-service control-plane event-service; do
  echo "[backend] prisma generate $s"
  npx prisma generate --schema="apps/$s/src/prisma/schema.prisma" >/dev/null
done
for s in user-service organization-service control-plane; do
  echo "[backend] prisma migrate deploy $s"
  npx prisma migrate deploy --schema="apps/$s/src/prisma/schema.prisma"
done
for s in $SERVICES; do
  echo "[backend] nest build $s"
  NODE_OPTIONS=--max-old-space-size=3072 npx nest build "$s"
done
chown -R "${HOST_UID:-1000}:${HOST_GID:-1000}" dist # the build output belongs to the worktree's owner
echo "[backend] starting $SERVICES"
for s in $SERVICES; do
  NODE_OPTIONS=--max-old-space-size=768 node "dist/apps/$s/main.js" &
done
wait -n # the first service to exit stops the container, loudly
echo "[backend] a service exited; stopping the container" >&2
exit 1
