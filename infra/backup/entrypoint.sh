#!/bin/sh
# Installs the cron entries and runs busybox crond in the foreground.
# crond does not pass the container environment to jobs, so it is written to a root-only file.
set -eu
mkdir -p /etc/goelectric
umask 077
export -p | grep -E '^export (PG(HOST|USER|DATABASE|PASSWORD)|BACKUP_(DIR|RETENTION_DAYS)|MEDIA_DIR|PGDATA_DIR|ALERT_[A-Z_]+|OFFSITE_[A-Z_]+)=' > /etc/goelectric/backup.env
{
  echo "$BACKUP_SCHEDULE /usr/local/bin/ge-backup >> /proc/1/fd/1 2>&1"
  echo "0 * * * * /usr/local/bin/ge-watch >> /proc/1/fd/1 2>&1"
  if [ -n "${OFFSITE_TARGET:-}" ]; then
    echo "${OFFSITE_SCHEDULE:-30 3 * * *} /usr/local/bin/ge-offsite >> /proc/1/fd/1 2>&1"
  fi
} | crontab -
echo "db-backup: schedule '$BACKUP_SCHEDULE' (UTC) -> $BACKUP_DIR, keep $BACKUP_RETENTION_DAYS days"
if [ -n "${OFFSITE_TARGET:-}" ]; then
  echo "db-backup: off-site '$OFFSITE_TARGET' schedule '${OFFSITE_SCHEDULE:-30 3 * * *}' (UTC)"
else
  echo "db-backup: off-site disabled"
fi
if [ -n "${ALERT_WEBHOOK_URL:-}" ]; then
  echo "db-backup: alerts: webhook enabled, checked hourly (dump stale after ${ALERT_STALE_HOURS:-30} h)"
else
  echo "db-backup: alerts: disabled (ALERT_WEBHOOK_URL is not set); state is still recorded"
fi
exec crond -f -l 6
