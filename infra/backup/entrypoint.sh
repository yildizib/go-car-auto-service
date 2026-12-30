#!/bin/sh
# Installs the cron entries and runs busybox crond in the foreground.
# crond does not pass the container environment to jobs, so it is written to a root-only file.
set -eu
mkdir -p /etc/goelectric
umask 077
export -p | grep -E '^export (PG(HOST|USER|DATABASE|PASSWORD)|BACKUP_(DIR|RETENTION_DAYS)|MEDIA_DIR|PGDATA_DIR|OFFSITE_[A-Z_]+)=' > /etc/goelectric/backup.env
{
  echo "$BACKUP_SCHEDULE /usr/local/bin/ge-backup >> /proc/1/fd/1 2>&1"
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
exec crond -f -l 6
