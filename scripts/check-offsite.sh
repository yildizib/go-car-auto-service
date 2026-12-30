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
  mkdir -p "$tmp/media/visits" "$tmp/empty" "$tmp/ro"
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
  want=$(printf '%s\n%s\n' "$day.sql.gz.age" "media-$day.tar.age" | sort | tr '\n' ' ')
  [ "$names" = "$want" ] || fail "destination holds [$names], expected [$want]"
  d_sh 'for f in *; do head -c 22 "$f" | grep -q "age-encryption.org/v1" || exit 1; done' || fail "a destination file is not age-encrypted"
  ok "destination holds only the two encrypted files, no plaintext, no partial files"
}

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

  d_sh 'touch -t 200001010000 2000-01-01.sql.gz.age media-2000-01-01.tar.age'
  path_job >"$tmp/out" 2>&1 || fail "second path job failed: $(cat "$tmp/out")"
  assert_destination
  ok "retention: expired encrypted files were pruned"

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

  d_sh 'touch -t 200001010000 2000-01-01.sql.gz.age media-2000-01-01.tar.age'
  ssh_job >"$tmp/out" 2>&1 || fail "second ssh job failed: $(cat "$tmp/out")"
  assert_destination
  ok "retention: expired encrypted files were pruned on the remote host"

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
