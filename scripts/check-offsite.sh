#!/bin/sh
# Verifies the encrypted off-site backup job against the running stack.
# Usage: scripts/check-offsite.sh [disabled|path|ssh]   (default: all stages)
set -eu
cd "$(dirname "$0")/.."
dc() { docker compose "$@"; }
fail() { echo "✗ $*" >&2; exit 1; }
ok() { echo "✓ $*"; }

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

stage=${1:-all}
case "$stage" in
  disabled) stage_disabled ;;
  all) stage_disabled ;;
  *) fail "unknown stage $stage" ;;
esac
