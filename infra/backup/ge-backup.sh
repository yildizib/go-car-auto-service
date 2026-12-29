#!/bin/sh
# Daily logical backup: pg_dump | gzip -> $BACKUP_DIR/YYYY-MM-DD.sql.gz (UTC date).
# Re-running on the same day replaces that day's file atomically. Old dumps are pruned.
set -eu
[ -f /etc/goelectric/backup.env ] && . /etc/goelectric/backup.env

day=$(date -u +%F)
target="$BACKUP_DIR/$day.sql.gz"
tmp="$BACKUP_DIR/.$day.sql.gz.partial"

umask 077
pg_dump -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE" | gzip -9 > "$tmp"
gzip -t "$tmp"
mv -f "$tmp" "$target"

find "$BACKUP_DIR" -maxdepth 1 -name '????-??-??.sql.gz' -mtime +"$BACKUP_RETENTION_DAYS" -print -delete
echo "$(date -u +%FT%TZ) backup ok: $target ($(wc -c < "$target") bytes)"
