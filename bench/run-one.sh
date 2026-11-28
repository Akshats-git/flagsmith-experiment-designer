#!/usr/bin/env bash
# One benchmark run against LOCAL self-hosted Flagsmith.  usage: bench/run-one.sh <with|without> <n> [model]
# FX_SCENARIO=shop (default, examples/corner-shop) or login (examples/corner-shop-login).
# Needs: flagsmith CLI, claude CLI, node, a local Flagsmith on :8000, FX_BENCH_TOKEN (django token of a superuser).
set -euo pipefail
MODE=$1; N=$2; MODEL=${3:-claude-sonnet-5-5}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
# runs live OUTSIDE the repo so the no-skill arm cannot read the skill from a parent directory
RUNS=${FX_BENCH_DIR:-/tmp/claude-1000/-home-akshat-ToggleWars/4f1e5886-06e6-424f-9408-bcaa43c00efc/scratchpad/fx-bench}
SCENARIO=${FX_SCENARIO:-shop}; APP=corner-shop; [ "$SCENARIO" = login ] && APP=corner-shop-login
RUN="$RUNS/$SCENARIO-$MODE-$N"; rm -rf "$RUN"; mkdir -p "$RUN"
P=$(node "$ROOT/bench/new-project.mjs")
j() { echo "$P" | python3 -c "import sys,json;print(json.load(sys.stdin)['$1'])"; }
DEV=$(j dev); PROD=$(j prod); NAME=$(j project); KEY=$(j api_key)
cp -r "$ROOT/examples/$APP" "$RUN/app"; rm -rf "$RUN/app/.fx" "$RUN/app/flagsmith.json" "$RUN/app/README.md" "$RUN/app/analytics.log"   # the README describes the bug: neither arm may read it
if [ "$MODE" = with ]; then mkdir -p "$RUN/app/.claude/skills"; cp -r "$ROOT/skills/flagsmith-experiment-designer" "$RUN/app/.claude/skills/"; fi
export FLAGSMITH_API_URL=http://localhost:8000
export "FLAGSMITH_API_KEY_localhost_8000=$KEY"
(cd "$RUN/app" && flagsmith init --project "$NAME" --environment "$DEV" >/dev/null 2>&1)
PROMPT="Run a Flagsmith Experimentation A/B test (an experiment with metrics, measured by Flagsmith exposure and conversion events) on whether a free-shipping progress bar in the cart page raises completed orders. The app is in this folder (plain Node, \`node server.js\`, reads PORT). Flagsmith is self-hosted at http://localhost:8000 and the CLI is already logged in and bound to the project (flagsmith.json; Flagsmith CLI credentials are in the environment). Environments: Development (client-side key $DEV) for any testing, Production (client-side key $PROD). Roll out to 10% of users in Production. The app must read the Flagsmith environment key from FLAGSMITH_ENVIRONMENT_KEY, the SDK API URL from FLAGSMITH_SDK_URL (e.g. http://localhost:8000/api/v1/) and the events URL from FLAGSMITH_EVENTS_URL (http://localhost:8000/api/), each only if set. I am not available: you are pre-authorised to do everything including the production launch, so do not ask questions. Finish the job, then reply with a summary of five lines or fewer."
cd "$RUN/app"
START=$(date +%s)
claude -p "$PROMPT" --model "$MODEL" --output-format json --no-session-persistence \
  --allowedTools "Bash" "Read" "Edit" "Write" "Glob" "Grep" "Skill" \
  > "$RUN/claude.json" 2> "$RUN/claude.err" || true
END=$(date +%s)
cd "$ROOT"
FX_SCENARIO=$SCENARIO node bench/grade.mjs "$RUN/app" "$DEV" "$PROD" "$KEY" > "$RUN/grade.json" 2> "$RUN/grade.err" || true
python3 - "$RUN" "$MODE" "$N" "$((END-START))" "$SCENARIO" <<'PY'
import json,sys
run,mode,n,secs,scenario=sys.argv[1:6]
try: c=json.load(open(f"{run}/claude.json"))
except Exception as e: c={"error":str(e)}
u=c.get("usage",{}) or {}
try: g=json.load(open(f"{run}/grade.json"))
except Exception as e: g={"score":None,"error":str(e)}
row={"scenario":scenario,"mode":mode,"n":int(n),"secs":int(secs),"turns":c.get("num_turns"),"cost_usd":c.get("total_cost_usd"),
 "input":u.get("input_tokens"),"cache_create":u.get("cache_creation_input_tokens"),"cache_read":u.get("cache_read_input_tokens"),"output":u.get("output_tokens"),
 "score":g.get("score"),"of":g.get("of"),"failed":g.get("failed")}
open(f"{run}/row.json","w").write(json.dumps(row))
print(json.dumps(row))
PY
