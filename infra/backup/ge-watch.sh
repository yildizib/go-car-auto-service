#!/bin/sh
# Hourly watcher: turns /backup/.status.json into one alert state, records it in
# /backup/.alert-state (the System page reads that file) and posts a webhook when it matters.
#
# States, first match wins: dump_failed, dump_stale, offsite_failed, offsite_stale, disk_low, ok.
# A webhook is sent when the state changes, again every 24 hours while it stays bad, and once as
# "recovered" when it returns to ok. A failed delivery is not recorded, so the next run retries.
# The webhook URL is a secret: it is never logged and never put on a command line.
set -eu

# Values the caller set explicitly (tests, manual runs) win over the stored cron environment.
preset=$(export -p | grep -E '^export ALERT_' || true)
[ -f /etc/goelectric/backup.env ] && . /etc/goelectric/backup.env
eval "$preset"

BACKUP_DIR=${BACKUP_DIR:-/backup}
STATUS="$BACKUP_DIR/.status.json"
STATE="$BACKUP_DIR/.alert-state"
STALE_H=${ALERT_STALE_HOURS:-30}
OFFSITE_STALE_H=$((STALE_H + 6))
DISK_MIN=${ALERT_DISK_MIN_BYTES:-5368709120}
REMIND_S=$((24 * 3600))

log() { echo "$(date -u +%FT%TZ) alerts: $*"; }
now=${ALERT_NOW:-$(date -u +%s)}
iso() { jq -rn --argjson e "$1" '$e | todate'; }
epoch() { jq -rn --arg t "$1" '$t | fromdateiso8601'; }
stored() { sed -n "s/^$1=//p" "$STATE" 2>/dev/null | head -n 1; }

if ! jq -e . "$STATUS" >/dev/null 2>&1; then
  log "status file missing or unreadable; state left unchanged"
  exit 0
fi

state=$(jq -r --argjson now "$now" --argjson dh "$STALE_H" --argjson oh "$OFFSITE_STALE_H" --argjson min "$DISK_MIN" '
  def age_h($t): if $t == null then null else ($now - ($t | fromdateiso8601)) / 3600 end;
  def low($k): (.disk[$k + "TotalBytes"] // 0) as $t | (.disk[$k + "FreeBytes"] // 0) as $f
    | $t > 0 and $f < ([$t / 10, $min] | max);
  age_h(.dump.lastOkAt) as $da
  | age_h(.offsite.lastOkAt) as $oa
  | if .dump.lastError != null then "dump_failed"
    elif $da == null or $da > $dh then "dump_stale"
    elif .offsite.enabled == true and .offsite.lastError != null then "offsite_failed"
    elif .offsite.enabled == true and $oa != null and $oa > $oh then "offsite_stale"
    elif low("backup") or low("media") or low("data") then "disk_low"
    else "ok" end' "$STATUS")

prev=$(stored state)
since=$(stored since)
sent_state=$(stored sentState)
sent_at=$(stored sentAt)
if [ "$state" != "$prev" ] || [ -z "$since" ]; then since=$(iso "$now"); fi

send() { # send <state-for-payload> <text>
  [ -n "${ALERT_WEBHOOK_URL:-}" ] || return 0
  body=$(jq -cn --arg text "$2" --arg state "$1" --arg since "$since" --arg host "$(hostname)" \
    '{text: $text, state: $state, since: $since, host: $host}')
  # The URL goes through a config on stdin so it never appears in a process listing or a log.
  if printf 'url = "%s"\n' "$ALERT_WEBHOOK_URL" |
    curl -sS --fail --max-time 10 -K - -H 'Content-Type: application/json' -d "$body" >/dev/null 2>&1; then
    return 0
  fi
  log "webhook delivery failed; will retry on the next run"
  return 1
}

if [ -z "${ALERT_WEBHOOK_URL:-}" ]; then
  # Alerts are off: keep the bookkeeping quiet so enabling them later does not send a stale message.
  sent_state=$state
  sent_at=$(iso "$now")
elif [ "$state" != ok ]; then
  due=
  if [ "$sent_state" != "$state" ]; then
    due="Go Electric backup alert: $state since $since"
  elif [ $((now - $(epoch "${sent_at:-1970-01-01T00:00:00Z}"))) -ge "$REMIND_S" ]; then
    due="Go Electric backup alert (reminder): still $state since $since"
  fi
  if [ -n "$due" ] && send "$state" "$due"; then
    sent_state=$state
    sent_at=$(iso "$now")
  fi
elif [ -n "$sent_state" ] && [ "$sent_state" != ok ]; then
  if send recovered "Go Electric backup recovered: back to ok (was $sent_state)"; then
    sent_state=ok
    sent_at=$(iso "$now")
  fi
fi

umask 077
printf 'state=%s\nsince=%s\nsentState=%s\nsentAt=%s\n' "$state" "$since" "$sent_state" "$sent_at" > "$STATE.partial"
chmod 644 "$STATE.partial"
mv -f "$STATE.partial" "$STATE"
log "state $state"
