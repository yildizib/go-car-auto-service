#!/bin/sh
# Verifies the backup status file and the webhook alert job against the running stack.
# Usage: scripts/check-alerts.sh [status|alerts]   (default: all stages)
set -eu
cd "$(dirname "$0")/.."
dc() { docker compose "$@"; }
fail() { echo "✗ $*" >&2; exit 1; }
ok() { echo "✓ $*"; }
tmp=$(mktemp -d)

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
  # The api runs as another user and reads the status files through a read-only mount.
  [ "$(dc exec -T db-backup stat -c %a /backup/.status.json | tr -d '\r')" = 644 ] || fail "status file is not world-readable (mode 644)"
  ok "status: dump entry, disk meters, UTC timestamp, no paths or secrets, readable by the api"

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

# --- webhook alerts -----------------------------------------------------------------------------
RECEIVER=ge-alert-receiver
HOOK="http://$RECEIVER:8080/hook/secret-token-4711"
cleanup() { docker rm -f "$RECEIVER" >/dev/null 2>&1 || true; }
trap cleanup EXIT

receiver_up() {
  cleanup
  dc run -d --no-deps --name "$RECEIVER" --entrypoint sh db-backup -c \
    'while true; do { printf "HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"; sleep 1; } | nc -l -p 8080 >> /tmp/received; done' >/dev/null
  sleep 2
}
received() { docker exec "$RECEIVER" cat /tmp/received 2>/dev/null | tr -d '\r' || true; }
count() { received | grep -o '"state":"[a-z_]*"' | wc -l | tr -d ' '; }
last_state() { received | grep -o '"state":"[a-z_]*"' | tail -n 1 | sed 's/.*:"\(.*\)"/\1/'; }

# watch <epoch offset in hours> [docker exec args...]: one ge-watch run, "now" shifted by the offset.
watch() {
  hours=$1
  shift
  rc=0
  dc exec -T -e ALERT_DISK_MIN_BYTES=1 -e ALERT_NOW=$((t0 + hours * 3600)) "$@" db-backup ge-watch 2>&1 || rc=$?
  sleep 2 # the throwaway receiver serves one request at a time
  return $rc
}
alert_state() { dc exec -T db-backup cat /backup/.alert-state | tr -d '\r'; }
reset_state() { dc exec -T db-backup rm -f /backup/.alert-state; }
expect_count() { [ "$(count)" = "$1" ] || fail "$2: expected $1 webhook messages, got $(count)"; }

stage_alerts() {
  dc exec -T db-backup ge-backup >/dev/null
  # Start from a clean off-site entry (an earlier stage may have left a recorded failure).
  dc run --rm --no-deps -T --entrypoint ge-offsite -e OFFSITE_TARGET= db-backup >/dev/null
  t0=$(dc exec -T db-backup date -u +%s | tr -d '\r')
  receiver_up
  hook="-e ALERT_WEBHOOK_URL=$HOOK"

  reset_state
  watch 0 $hook >/dev/null
  expect_count 0 "healthy first run"
  alert_state | grep -q '^state=ok$' || fail "healthy first run: state is not ok"
  [ "$(dc exec -T db-backup stat -c %a /backup/.alert-state | tr -d '\r')" = 644 ] || fail "alert state is not world-readable (mode 644)"
  ok "healthy first run sends nothing"

  watch 40 $hook >"$tmp/watch.out"
  expect_count 1 "first failure"
  [ "$(last_state)" = dump_stale ] || fail "first failure: state '$(last_state)', expected dump_stale"
  received | grep -q '"text":"Go Electric' || fail "first failure: payload has no text"
  received | grep -q '"since":"' || fail "first failure: payload has no since"
  received | grep -q '"host":"' || fail "first failure: payload has no host"
  ok "first failure sends one message"

  watch 41 $hook >/dev/null
  expect_count 1 "no repeat"
  ok "no repeat within 24 hours"

  watch 65 $hook >/dev/null
  expect_count 2 "reminder"
  ok "reminder after 24 hours"

  dc exec -T db-backup ge-backup >/dev/null
  watch 0 $hook >/dev/null
  expect_count 3 "recovery"
  [ "$(last_state)" = recovered ] || fail "recovery: last message is '$(last_state)'"
  received | grep -q 'recovered' || fail "recovery: text does not say recovered"
  watch 0 $hook >/dev/null
  expect_count 3 "recovery once"
  ok "recovery sends exactly one message"

  reset_state
  before=$(count)
  watch 40 -e ALERT_WEBHOOK_URL= >/dev/null
  expect_count "$before" "disabled"
  alert_state | grep -q '^state=dump_stale$' || fail "disabled: state was not recorded"
  ok "disabled URL sends nothing but still records the state"

  reset_state
  before=$(count)
  docker stop "$RECEIVER" >/dev/null
  watch 40 $hook >"$tmp/watch.out" || true
  alert_state | grep -q '^sentState=$' || fail "receiver down: delivery was recorded as sent"
  docker start "$RECEIVER" >/dev/null
  sleep 2
  watch 41 $hook >/dev/null
  alert_state | grep -q '^sentState=dump_stale$' || fail "receiver back: delivery was not retried"
  expect_count $((before + 1)) "receiver back"
  watch 42 $hook >/dev/null
  expect_count $((before + 1)) "receiver back, no repeat"
  ok "failed delivery retries on the next run, then sends once"

  dc exec -T db-backup ge-backup >/dev/null
  dc exec -T db-backup sh -c 'mv /backup/.status.json /backup/.status.json.keep; echo "{bad" > /backup/.status.json'
  reset_state
  watch 0 $hook >"$tmp/watch.out"
  dc exec -T db-backup mv /backup/.status.json.keep /backup/.status.json
  [ "$(count)" = "$((before + 1))" ] || fail "unreadable status file sent a message"
  dc exec -T db-backup test ! -e /backup/.alert-state || fail "unreadable status file wrote a state"
  ok "unreadable status file: no message, state untouched"

  # The webhook URL must not leak into output or container logs.
  if cat "$tmp/watch.out" | grep -q 'secret-token-4711' || dc logs db-backup 2>&1 | grep -q 'secret-token-4711'; then
    fail "the webhook URL leaked into an output or a log"
  fi
  ok "webhook URL never appears in output or logs"
}

stage=${1:-all}
case "$stage" in
  status) stage_status ;;
  alerts) stage_alerts ;;
  all) stage_status; stage_alerts ;;
  *) fail "unknown stage '$stage' (status|alerts|all)" ;;
esac
echo "all checks passed"
