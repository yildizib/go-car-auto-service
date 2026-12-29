#!/bin/sh
# Regenerates openapi.json and the api-client and fails if the committed output is stale.
set -eu
cd "$(dirname "$0")/.."
pnpm api:generate >/dev/null
if ! git diff --exit-code --stat -- packages/api-client; then
  echo "api-client is out of date: run 'pnpm api:generate' and commit the result." >&2
  exit 1
fi
if [ -n "$(git ls-files --others --exclude-standard -- packages/api-client)" ]; then
  echo "api-client has untracked generated files: run 'pnpm api:generate' and commit them." >&2
  exit 1
fi
echo "api-client is up to date"
