#!/bin/sh
# Daily logical backup: pg_dump | gzip -> $BACKUP_DIR/YYYY-MM-DD.sql.gz (UTC date).
# Re-running on the same day replaces that day's file atomically. Old dumps are pruned.
set -eu
# Without pipefail a failing pg_dump would still leave a valid (empty) gzip file.
set -o pipefail
[ -f /etc/goelectric/backup.env ] && . /etc/goelectric/backup.env
. /usr/local/lib/ge-status.sh
trap 'rc=$?; [ "$rc" -eq 0 ] || { ge_status_update dump "lastError=pg_dump or gzip failed (exit $rc)"; ge_status_disk; }' EXIT

day=$(date -u +%F)
target="$BACKUP_DIR/$day.sql.gz"
tmp="$BACKUP_DIR/.$day.sql.gz.partial"

umask 077
pg_dump -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE" | gzip -9 > "$tmp"
gzip -t "$tmp"
mv -f "$tmp" "$target"

find "$BACKUP_DIR" -maxdepth 1 -name '????-??-??.sql.gz' -mtime +"$BACKUP_RETENTION_DAYS" -print -delete
ge_status_update dump "lastOkAt=$(date -u +%FT%TZ)" "lastFile=$day.sql.gz" "bytes=$(wc -c < "$target")" lastError=null
ge_status_disk
echo "$(date -u +%FT%TZ) backup ok: $target ($(wc -c < "$target") bytes)"
