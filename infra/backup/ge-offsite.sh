#!/bin/sh
# Encrypted off-site copy of the newest database dump and the media tree, encrypted with age
# (public key only on this host) and copied to a second place: a directory ("path") or a remote
# host over SSH ("ssh"). Exits non-zero on any failure; success writes /backup/.offsite-last-ok.
#
# Destination layout:
#   YYYY-MM-DD.sql.gz.age            the dump
#   objects/<sha256>.age             one encrypted media file, named by the SHA-256 of its plaintext;
#                                    uploaded only when missing, so a nightly run sends new files only
#   media-YYYY-MM-DD.manifest.age    encrypted list "sha256<TAB>size<TAB>mode<TAB>path" of the whole tree
# Objects go up first and the manifest last, so a manifest never points at a missing object.
# Only the public key is on this host, so old manifests cannot be read here: the hashes of each
# day are kept in plaintext in $BACKUP_DIR/.offsite-index/ and drive the cleanup of unused objects.
# Older media-YYYY-MM-DD.tar.age copies are still pruned by age and still restorable.
set -eu
[ -f /etc/goelectric/backup.env ] && . /etc/goelectric/backup.env

. /usr/local/lib/ge-status.sh

log() { echo "$(date -u +%FT%TZ) off-site: $*"; }
die() {
  log "FAILED: $*" >&2
  ge_status_update offsite enabled=true "lastError=$(printf '%s' "$*" | sed 's#/[^ ]*#<path>#g')" || true
  ge_status_disk || true
  exit 1
}

if [ -z "${OFFSITE_TARGET:-}" ]; then
  log "off-site backup disabled (OFFSITE_TARGET is not set)"
  ge_status_update offsite enabled=false lastError=null
  exit 0
fi

BACKUP_DIR=${BACKUP_DIR:-/backup}
MEDIA_DIR=${MEDIA_DIR:-/media}
RETENTION=${OFFSITE_RETENTION_DAYS:-30}
SSH_PORT=${OFFSITE_SSH_PORT:-22}

case "${OFFSITE_AGE_RECIPIENT:-}" in age1*) ;; *) die "OFFSITE_AGE_RECIPIENT must be an age1... public key" ;; esac
[ -n "${OFFSITE_PATH:-}" ] || die "OFFSITE_PATH is not set"
case "$OFFSITE_TARGET" in
  path) ;;
  ssh)
    [ -n "${OFFSITE_SSH_HOST:-}" ] || die "OFFSITE_SSH_HOST is not set"
    [ -n "${OFFSITE_SSH_USER:-}" ] || die "OFFSITE_SSH_USER is not set"
    [ -s /etc/goelectric/ssh/id ] || die "no SSH key mounted (OFFSITE_SSH_KEY_PATH)"
    [ -s /etc/goelectric/ssh/known_hosts ] || die "no known_hosts mounted (OFFSITE_SSH_KNOWN_HOSTS_PATH)"
    ;;
  *) die "OFFSITE_TARGET must be 'path' or 'ssh'" ;;
esac
[ -d "$MEDIA_DIR" ] || die "media directory $MEDIA_DIR is not mounted"

dump=$(find "$BACKUP_DIR" -maxdepth 1 -name '????-??-??.sql.gz' | sort | tail -n 1)
[ -n "$dump" ] || die "no database dump found in $BACKUP_DIR"
day=$(basename "$dump" .sql.gz)

umask 077
work=$(mktemp -d)
trap 'rm -r "$work"' EXIT
dump_name="$day.sql.gz.age"
manifest_name="media-$day.manifest.age"
nl='
'
tab=$(printf '\t')

# --- transport: the same four primitives for both targets ---------------------------------------
if [ "$OFFSITE_TARGET" = ssh ]; then
  cp /etc/goelectric/ssh/id "$work/id"
  chmod 600 "$work/id"
  ssh_cmd="ssh -p $SSH_PORT -i $work/id -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/etc/goelectric/ssh/known_hosts"
  remote="$OFFSITE_SSH_USER@$OFFSITE_SSH_HOST"
  # ssh and rsync read stdin, which would swallow the loops below: give them /dev/null.
  rsh() { $ssh_cmd "$remote" "$@" < /dev/null; }
  t_prepare() { rsh "mkdir -p '$OFFSITE_PATH/objects'" || die "cannot reach $remote"; }
  t_list() { rsh "ls '$OFFSITE_PATH/$1'"; }
  # t_put <local file> <name relative to the destination>: partial name, verify, then rename.
  t_put() {
    dir=$(dirname "$2")
    base=$(basename "$2")
    rsync -e "$ssh_cmd" -q "$1" "$remote:$OFFSITE_PATH/$dir/.$base.partial" < /dev/null || die "transfer of $2 failed"
    want=$(sha256sum "$1" | cut -d' ' -f1)
    got=$(rsh "sha256sum '$OFFSITE_PATH/$dir/.$base.partial'" | cut -d' ' -f1) || die "cannot verify $2"
    [ "$want" = "$got" ] || die "checksum mismatch for $2 (partial file left unrenamed)"
    rsh "mv -f '$OFFSITE_PATH/$dir/.$base.partial' '$OFFSITE_PATH/$2'" || die "cannot finalize $2"
  }
  t_delete() { rsh "cd '$OFFSITE_PATH' && rm -f -- $*" || die "pruning failed"; }
  t_expire() { rsh "find '$OFFSITE_PATH' -maxdepth 1 \( -name '????-??-??.sql.gz.age' -o -name 'media-????-??-??.tar.age' -o -name 'media-????-??-??.manifest.age' \) -mtime +$RETENTION -print -delete" || die "pruning failed"; }
else
  t_prepare() { mkdir -p "$OFFSITE_PATH/objects" || die "cannot create $OFFSITE_PATH"; }
  t_list() { ls "$OFFSITE_PATH/$1"; }
  t_put() {
    dir=$(dirname "$2")
    base=$(basename "$2")
    cp "$1" "$OFFSITE_PATH/$dir/.$base.partial" || die "copy of $2 failed (partial file left unrenamed)"
    want=$(sha256sum "$1" | cut -d' ' -f1)
    got=$(sha256sum "$OFFSITE_PATH/$dir/.$base.partial" | cut -d' ' -f1)
    [ "$want" = "$got" ] || die "checksum mismatch for $2 (partial file left unrenamed)"
    mv -f "$OFFSITE_PATH/$dir/.$base.partial" "$OFFSITE_PATH/$2"
  }
  t_delete() { (cd "$OFFSITE_PATH" && rm -f -- "$@") || die "pruning failed"; }
  t_expire() { find "$OFFSITE_PATH" -maxdepth 1 \( -name '????-??-??.sql.gz.age' -o -name 'media-????-??-??.tar.age' -o -name 'media-????-??-??.manifest.age' \) -mtime +"$RETENTION" -print -delete; }
fi

t_prepare

# --- dump ---------------------------------------------------------------------------------------
age -r "$OFFSITE_AGE_RECIPIENT" -o "$work/$dump_name" "$dump" || die "encrypting the dump failed"
[ -s "$work/$dump_name" ] || die "$dump_name is empty"
t_put "$work/$dump_name" "$dump_name"

# --- media: hash every file, upload the objects that are missing, then the manifest --------------
bad=$(cd "$MEDIA_DIR" && find . -type f \( -name "*$nl*" -o -name "*$tab*" \) | head -n 1)
[ -z "$bad" ] || die "a media file name contains a newline or a tab, which the manifest cannot hold"

: > "$work/manifest"
(cd "$MEDIA_DIR" && find . -type f | sort) > "$work/files"
while IFS= read -r rel; do
  path=${rel#./}
  f="$MEDIA_DIR/$path"
  sha=$(sha256sum "$f" | cut -d' ' -f1)
  printf '%s\t%s\t%s\t%s\n' "$sha" "$(wc -c < "$f" | tr -d ' ')" "$(stat -c %a "$f")" "$path" >> "$work/manifest"
done < "$work/files"
files=$(wc -l < "$work/manifest" | tr -d ' ')

t_list objects 2>/dev/null | sort > "$work/have" || : > "$work/have"
cut -f1 "$work/manifest" | sort -u > "$work/shas"
new=0
mkdir -p "$work/obj"
while IFS= read -r sha; do
  grep -qx "$sha.age" "$work/have" && continue
  src=$(grep -m1 "^$sha$tab" "$work/manifest" | cut -f4)
  age -r "$OFFSITE_AGE_RECIPIENT" -o "$work/obj/$sha.age" "$MEDIA_DIR/$src" || die "encrypting a media file failed"
  [ "$(sha256sum "$MEDIA_DIR/$src" | cut -d' ' -f1)" = "$sha" ] || die "a media file changed while it was being copied; the next run will pick it up"
  t_put "$work/obj/$sha.age" "objects/$sha.age"
  rm -f "$work/obj/$sha.age"
  new=$((new + 1))
done < "$work/shas"

age -r "$OFFSITE_AGE_RECIPIENT" -o "$work/$manifest_name" "$work/manifest" || die "encrypting the manifest failed"
[ -s "$work/$manifest_name" ] || die "$manifest_name is empty"
t_put "$work/$manifest_name" "$manifest_name"
index="$BACKUP_DIR/.offsite-index"
mkdir -p "$index"
cp "$work/shas" "$index/$day.shas"
log "media: $files files, $new new objects"

# --- retention: expired files first, then objects no kept manifest uses --------------------------
t_expire || die "pruning failed"
t_list . | sed -n 's/^media-\([0-9-]*\)\.manifest\.age$/\1/p' | sort > "$work/kept"
for f in "$index"/*.shas; do
  [ -e "$f" ] || continue
  d=$(basename "$f" .shas)
  grep -qx "$d" "$work/kept" || rm -f "$f"
done
gc=1
: > "$work/referenced"
while IFS= read -r d; do
  if [ -f "$index/$d.shas" ]; then cat "$index/$d.shas" >> "$work/referenced"; else gc=0; fi
done < "$work/kept"
if [ "$gc" = 1 ]; then
  sort -u "$work/referenced" | sed 's/$/.age/' > "$work/referenced.sorted"
  t_list objects | sort | comm -23 - "$work/referenced.sorted" > "$work/unused"
  if [ -s "$work/unused" ]; then
    # shellcheck disable=SC2046
    t_delete $(sed 's#^#objects/#' "$work/unused")
  fi
else
  log "a kept manifest has no local hash index; unused objects are left in place"
fi

date -u +%FT%TZ > "$BACKUP_DIR/.offsite-last-ok"
ge_status_update offsite enabled=true "lastOkAt=$(date -u +%FT%TZ)" lastError=null
ge_status_disk
log "ok: $dump_name and $manifest_name -> $OFFSITE_TARGET"
