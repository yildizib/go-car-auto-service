#!/bin/sh
# Verifies the encrypted off-site backup job against the running stack, for both target kinds:
# a path (second disk) and SSH (a throwaway sshd container). Uses throwaway age keys.
# Usage: scripts/check-offsite.sh [disabled|path|ssh]   (default: all stages)
set -eu
cd "$(dirname "$0")/.."
dc() { docker compose "$@"; }
dcs() { docker compose -f compose.yaml -f infra/backup/test/sshd.compose.yaml "$@"; }
fail() { echo "✗ $*" >&2; exit 1; }
ok() { echo "✓ $*"; }

tmp=$(mktemp -d)
cleanup() {
  dcs stop offsite-sshd >/dev/null 2>&1 || true
  dcs rm -f offsite-sshd >/dev/null 2>&1 || true
  dc run --rm --no-deps -T --entrypoint sh -v "$tmp:/x" db-backup -c 'rm -rf /x/* /x/.[!.]*' >/dev/null 2>&1 || true
  rm -rf "$tmp" 2>/dev/null || true
}
trap cleanup EXIT

stage_disabled() {
  out=$(dc run --rm --no-deps -T --entrypoint ge-offsite -e OFFSITE_TARGET= db-backup 2>&1) || fail "disabled job exited non-zero: $out"
  echo "$out" | grep -q "off-site backup disabled" || fail "disabled job did not say so: $out"
  state=starting
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do
    state=$(dc ps --format '{{.Health}}' db-backup | tr -d '\r')
    [ "$state" = starting ] || break
    sleep 5
  done
  [ "$state" = healthy ] || fail "db-backup is $state with the job disabled"
  ok "disabled: exits 0, says so, container healthy"
}

# --- shared setup -------------------------------------------------------------------------------
setup() {
  [ -f "$tmp/identity.txt" ] && return 0
  dc exec -T db-backup ge-backup >/dev/null
  day=$(dc exec -T db-backup date -u +%F | tr -d '\r')
  dc run --rm --no-deps -T --entrypoint age-keygen db-backup 2>/dev/null > "$tmp/identity.txt"
  pub=$(grep 'public key:' "$tmp/identity.txt" | sed 's/.*: *//')
  dc run --rm --no-deps -T --entrypoint age-keygen db-backup 2>/dev/null > "$tmp/other-identity.txt"
  [ -n "$pub" ] || fail "could not generate an age key"
  mkdir -p "$tmp/empty" "$tmp/ro"
  plant_media
}

# plant_media: the two files every stage expects in the media tree (a space and a unicode name).
plant_media() {
  rm -rf "$tmp/media" && mkdir -p "$tmp/media/visits"
  printf 'photo-bytes-one' > "$tmp/media/visits/photo one.jpg"
  printf 'photo-bytes-two' > "$tmp/media/visits/fotoğraf-ü.jpg"
}

# run_job <extra docker compose run args...>: runs ge-offsite against the throwaway media tree.
# The compose runner is chosen by $RUNNER (dc or dcs).
run_job() {
  $RUNNER run --rm --no-deps -T --entrypoint ge-offsite \
    -e OFFSITE_AGE_RECIPIENT="$pub" -e MEDIA_DIR=/media-test -v "$tmp/media:/media-test:ro" "$@" db-backup
}

# expect_fail <label> <message pattern> <command...>: the command must exit non-zero and say why.
expect_fail() {
  label=$1
  pattern=$2
  shift 2
  if "$@" >"$tmp/out" 2>&1; then fail "$label: expected a failure but the command succeeded"; fi
  grep -Eq "$pattern" "$tmp/out" || fail "$label: failed, but not with /$pattern/: $(cat "$tmp/out")"
  ok "$label: fails loudly"
}

# d_sh <snippet>: runs a shell snippet inside the destination directory (set per stage).
assert_destination() {
  names=$(d_sh 'ls -A' | tr -d '\r' | sort | tr '\n' ' ')
  want=$(printf '%s\n%s\n%s\n' "$day.sql.gz.age" "media-$day.manifest.age" objects | sort | tr '\n' ' ')
  [ "$names" = "$want" ] || fail "destination holds [$names], expected [$want]"
  d_sh 'for f in *.age objects/*.age; do head -c 22 "$f" | grep -q "age-encryption.org/v1" || exit 1; done' || fail "a destination file is not age-encrypted"
  d_sh 'ls -A objects | grep -Evq "^[0-9a-f]{64}\.age$"' && fail "objects/ holds a file that is not <sha256>.age"
  [ "$(n_objects)" = 2 ] || fail "expected 2 objects for the 2 planted files, found $(n_objects)"
  ok "destination holds the dump, one manifest and 2 encrypted objects, no plaintext, no partial files"
}

n_objects() { d_sh 'ls -A objects | wc -l' | tr -d '\r '; }

assert_restore() {
  src=$1
  out_dir="$tmp/restore-$2"
  ./scripts/restore-offsite.sh "$day" --source "$src" --identity "$tmp/identity.txt" --into "$out_dir" >/dev/null || fail "restore failed"
  gzip -t "$out_dir/$day.sql.gz" || fail "restored dump is not valid gzip"
  cmp "$out_dir/media/visits/photo one.jpg" "$tmp/media/visits/photo one.jpg" || fail "media file with a space differs"
  cmp "$out_dir/media/visits/fotoğraf-ü.jpg" "$tmp/media/visits/fotoğraf-ü.jpg" || fail "media file with unicode differs"
  dc exec -T postgres sh -c 'dropdb -U postgres --if-exists ge_offsite_check && createdb -U postgres ge_offsite_check'
  gunzip -c "$out_dir/$day.sql.gz" | dc exec -T postgres psql -q -v ON_ERROR_STOP=1 -U postgres -d ge_offsite_check >/dev/null
  n=$(dc exec -T postgres psql -tA -U postgres -d ge_offsite_check -c "select count(*) from drizzle.__drizzle_migrations" | tr -d '\r')
  dc exec -T postgres dropdb -U postgres ge_offsite_check
  [ "${n:-0}" -ge 1 ] || fail "restored dump has no migrations"
  expect_fail "restore with the wrong identity" "restore failed" ./scripts/restore-offsite.sh "$day" --source "$src" --identity "$tmp/other-identity.txt" --into "$tmp/restore-wrong-$2"
  ok "restore: dump loads into an empty database, media is byte-identical (space and unicode names)"
}


# --- incremental media copy ---------------------------------------------------------------------
# Runs against an emptied destination with its own dump directory, so the days are under control.
# Needs: JOB (function running ge-offsite), d_sh, snap (prints a directory holding the destination).
inc_job() { $JOB -e BACKUP_DIR=/dumps -v "$tmp/dumps:/dumps" "$@"; }

restore_day() { # restore_day <day> <name>
  ./scripts/restore-offsite.sh "$1" --source "$(snap)" --identity "$tmp/identity.txt" --into "$tmp/r-$2" >/dev/null \
    || fail "restore of $1 failed"
}
same_tree() { # same_tree <expected dir> <name> <label>
  diff -r "$tmp/r-$2/media" "$1" >/dev/null || fail "$3: restored tree differs from what was backed up"
}

inc_checks() {
  d_sh 'find . -mindepth 1 -delete'
  # The job runs as root and leaves root-owned files (such as .offsite-index) in the dump directory.
  if [ -d "$tmp/dumps" ]; then
    dc run --rm --no-deps -T --entrypoint sh -v "$tmp/dumps:/x" db-backup -c 'rm -rf /x/* /x/.[!.]*' >/dev/null 2>&1 || true
  fi
  rm -rf "$tmp/dumps" "$tmp/media"
  mkdir -p "$tmp/dumps" "$tmp/media/dir"
  echo dump-one | gzip > "$tmp/dumps/2026-12-01.sql.gz"
  printf alpha > "$tmp/media/a.txt"
  chmod 600 "$tmp/media/a.txt"
  printf bravo > "$tmp/media/dir/b b.txt"
  printf uni > "$tmp/media/ü.txt"

  inc_job >"$tmp/out" 2>&1 || fail "first incremental run failed: $(cat "$tmp/out")"
  grep -q "3 files, 3 new objects" "$tmp/out" || fail "first run should upload 3 objects: $(cat "$tmp/out")"
  [ "$(n_objects)" = 3 ] || fail "expected 3 objects, found $(n_objects)"
  ok "incremental: first run uploads one object per file"

  inc_job >"$tmp/out" 2>&1 || fail "second incremental run failed: $(cat "$tmp/out")"
  grep -q "3 files, 0 new objects" "$tmp/out" || fail "second run should upload nothing: $(cat "$tmp/out")"
  [ "$(n_objects)" = 3 ] || fail "second run changed the object count to $(n_objects)"
  ok "incremental: a second run uploads nothing new"

  printf charlie > "$tmp/media/c.txt"
  inc_job >"$tmp/out" 2>&1 || fail "third incremental run failed: $(cat "$tmp/out")"
  grep -q "4 files, 1 new objects" "$tmp/out" || fail "a new file should upload exactly one object: $(cat "$tmp/out")"
  rm -rf "$tmp/tree-d1" && cp -a "$tmp/media" "$tmp/tree-d1"
  ok "incremental: a new file uploads exactly one object"

  echo dump-two | gzip > "$tmp/dumps/2026-12-02.sql.gz"
  rm "$tmp/media/dir/b b.txt" && rmdir "$tmp/media/dir" # the manifest lists files, not empty directories
  inc_job >"$tmp/out" 2>&1 || fail "next-day run failed: $(cat "$tmp/out")"
  [ "$(n_objects)" = 4 ] || fail "a removed file's object must stay while an older manifest uses it (found $(n_objects))"
  rm -rf "$tmp/tree-d2" && cp -a "$tmp/media" "$tmp/tree-d2"
  restore_day 2026-12-01 d1
  same_tree "$tmp/tree-d1" d1 "older day"
  [ -n "$(find "$tmp/r-d1/media" -name a.txt -perm 600)" ] || fail "file mode 600 was not restored"
  restore_day 2026-12-02 d2
  same_tree "$tmp/tree-d2" d2 "newer day"
  ok "incremental: removed file keeps its object; an older day restores its own tree, modes included"

  d_sh 'touch -t 200001010000 media-2026-12-01.manifest.age 2026-12-01.sql.gz.age'
  inc_job >"$tmp/out" 2>&1 || fail "retention run failed: $(cat "$tmp/out")"
  d_sh 'test ! -e media-2026-12-01.manifest.age' || fail "the expired manifest was not pruned"
  [ "$(n_objects)" = 3 ] || fail "after retention only the 3 objects of the kept manifest should remain (found $(n_objects))"
  rm -rf "$tmp/r-d2" && restore_day 2026-12-02 d2
  same_tree "$tmp/tree-d2" d2 "after retention"
  ok "incremental: retention drops the expired manifest and only its unreferenced object"

  src=$(snap)
  rm -rf "$tmp/tampered" && cp -a "$src" "$tmp/tampered"
  victim=$(find "$tmp/tampered/objects" -type f | head -n 1)
  printf 'x' | dd of="$victim" bs=1 seek=100 conv=notrunc 2>/dev/null
  expect_fail "restore of a tampered object" "restore failed|mismatch" \
    ./scripts/restore-offsite.sh 2026-12-02 --source "$tmp/tampered" --identity "$tmp/identity.txt" --into "$tmp/r-tampered"

  nl=$(printf 'x\ny')
  printf bad > "$tmp/media/$nl"
  echo dump-three | gzip > "$tmp/dumps/2026-12-03.sql.gz"
  expect_fail "newline in a media file name" "newline" inc_job
  rm "$tmp/media/$nl"

  find "$tmp/media" -type f -delete
  inc_job >"$tmp/out" 2>&1 || fail "empty media run failed: $(cat "$tmp/out")"
  grep -q "0 files, 0 new objects" "$tmp/out" || fail "an empty media tree should log 0 files: $(cat "$tmp/out")"
  restore_day 2026-12-03 d3
  [ -d "$tmp/r-d3/media" ] && [ -z "$(find "$tmp/r-d3/media" -type f)" ] || fail "empty media tree did not restore as an empty tree"
  ok "incremental: empty media tree, odd names and tampering are handled"
  plant_media # later stages expect the two planted files again
}

# legacy: a media-YYYY-MM-DD.tar.age copy made before the incremental format must still restore.
legacy_check() {
  rm -rf "$tmp/legacy" "$tmp/r-legacy" && mkdir -p "$tmp/legacy" "$tmp/lmedia/sub"
  printf legacy > "$tmp/lmedia/sub/old file.txt"
  dc run --rm --no-deps -T --entrypoint sh -v "$tmp/lmedia:/m:ro" -v "$tmp/legacy:/l" -e R="$pub" db-backup -c \
    'echo d | gzip > /tmp/d.gz && age -r "$R" -o /l/2026-11-01.sql.gz.age /tmp/d.gz && tar -C /m -cf - . | age -r "$R" -o /l/media-2026-11-01.tar.age' \
    || fail "could not build a legacy copy"
  ./scripts/restore-offsite.sh 2026-11-01 --source "$tmp/legacy" --identity "$tmp/identity.txt" --into "$tmp/r-legacy" >/dev/null \
    || fail "legacy tar copy no longer restores"
  diff -r "$tmp/r-legacy/media" "$tmp/lmedia" >/dev/null || fail "legacy restore differs"
  ok "legacy: an old media-YYYY-MM-DD.tar.age copy still restores"
}

# --- path target --------------------------------------------------------------------------------
stage_path() {
  setup
  RUNNER=dc
  mkdir -p "$tmp/dest"
  d_sh() { dc run --rm --no-deps -T --entrypoint sh -v "$tmp/dest:/d" db-backup -c "cd /d && $1"; }
  path_job() { run_job -e OFFSITE_TARGET=path -e OFFSITE_PATH=/offsite-test -v "$tmp/dest:/offsite-test" "$@"; }

  path_job >"$tmp/out" 2>&1 || fail "path job failed: $(cat "$tmp/out")"
  grep -q "off-site: ok" "$tmp/out" || fail "path job did not report success"
  assert_destination
  assert_restore "$tmp/dest" path

  d_sh 'touch -t 200001010000 2000-01-01.sql.gz.age media-2000-01-01.tar.age media-2000-01-01.manifest.age'
  path_job >"$tmp/out" 2>&1 || fail "second path job failed: $(cat "$tmp/out")"
  assert_destination
  ok "retention: expired encrypted files were pruned"

  JOB=path_job
  # The job runs as root, so on a Linux host the destination is not readable by this user: copy it
  # through a container and open the permissions on the copy.
  snap() {
    d=$(mktemp -d "$tmp/path-snap.XXXXXX")
    dc run --rm --no-deps -T --entrypoint sh -v "$tmp/dest:/d:ro" -v "$d:/o" db-backup \
      -c 'cp -a /d/. /o/ && chmod -R a+rwX /o' >/dev/null 2>&1 || fail "could not copy the destination"
    echo "$d"
  }
  legacy_check
  inc_checks

  expect_fail "path: read-only destination" "FAILED: cannot create" \
    run_job -e OFFSITE_TARGET=path -e OFFSITE_PATH=/offsite-ro/sub -v "$tmp/ro:/offsite-ro:ro"
  expect_fail "path: no database dump" "no database dump found" \
    run_job -e OFFSITE_TARGET=path -e OFFSITE_PATH=/offsite-test -e BACKUP_DIR=/empty -v "$tmp/dest:/offsite-test" -v "$tmp/empty:/empty:ro"
  expect_fail "path: recipient is not an age public key" "must be an age1" \
    run_job -e OFFSITE_TARGET=path -e OFFSITE_PATH=/offsite-test -e OFFSITE_AGE_RECIPIENT=not-a-key -v "$tmp/dest:/offsite-test"
}

# --- SSH target ---------------------------------------------------------------------------------
stage_ssh() {
  setup
  RUNNER=dcs
  ssh-keygen -q -t ed25519 -N '' -f "$tmp/id" -C check-offsite
  ssh-keygen -q -t ed25519 -N '' -f "$tmp/impostor" -C impostor
  OFFSITE_TEST_PUBKEY=$(cat "$tmp/id.pub")
  export OFFSITE_TEST_PUBKEY
  dcs up -d --build offsite-sshd >/dev/null 2>&1 || fail "could not start the throwaway sshd"
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    dcs exec -T offsite-sshd sh -c 'cat /etc/ssh/ssh_host_ed25519_key.pub' >"$tmp/hostkey.pub" 2>/dev/null && [ -s "$tmp/hostkey.pub" ] && break
    sleep 2
  done
  [ -s "$tmp/hostkey.pub" ] || fail "sshd did not start"
  echo "offsite-sshd $(cut -d' ' -f1,2 "$tmp/hostkey.pub")" >"$tmp/known_hosts"
  echo "offsite-sshd $(cut -d' ' -f1,2 "$tmp/impostor.pub")" >"$tmp/known_hosts_wrong"
  sleep 2

  d_sh() { dcs exec -T offsite-sshd sh -c "cd /dest && $1"; }
  ssh_job() {
    OFFSITE_SSH_KEY_PATH="$tmp/id" OFFSITE_SSH_KNOWN_HOSTS_PATH="${KNOWN_HOSTS:-$tmp/known_hosts}" \
      run_job -e OFFSITE_TARGET=ssh -e OFFSITE_PATH=/dest -e OFFSITE_SSH_HOST="${SSH_HOST:-offsite-sshd}" -e OFFSITE_SSH_USER=backup "$@"
  }

  ssh_job >"$tmp/out" 2>&1 || fail "ssh job failed: $(cat "$tmp/out")"
  grep -q "off-site: ok" "$tmp/out" || fail "ssh job did not report success"
  assert_destination
  dcs cp offsite-sshd:/dest "$tmp/ssh-dest" >/dev/null 2>&1 || fail "could not fetch the remote destination"
  assert_restore "$tmp/ssh-dest" ssh

  d_sh 'touch -t 200001010000 2000-01-01.sql.gz.age media-2000-01-01.tar.age media-2000-01-01.manifest.age'
  ssh_job >"$tmp/out" 2>&1 || fail "second ssh job failed: $(cat "$tmp/out")"
  assert_destination
  ok "retention: expired encrypted files were pruned on the remote host"

  JOB=ssh_job
  # snap runs inside $(...), so it cannot count: every call gets its own fresh directory.
  snap() { d=$(mktemp -d "$tmp/ssh-snap.XXXXXX"); dcs cp offsite-sshd:/dest/. "$d" >/dev/null 2>&1 || fail "could not fetch the remote destination"; echo "$d"; }
  inc_checks

  KNOWN_HOSTS="$tmp/known_hosts_wrong" expect_fail "ssh: host key does not match known_hosts" "FAILED: cannot reach" ssh_job
  SSH_HOST=no-such-host expect_fail "ssh: unreachable host" "FAILED: cannot reach" ssh_job
}

stage=${1:-all}
case "$stage" in
  disabled) stage_disabled ;;
  path) stage_path ;;
  ssh) stage_ssh ;;
  all)
    stage_disabled
    stage_path
    stage_ssh
    echo "off-site backup: all checks passed"
    ;;
  *) fail "unknown stage $stage" ;;
esac
