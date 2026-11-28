#!/usr/bin/env bash
# Runs N with-skill and N without-skill runs, alternating, then prints the table. usage: bench/run-all.sh [N]
set -uo pipefail
N=${1:-3}; ROOT=$(cd "$(dirname "$0")/.." && pwd)
for i in $(seq 1 "$N"); do for m in with without; do "$ROOT/bench/run-one.sh" "$m" "$i" || true; done; done
node "$ROOT/bench/summarize.mjs"
