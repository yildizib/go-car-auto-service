#!/bin/sh
# Decrypts an off-site backup of one day into a directory of your choice. It never touches live data:
#   <into>/YYYY-MM-DD.sql.gz   the database dump (load it with psql, see docs/RUNBOOK.md)
#   <into>/media/              the media tree
# Usage: scripts/restore-offsite.sh YYYY-MM-DD --source <dir> --identity <file> --into <dir>
#   --source    the off-site directory: YYYY-MM-DD.sql.gz.age, media-YYYY-MM-DD.manifest.age and
#               objects/ (older copies hold media-YYYY-MM-DD.tar.age instead; both restore)
#               (the off-site path, or a copy fetched from the SSH host)
#   --identity  the age private key file (kept off the server)
#   --into      empty or new directory outside the live data paths
set -eu
cd "$(dirname "$0")/.."

fail() { echo "✗ $*" >&2; exit 1; }
usage() { fail "usage: $0 YYYY-MM-DD --source <dir> --identity <file> --into <dir>"; }

[ $# -ge 1 ] || usage
day=$1
shift
printf '%s' "$day" | grep -Eq '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' || fail "date must look like 2026-12-29"

source_dir=
identity=
into=
while [ $# -gt 0 ]; do
  case "$1" in
    --source) source_dir=${2:-}; shift 2 ;;
    --identity) identity=${2:-}; shift 2 ;;
    --into) into=${2:-}; shift 2 ;;
    *) usage ;;
  esac
done
[ -n "$source_dir" ] && [ -n "$identity" ] && [ -n "$into" ] || usage

[ -d "$source_dir" ] || fail "source $source_dir is not a directory"
[ -f "$identity" ] || fail "identity file $identity not found"
abs_dir() { (cd "$1" && pwd -P); }
source_dir=$(abs_dir "$source_dir")
# Resolve --into without creating it until the live-path check has passed.
into_created=
if [ ! -d "$into" ]; then
  mkdir -p "$into"
  into_created=1
fi
into=$(abs_dir "$into")
refuse() {
  [ -z "$into_created" ] || rmdir "$into" 2>/dev/null || true
  fail "$1"
}
identity="$(abs_dir "$(dirname "$identity")")/$(basename "$identity")"

# Refuse to write into (or over) the live data paths.
env_value() {
  v=$(printenv "$1" 2>/dev/null || true)
  [ -n "$v" ] || v=$(grep -E "^$1=" .env 2>/dev/null | cut -d= -f2- || true)
  echo "${v:-$2}"
}
for pair in PGDATA_PATH:./.data/postgres MEDIA_PATH:./.data/media BACKUP_PATH:./.data/backup; do
  live=$(env_value "${pair%%:*}" "${pair#*:}")
  [ -d "$live" ] || continue
  live=$(abs_dir "$live")
  case "$into/" in "$live"/*) refuse "--into $into is inside the live data path $live" ;; esac
  case "$live/" in "$into"/*) refuse "--into $into contains the live data path $live" ;; esac
done

docker compose run --rm --no-deps -T --entrypoint sh \
  -v "$source_dir:/src:ro" -v "$identity:/identity:ro" -v "$into:/out" \
  -e DAY="$day" -e HOST_UID="$(id -u)" -e HOST_GID="$(id -g)" \
  db-backup -c '
    set -eu
    [ -f "/src/$DAY.sql.gz.age" ] || { echo "missing $DAY.sql.gz.age in the source" >&2; exit 1; }
    age -d -i /identity -o "/out/$DAY.sql.gz" "/src/$DAY.sql.gz.age"
    mkdir -p /out/media
    if [ -f "/src/media-$DAY.manifest.age" ]; then
      age -d -i /identity -o /tmp/manifest "/src/media-$DAY.manifest.age"
      tab=$(printf "\t")
      while IFS="$tab" read -r sha size mode path; do
        case "/$path/" in */../*|//*) echo "unsafe path in the manifest: $path" >&2; exit 1 ;; esac
        [ -f "/src/objects/$sha.age" ] || { echo "missing object $sha for $path" >&2; exit 1; }
        mkdir -p "$(dirname "/out/media/$path")"
        age -d -i /identity -o "/out/media/$path" "/src/objects/$sha.age"
        [ "$(sha256sum "/out/media/$path" | cut -d" " -f1)" = "$sha" ] || { echo "checksum mismatch for $path" >&2; exit 1; }
        chmod "$mode" "/out/media/$path"
      done < /tmp/manifest
    elif [ -f "/src/media-$DAY.tar.age" ]; then
      age -d -i /identity -o /tmp/media.tar "/src/media-$DAY.tar.age"
      tar -C /out/media -xf /tmp/media.tar
    else
      echo "missing media-$DAY.manifest.age (or media-$DAY.tar.age) in the source" >&2
      exit 1
    fi
    chown -R "$HOST_UID:$HOST_GID" /out
  ' || fail "restore failed (wrong identity or damaged files?)"

echo "✓ restored $day into $into ($day.sql.gz and media/)"
