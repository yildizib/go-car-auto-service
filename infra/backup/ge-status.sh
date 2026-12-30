# Sourced helper (not executed): maintains /backup/.status.json, the single status file the
# alert job and the platform System page read. Holds timestamps, a file name, byte counts and
# short error messages only: no paths, no secrets.

STATUS_FILE="${BACKUP_DIR:-/backup}/.status.json"

# ge_status_update <section> <key=value>...
# Merges the keys into <section> and refreshes generatedAt. Values that parse as JSON
# (numbers, true, false, null) are stored as such, anything else as a string.
# The file is replaced atomically (write a .partial file, then rename).
ge_status_update() {
  section=$1
  shift
  base="$STATUS_FILE"
  if ! { [ -s "$base" ] && jq -e . "$base" >/dev/null 2>&1; }; then
    base="$STATUS_FILE.base"
    echo '{}' > "$base"
  fi
  patch='{}'
  for kv in "$@"; do
    patch=$(printf '%s' "$patch" | jq -c --arg k "${kv%%=*}" --arg v "${kv#*=}" '. + {($k): (try ($v | fromjson) catch $v)}')
  done
  jq --arg s "$section" --argjson p "$patch" --arg now "$(date -u +%FT%TZ)" \
    '.[$s] = ((.[$s] // {}) + $p) | .generatedAt = $now' "$base" > "$STATUS_FILE.partial"
  # No secrets in here, and the api (another user) reads it through a read-only mount.
  chmod 644 "$STATUS_FILE.partial"
  mv -f "$STATUS_FILE.partial" "$STATUS_FILE"
  rm -f "$STATUS_FILE.base"
}

# ge_status_disk: records free and total bytes of the backup, media and Postgres data disks
# (0 for a directory that is not mounted).
ge_status_disk() {
  args=
  for pair in "backup:${BACKUP_DIR:-/backup}" "media:${MEDIA_DIR:-/media}" "data:${PGDATA_DIR:-/pgdata}"; do
    name=${pair%%:*}
    dir=${pair#*:}
    set -- $(df -Pk "$dir" 2>/dev/null | tail -n 1 | awk '{print $2, $4}')
    total=$(( ${1:-0} * 1024 ))
    free=$(( ${2:-0} * 1024 ))
    args="$args ${name}FreeBytes=$free ${name}TotalBytes=$total"
  done
  # shellcheck disable=SC2086
  ge_status_update disk $args
}
