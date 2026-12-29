#!/bin/sh
# Smoke-checks a running Compose stack through its single entry point.
# Usage: scripts/smoke-stack.sh [base_url]   (default http://localhost:8080)
set -eu
BASE=${1:-http://localhost:8080}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

fail() { echo "✗ $*" >&2; exit 1; }
ok() { echo "✓ $*"; }

# fetch <path> -> writes headers to $TMP/h, body to $TMP/b, prints status code
fetch() { curl -sS -o "$TMP/b" -D "$TMP/h" -w '%{http_code}' "$BASE$1"; }
header() { grep -i "^$1:" "$TMP/h" | head -1 | cut -d: -f2- | tr -d '\r' | sed 's/^ *//'; }

code=$(fetch /api/v1/health)
[ "$code" = 200 ] || fail "/api/v1/health returned $code"
grep -q '"db":"up"' "$TMP/b" || fail "/api/v1/health body has no \"db\":\"up\": $(cat "$TMP/b")"
ok "/api/v1/health 200 db up"

for path in / /admin/; do
  code=$(fetch "$path")
  [ "$code" = 200 ] || fail "$path returned $code"
  header content-type | grep -q text/html || fail "$path is not HTML"
  [ "$(header cache-control)" = no-cache ] || fail "$path Cache-Control is '$(header cache-control)'"
  header content-security-policy | grep -q "frame-ancestors 'none'" || fail "$path has no strict CSP"
  ok "$path 200 HTML no-cache CSP"
done

code=$(fetch /admin)
[ "$code" = 308 ] || fail "/admin returned $code, expected 308"
case "$(header location)" in */admin/) ;; *) fail "/admin redirects to '$(header location)'" ;; esac
ok "/admin 308 -> /admin/"

fetch /manifest.webmanifest >/dev/null
grep -q '"id":"/"' "$TMP/b" || fail "staff manifest id is not /"
fetch /admin/manifest.webmanifest >/dev/null
grep -q '"id":"/admin/"' "$TMP/b" || fail "admin manifest id is not /admin/"
ok "manifests have ids / and /admin/"

for path in /sw.js /admin/sw.js; do
  code=$(fetch "$path")
  [ "$code" = 200 ] || fail "$path returned $code"
  [ "$(header cache-control)" = no-cache ] || fail "$path Cache-Control is '$(header cache-control)'"
  ok "$path 200 no-cache"
done

asset=$(fetch / >/dev/null; grep -o '/assets/[^"]*\.js' "$TMP/b" | head -1)
[ -n "$asset" ] || fail "no hashed asset referenced from /"
fetch "$asset" >/dev/null
header cache-control | grep -q immutable || fail "$asset is not immutable"
ok "$asset immutable"

fetch /admin/some/deep/route >/dev/null
grep -q 'Go Electric Platform' "$TMP/b" || fail "/admin/some/deep/route did not return the admin index.html"
ok "/admin deep route falls back to admin index.html"

# Publishers also lists exposed-but-unpublished ports with PublishedPort 0; count only real ones.
published=$(docker compose ps --format '{{.Service}}{{range .Publishers}}{{if .PublishedPort}} {{.PublishedPort}}{{end}}{{end}}' \
  | awk 'NF > 1 {print $1}' | sort -u | tr '\n' ' ')
[ "$published" = "proxy " ] || fail "services with published ports: '$published' (expected only proxy)"
ok "only proxy publishes ports"

echo "smoke: all checks passed"
