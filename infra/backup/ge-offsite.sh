#!/bin/sh
# Encrypted off-site copy: the newest database dump and the media tree are encrypted with age
# (public key only on this host) and copied to a second place: a directory ("path") or a
# remote host over SSH ("ssh"). Exits non-zero on any failure; success writes /backup/.offsite-last-ok.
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
media_name="media-$day.tar.age"

age -r "$OFFSITE_AGE_RECIPIENT" -o "$work/$dump_name" "$dump" || die "encrypting the dump failed"
tar -C "$MEDIA_DIR" -cf - . | age -r "$OFFSITE_AGE_RECIPIENT" -o "$work/$media_name" || die "encrypting the media archive failed"
for f in "$dump_name" "$media_name"; do [ -s "$work/$f" ] || die "$f is empty"; done

if [ "$OFFSITE_TARGET" = ssh ]; then
  cp /etc/goelectric/ssh/id "$work/id"
  chmod 600 "$work/id"
  ssh_cmd="ssh -p $SSH_PORT -i $work/id -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/etc/goelectric/ssh/known_hosts"
  remote="$OFFSITE_SSH_USER@$OFFSITE_SSH_HOST"
  rsh() { $ssh_cmd "$remote" "$@"; }

  rsh "mkdir -p '$OFFSITE_PATH'" || die "cannot reach $remote"
  for f in "$dump_name" "$media_name"; do
    rsync -e "$ssh_cmd" -q "$work/$f" "$remote:$OFFSITE_PATH/.$f.partial" || die "transfer of $f failed"
    want=$(sha256sum "$work/$f" | cut -d' ' -f1)
    got=$(rsh "sha256sum '$OFFSITE_PATH/.$f.partial'" | cut -d' ' -f1) || die "cannot verify $f"
    [ "$want" = "$got" ] || die "checksum mismatch for $f (partial file left unrenamed)"
    rsh "mv -f '$OFFSITE_PATH/.$f.partial' '$OFFSITE_PATH/$f'" || die "cannot finalize $f"
  done
  rsh "find '$OFFSITE_PATH' -maxdepth 1 \( -name '????-??-??.sql.gz.age' -o -name 'media-????-??-??.tar.age' \) -mtime +$RETENTION -delete" || die "pruning failed"
else
  mkdir -p "$OFFSITE_PATH" || die "cannot create $OFFSITE_PATH"
  for f in "$dump_name" "$media_name"; do
    cp "$work/$f" "$OFFSITE_PATH/.$f.partial" || die "copy of $f failed (partial file left unrenamed)"
    want=$(sha256sum "$work/$f" | cut -d' ' -f1)
    got=$(sha256sum "$OFFSITE_PATH/.$f.partial" | cut -d' ' -f1)
    [ "$want" = "$got" ] || die "checksum mismatch for $f (partial file left unrenamed)"
    mv -f "$OFFSITE_PATH/.$f.partial" "$OFFSITE_PATH/$f"
  done
  find "$OFFSITE_PATH" -maxdepth 1 \( -name '????-??-??.sql.gz.age' -o -name 'media-????-??-??.tar.age' \) -mtime +"$RETENTION" -print -delete
fi

date -u +%FT%TZ > "$BACKUP_DIR/.offsite-last-ok"
ge_status_update offsite enabled=true "lastOkAt=$(date -u +%FT%TZ)" lastError=null
ge_status_disk
log "ok: $dump_name and $media_name -> $OFFSITE_TARGET"
