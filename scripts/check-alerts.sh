#!/bin/sh
# Verifies the backup status file and the webhook alert job against the running stack.
# Usage: scripts/check-alerts.sh [status]   (default: all stages)
set -eu
cd "$(dirname "$0")/.."
dc() { docker compose "$@"; }
fail() { echo "✗ $*" >&2; exit 1; }
ok() { echo "✓ $*"; }

# st <jq filter>: evaluates a jq filter against /backup/.status.json inside db-backup.
st() { dc exec -T db-backup jq -r "$1" /backup/.status.json | tr -d '\r'; }

stage_status() {
  dc exec -T db-backup ge-backup >/dev/null
  day=$(dc exec -T db-backup date -u +%F | tr -d '\r')
  [ "$(st '.dump.lastFile')" = "$day.sql.gz" ] || fail "dump.lastFile is '$(st '.dump.lastFile')', expected $day.sql.gz"
  [ "$(st '.dump.bytes > 0')" = true ] || fail "dump.bytes is not positive"
  for k in backup media data; do
    [ "$(st ".disk.${k}FreeBytes > 0 and .disk.${k}TotalBytes > .disk.${k}FreeBytes")" = true ] \
      || fail "disk.$k free/total bytes are not sensible"
  done
  [ "$(st '.generatedAt | test("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}Z$")')" = true ] || fail "generatedAt is not a UTC timestamp"
  raw=$(dc exec -T db-backup cat /backup/.status.json)
  echo "$raw" | grep -Eq '/backup|/media|/pgdata|PGPASSWORD' && fail "status file leaks a path or a secret"
  ok "status: dump entry, disk meters, UTC timestamp, no paths or secrets"

  # Off-site disabled: recorded as enabled=false.
  dc run --rm --no-deps -T --entrypoint ge-offsite -e OFFSITE_TARGET= db-backup >/dev/null
  [ "$(st '.offsite.enabled')" = false ] || fail "disabled off-site job did not record enabled=false"
  ok "status: disabled off-site job recorded"

  # Off-site failure: recorded as lastError, lastOkAt untouched.
  before=$(st '.offsite.lastOkAt')
  if dc run --rm --no-deps -T --entrypoint ge-offsite -e OFFSITE_TARGET=path -e OFFSITE_AGE_RECIPIENT=bogus db-backup >/dev/null 2>&1; then
    fail "off-site job with a bad recipient should fail"
  fi
  [ "$(st '.offsite.enabled')" = true ] || fail "failed off-site job did not record enabled=true"
  [ -n "$(st '.offsite.lastError // empty')" ] || fail "failed off-site job did not record lastError"
  [ "$(st '.offsite.lastOkAt')" = "$before" ] || fail "failed off-site job changed lastOkAt"
  raw=$(dc exec -T db-backup cat /backup/.status.json)
  echo "$raw" | grep -Eq '/backup|/media|/pgdata' && fail "status file leaks a path after a failure"
  ok "status: off-site failure recorded without touching lastOkAt"

  # Dump failure: recorded as lastError, lastOkAt untouched.
  before=$(st '.dump.lastOkAt')
  if dc run --rm --no-deps -T --entrypoint ge-backup -e PGPASSWORD=wrong db-backup >/dev/null 2>&1; then
    fail "dump with a wrong password should fail"
  fi
  [ -n "$(st '.dump.lastError // empty')" ] || fail "failed dump did not record lastError"
  [ "$(st '.dump.lastOkAt')" = "$before" ] || fail "failed dump changed lastOkAt"
  dc exec -T db-backup ge-backup >/dev/null
  [ "$(st '.dump.lastError')" = null ] || fail "a successful dump did not clear lastError"
  ok "status: dump failure recorded, then cleared by the next success"
}

stage=${1:-all}
case "$stage" in
  status) stage_status ;;
  all) stage_status ;;
  *) fail "unknown stage '$stage' (status|all)" ;;
esac
echo "all checks passed"
