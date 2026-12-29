#!/bin/sh
# Verifies the db-backup service: cron entry, a gzip'd dump named YYYY-MM-DD.sql.gz on the
# backup mount, retention pruning, and that the dump restores into an empty database.
set -eu
cd "$(dirname "$0")/.."
dc() { docker compose "$@"; }
fail() { echo "✗ $*" >&2; exit 1; }

dc exec -T db-backup crontab -l | grep -q 'ge-backup' || fail "no ge-backup cron entry"

today=$(dc exec -T db-backup date -u +%F | tr -d '\r')
# Plant an expired dump to prove retention pruning.
dc exec -T db-backup sh -c 'touch -d "2000-01-01 00:00:00" "$BACKUP_DIR/2000-01-01.sql.gz"'
dc exec -T db-backup ge-backup

dc exec -T db-backup test -s "/backup/$today.sql.gz" || fail "missing /backup/$today.sql.gz"
dc exec -T db-backup gzip -t "/backup/$today.sql.gz" || fail "dump is not valid gzip"
if dc exec -T db-backup test -e /backup/2000-01-01.sql.gz; then fail "expired dump was not pruned"; fi

backup_path=${BACKUP_PATH:-$(grep -E '^BACKUP_PATH=' .env | cut -d= -f2-)}
[ -s "${backup_path:-./.data/backup}/$today.sql.gz" ] || fail "dump not visible on host at ${backup_path:-./.data/backup}"

dc exec -T postgres sh -c 'dropdb -U postgres --if-exists ge_restore_check && createdb -U postgres ge_restore_check'
dc exec -T db-backup sh -c "gunzip -c /backup/$today.sql.gz" | dc exec -T postgres psql -q -v ON_ERROR_STOP=1 -U postgres -d ge_restore_check >/dev/null
n=$(dc exec -T postgres psql -tA -U postgres -d ge_restore_check -c "select count(*) from drizzle.__drizzle_migrations" | tr -d '\r')
dc exec -T postgres dropdb -U postgres ge_restore_check
[ "${n:-0}" -ge 1 ] || fail "restored dump has no migrations"

echo "backup: all checks passed ($today.sql.gz, restore ok, retention ok)"
