#!/bin/sh
# Installs the cron entry and runs busybox crond in the foreground.
# crond does not pass the container environment to jobs, so it is written to a root-only file.
set -eu
mkdir -p /etc/goelectric
umask 077
export -p | grep -E '^export (PG(HOST|USER|DATABASE|PASSWORD)|BACKUP_(DIR|RETENTION_DAYS))=' > /etc/goelectric/backup.env
echo "$BACKUP_SCHEDULE /usr/local/bin/ge-backup >> /proc/1/fd/1 2>&1" | crontab -
echo "db-backup: schedule '$BACKUP_SCHEDULE' (UTC) -> $BACKUP_DIR, keep $BACKUP_RETENTION_DAYS days"
exec crond -f -l 6
