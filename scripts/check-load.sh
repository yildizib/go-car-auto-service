#!/bin/sh
# Runs the scripted working day against the running local stack.
# Usage: ./scripts/check-load.sh [ci|full]   (ci: 10 users, 30 s; full: 20 users, 5 min)
set -eu
cd "$(dirname "$0")/.."
profile="${1:-ci}"
node e2e/load/load-test.ts --profile "$profile"
echo "summary: load-output/summary.json"
