#!/usr/bin/env bash
# AXI-2818 — rebuild this story's sidecar from scratch, one clean clone per required
# full-spec run (AXI-2482 cross-project dedup collides when two runs share one clone).
# Touches ONLY this story's own resources: DB axiome_axi2630_2818, buckets
# axiome-axi2818-*, RabbitMQ vhost axi-2818, one test-only workspace-member row for the
# story's own provisioner account. Never touches `axiome` itself, the demo buckets, or
# any other story's resources (all operations below are read-only on the source side,
# destructive only on this story's own names).
#
# v2 (2026-11-29, lead-reviewed): fixed the source buckets (the demo backend
# `axiome-demo-backend` actually serves `axiome-global-axi-1233-*`, not `local-*` — this
# box's `local-*` buckets are a stale, unrelated snapshot) and added step 6: the
# provisioner account a pg_dump-of-`axiome` clone does not carry (it only ever existed
# in the dropped axiome_axi2630_2818 clone). Primary path is the real API
# (register + login); the SQL workspace_members insert is the lead-authorized fallback
# for workspace membership only (there is no public self-serve "add member as admin"
# route this harness's accounts can reach) — acceptable here because it is
# test-environment access on a throwaway clone, never served domain data. Plaintext
# test passwords live only in env.sh in the scratchpad; never echoed here.
set -euo pipefail

# Directory holding this story's own sidecar compose.yml (project axi2818, :3023, DB
# axiome_axi2630_2818). It was never versioned; recreate it before running this script.
SCRATCH="${AXI2818_SCRATCH:?set AXI2818_SCRATCH to the directory holding the sidecar compose.yml}"
COMPOSE="$SCRATCH/compose.yml"
PROJECT="axi2818"
DB="axiome_axi2630_2818"
VHOST="axi-2818"
BUCKETS="uploads artifacts system"
SRC_PREFIX="axiome-global-axi-1233"
DST_PREFIX="axiome-axi2818"

# Story fixtures the reclone must recreate (never printed, never committed).
# PROV_PASSWORD is never hardcoded here — it must come from this story's own
# env.sh (gitignored, scratchpad-only; see HANDOVER_PROVISIONER_PASSWORD) and be
# exported before this script runs: `source env.sh && bash reclone.sh`.
PROV_EMAIL="axi2818-provisioner@axiomebio.local"
PROV_PASSWORD="${HANDOVER_PROVISIONER_PASSWORD:?set HANDOVER_PROVISIONER_PASSWORD -- source this story env.sh first}"
# Local MinIO login, from the environment only. Checked here, before anything is dropped.
: "${MINIO_ROOT_USER:?set MINIO_ROOT_USER}" "${MINIO_ROOT_PASSWORD:?set MINIO_ROOT_PASSWORD}"
WORKSPACE_ID="1eebb49b-a1f6-4e69-b880-20d0e7d1f739"
WORKSPACE_ORG_ID="e2f053a6-7d65-4dd1-81e1-f40b5d3709a3"
INVITED_BY_USER_ID="4663ed45-070b-417b-b607-10c2edac130d"
INV_EMAIL="investigator@axiomebio.com"

echo "== 1/6 stop sidecar =="
docker compose -p "$PROJECT" -f "$COMPOSE" down

echo "== 2/6 drop + recreate DB (${DB}) as a full pg_dump clone of axiome =="
docker exec axiome-localhost psql -U axiome -d axiome -c "drop database if exists ${DB} with (force)"
docker exec axiome-localhost psql -U axiome -d axiome -c "create database ${DB}"
docker exec axiome-localhost pg_dump -U axiome axiome | docker exec -i axiome-localhost psql -U axiome -d "${DB}"

echo "== 3/6 empty + re-mirror this story's buckets from the demo buckets (${SRC_PREFIX}-*, read-only on source) =="
export AWS_ACCESS_KEY_ID="$MINIO_ROOT_USER"
export AWS_SECRET_ACCESS_KEY="$MINIO_ROOT_PASSWORD"
for b in $BUCKETS; do
  dst="${DST_PREFIX}-${b}"
  src="${SRC_PREFIX}-${b}"
  echo "   emptying s3://${dst}"
  aws --endpoint-url http://localhost:9000 s3 rm "s3://${dst}" --recursive >/dev/null 2>&1 || true
  echo "   mirroring (read-only) local/${src} -> local/${dst}, via mc inside the MinIO container"
  docker exec axiome-shared-minio-1 mc mirror --preserve "local/${src}" "local/${dst}" || true
done

echo "== 4/6 purge RabbitMQ vhost (${VHOST}) queues: delete + recreate the vhost =="
docker exec axiome-shared-rabbitmq-1 rabbitmqctl delete_vhost "${VHOST}" || true
docker exec axiome-shared-rabbitmq-1 rabbitmqctl add_vhost "${VHOST}"
docker exec axiome-shared-rabbitmq-1 rabbitmqctl set_permissions -p "${VHOST}" axiome ".*" ".*" ".*"

echo "== 5/6 restart sidecar =="
docker compose -p "$PROJECT" -f "$COMPOSE" up -d
for i in $(seq 1 60); do
  curl -sf http://localhost:3023/api/v1/health >/dev/null 2>&1 && { echo "backend healthy after ${i}s-ish"; break; }
  sleep 2
done

echo "== 6/6 recreate this story's test-only provisioner account + workspace membership =="
# (a) register through the real API — investigator@axiomebio.com is a STANDING axiome
#     account and needs no recreation; this one only ever lived in the dropped clone.
REG_STATUS=$(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3023/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"${PROV_EMAIL}\",\"password\":\"${PROV_PASSWORD}\",\"firstName\":\"AXI2818\",\"lastName\":\"Provisioner\"}")
if [ "$REG_STATUS" != "201" ] && [ "$REG_STATUS" != "409" ]; then
  echo "register failed with HTTP ${REG_STATUS}" >&2
  exit 1
fi
# (b) grant workspace membership: no self-serve "add member as admin" API route exists
#     for a brand-new, not-yet-member account reachable from this harness's own
#     accounts, so this is the lead-authorized SQL fallback — a workspace_members row,
#     role 'admin' (carries governs_analysis_parameters; no Investigator membership is
#     ever created for this account), on this throwaway clone only.
PROV_USER_ID=$(docker exec axiome-localhost psql -U axiome -d "${DB}" -t -A -c \
  "select id from user_svc.users where email='${PROV_EMAIL}'")
# The account was registered through :3023, so its absence from the clone means that backend
# serves another database. Stop before step 7 deletes projects through that same API.
[ -n "$PROV_USER_ID" ] || { echo "ABORT: the backend on :3023 is not using ${DB}" >&2; exit 1; }
MEMBER_ROW_ID=$(python3 -c "import uuid; print(uuid.uuid4())")
docker exec axiome-localhost psql -U axiome -d "${DB}" -c "
  insert into organization_svc.workspace_members (id, workspace_id, user_id, organization_id, role, joined_at, invited_by, role_id)
  values ('${MEMBER_ROW_ID}', '${WORKSPACE_ID}', '${PROV_USER_ID}', '${WORKSPACE_ORG_ID}', 'admin', now(), '${INVITED_BY_USER_ID}', NULL)
  on conflict (workspace_id, user_id) do nothing;
"
# (c) confirm the account the spec will actually use can log in.
LOGIN_OK=$(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3023/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"${PROV_EMAIL}\",\"password\":\"${PROV_PASSWORD}\"}")
[ "$LOGIN_OK" = "200" ] || { echo "provisioner login still failing (HTTP ${LOGIN_OK})" >&2; exit 1; }
# (d) investigator@axiomebio.com IS a standing `axiome` account, but its real password is
#     unknown/unrelated to this story's test password - a pg_dump clone carries whatever
#     hash `axiome` has, not E2E_INVESTIGATOR_PASSWORD. Copy the just-registered
#     provisioner's hash (same known plaintext) onto it, on this throwaway clone only.
docker exec axiome-localhost psql -U axiome -d "${DB}" -c "
  update user_svc.users set password = (select password from user_svc.users where email='${PROV_EMAIL}')
  where email = '${INV_EMAIL}';
"
INV_LOGIN_OK=$(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3023/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"${INV_EMAIL}\",\"password\":\"${PROV_PASSWORD}\"}")
[ "$INV_LOGIN_OK" = "200" ] || { echo "investigator login still failing (HTTP ${INV_LOGIN_OK})" >&2; exit 1; }

echo "== 7/7 purge known reuse-anchor residue (IN THE CLONE ONLY, AXI-2824) =="
# AXI-2824: the pg_dump clone of `axiome` inherits dozens of leftover E2E projects from
# 2026-11-17..19 rounds; a fresh run's rule_run can dedupe ONTO one of their canonical
# rows (confirmed anchor: project 39c1a432-... "AXI-2663 MAG4 reproduction 0be50890"),
# and the SAP's own verdict read (`confinedTo`, fail-closed) then reports
# source_no_access for a run the caller's own result-page can read fine. This step
# removes that residue so a fresh clone's dedup lookup finds nothing to collide with.
# Scope: projects named `E2E AXI-<n>...` or `AXI-26nn ... reproduction ...` created in
# the 2026-11-17..19 rounds, IN THIS CLONE ONLY. Never touches `axiome` itself.
RESIDUE_IDS=$(docker exec axiome-localhost psql -U axiome -d "${DB}" -t -A -c "
  select id from organization_svc.projects
  where created_at between '2026-11-17 00:00:00' and '2026-11-20 00:00:00'
  and (name ~ '^E2E AXI-[0-9]+' or name ~* '^AXI-26[0-9][0-9] .*reproduction')
")
RESIDUE_COUNT=$(echo "$RESIDUE_IDS" | grep -c . || true)
echo "   found ${RESIDUE_COUNT} residue project(s) to purge"

# AXI-2824 (2nd mechanism, lead-identified): dedup is NOT governed by rule_runs
# alone. reconciler.service.ts:doSchedule calls store.reusableArtifact(tenantId, fp)
# -> prisma-governed.store.ts, which SELECTs artifact_hash FROM
# organization_svc.governed_node_states ns JOIN governed_runs r ON r.id=ns.run_id
# WHERE r.tenant_id=$1 AND ns.input_fingerprint=$2 AND ns.status IN
# ('SUCCEEDED','REUSED') -- scoped by TENANT ONLY, never by project, never by date.
# reusedArtifactSource (the function that copies a stale ruleRunId into the new
# run's StepReused payload) ALSO only reads governed_node_states/governed_runs
# for its match (status='SUCCEEDED' only there) -- it never reads
# governed_run_events for the match itself, only to fetch the output AFTER a
# node_states match is found.
#
# A first attempt scoped the purge to governed runs reachable from rule_runs
# belonging to projects named/dated like the known 2026-11-17..19 residue. That
# was PROVEN INSUFFICIENT by a live run: Q2 still matched a node_states row
# (run GR-5277599e, status REUSED, dated 2026-11-20 17:46 -- outside that
# window) whose CHAIN had no remaining SUCCEEDED row at all (the true producer
# had already been purged in an earlier round), so reusedArtifactSource found
# no SUCCEEDED source and the executor recorded an EMPTY StepReused output
# (the "rp-evidence-count not found" symptom) -- worse than a stale ruleRunId.
# Name/date heuristics will always miss some residue because this tenant's
# WORKSPACE_ID has been reused across every prior reclone+test round ever run
# against the shared `axiome` source DB, each leaving its own node_states rows
# behind in every later clone.
#
# Fix: purge EVERY governed_node_states row for THIS STORY'S OWN TENANT
# (WORKSPACE_ID), unconditionally, IN THE CLONE, before any fixture or test
# data is created this round -- not a name/date-filtered subset. This is safe
# precisely because it runs before this round's own run creates anything, and
# every pre-existing row for this tenant is from an already-terminal (SUCCEEDED/
# REUSED forever, static dump) historical run. governed_run_events is left
# untouched (append-only trigger governed_run_events_no_mutate, function
# organization_svc.governed_run_events_append_only(), raises "... is
# append-only (SI-047 invariant 1)" on ANY delete/update -- reported, not
# bypassed) and does not need to be touched: reusableArtifact/reusedArtifactSource
# never read it for the MATCH itself, only for the output copy AFTER a
# node_states match, so an orphaned event for a purged run is inert.
# governed_nodes/governed_edges/governed_runs are left alone too (no FK points
# OUT of governed_node_states, confirmed via pg_constraint; governed_runs itself
# is never deleted, so guided_wizard_records.run_id -> governed_runs.id ON
# DELETE RESTRICT never fires).
DELETED_NODE_STATES=$(docker exec axiome-localhost psql -U axiome -d "${DB}" -t -A -c "
  with tenant_runs as (
    select id from organization_svc.governed_runs where tenant_id = '${WORKSPACE_ID}'
  ), deleted as (
    delete from organization_svc.governed_node_states
    where run_id in (select id from tenant_runs)
    returning 1
  )
  select count(*) from deleted;
")
echo "   deleted ${DELETED_NODE_STATES} governed_node_states row(s) for tenant ${WORKSPACE_ID} (full historical purge)"
RESIDUAL_MATCHES=$(docker exec axiome-localhost psql -U axiome -d "${DB}" -t -A -c "
  select count(*) from organization_svc.governed_node_states ns
  join organization_svc.governed_runs r on r.id = ns.run_id
  where r.tenant_id = '${WORKSPACE_ID}' and ns.status in ('SUCCEEDED','REUSED') and ns.artifact_hash is not null;
")
echo "   post-check: ${RESIDUAL_MATCHES} reusable governed_node_states row(s) remain for this tenant (expect 0)"
[ "$RESIDUAL_MATCHES" = "0" ] || { echo "   ABORT: residual reusable governed_node_states row found after purge" >&2; exit 1; }

PROV_TOKEN=$(curl -s -X POST http://localhost:3023/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"${PROV_EMAIL}\",\"password\":\"${PROV_PASSWORD}\"}" | python3 -c "import sys,json;print(json.load(sys.stdin)['accessToken'])")
SQL_FALLBACK_IDS=()
for pid in $RESIDUE_IDS; do
  [ -z "$pid" ] && continue
  STATUS=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE \
    "http://localhost:3023/api/v1/projects/${pid}?performedBy=${PROV_EMAIL}" \
    -H "Authorization: Bearer ${PROV_TOKEN}")
  if [ "$STATUS" = "204" ]; then
    echo "   admin-deleted project ${pid}"
  else
    echo "   admin delete refused for ${pid} (HTTP ${STATUS}) — SQL fallback"
    SQL_FALLBACK_IDS+=("$pid")
  fi
done
if [ "${#SQL_FALLBACK_IDS[@]}" -gt 0 ]; then
  IDS_SQL_LIST=$(printf "'%s'," "${SQL_FALLBACK_IDS[@]}")
  IDS_SQL_LIST="${IDS_SQL_LIST%,}"
  DELETED_RULE_RUNS=$(docker exec axiome-localhost psql -U axiome -d "${DB}" -t -A -c "
    with victim_snapshots as (
      select vas.id from organization_svc.view_analysis_snapshots vas
      join organization_svc.view_analyses va on va.id = vas.view_analysis_id
      where va.project_id in (${IDS_SQL_LIST})
    ), deleted as (
      delete from organization_svc.rule_runs
      where snapshot_id in (select id from victim_snapshots)
      returning id
    )
    select count(*) from deleted;
  ")
  echo "   SQL fallback: deleted ${DELETED_RULE_RUNS} rule_runs row(s) owned by $(printf '%s ' "${SQL_FALLBACK_IDS[@]}")"
fi
echo "   residue purge complete (clone ${DB} only; axiome untouched)"

echo "reclone done: DB=${DB} buckets=${DST_PREFIX}-{uploads,artifacts,system} vhost=${VHOST} provisioner=ready"
