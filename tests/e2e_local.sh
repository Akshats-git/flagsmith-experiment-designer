#!/usr/bin/env bash
# End-to-end test against a LOCAL self-hosted Flagsmith (docker compose, :8000). Prints PASS/FAIL per check.
# Needs: flagsmith CLI v2, node 18+, FX_BENCH_TOKEN (django token of a superuser; see docs/local-flagsmith.md).
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd); FX="$ROOT/skills/flagsmith-experiment-designer/scripts/fx.mjs"
PASS=0; FAILN=0
ok()   { echo "PASS  $1"; PASS=$((PASS+1)); }
bad()  { echo "FAIL  $1  $2"; FAILN=$((FAILN+1)); }
expect() { # expect <name> <jq-ish python expr over d> <json>
  python3 - "$2" "$3" <<'PY' && ok "$1" || bad "$1" "$3"
import sys,json
d=json.loads(sys.argv[2]); sys.exit(0 if eval(sys.argv[1]) else 1)
PY
}
P=$(node "$ROOT/bench/new-project.mjs"); j() { echo "$P" | python3 -c "import sys,json;print(json.load(sys.stdin)['$1'])"; }
DEV=$(j dev); PROD=$(j prod); NAME=$(j project)
export FLAGSMITH_API_URL=http://localhost:8000 "FLAGSMITH_API_KEY_localhost_8000=$(j api_key)"
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
cp -r "$ROOT/examples/corner-shop-reference" "$W/good"; cp -r "$ROOT/examples/corner-shop-reference" "$W/bad"
for d in good bad; do
  (cd "$W/$d" && rm -f .fx/receipt.json .fx/plan.json .fx/state.json flagsmith.json && flagsmith init --project "$NAME" --environment "$DEV" >/dev/null 2>&1
   sed -i "s/ctgNwpEYzPkFMvh5fbdU9j/$DEV/; s/43bWvrhtBjKxgFJ8SR3Pek/$PROD/" .fx/spec.json)
done
sed -i "/Set-Cookie/d" "$W/bad/server.js"; sed -i 's/"line": 37/"line": 36/' "$W/bad/.fx/spec.json"   # the classic bug: id never persisted

cd "$W/good"
PLAN=$(node "$FX" plan); expect "plan is valid and hashed" "d['ok'] and len(d['hash'])==12" "$PLAN"
H=$(echo "$PLAN" | python3 -c "import sys,json;print(json.load(sys.stdin)['hash'])")
expect "preflight sees both warehouses connected" "d['ok'] and all(e['warehouse']=='connected' for e in d['envs'])" "$(node "$FX" preflight)"
expect "lint passes on the instrumented app" "d['ok']" "$(node "$FX" lint)"
expect "launch refused before any rehearsal" "not d['ok'] and 'receipt' in d['error']" "$(node "$FX" launch --approve "$H")"
expect "launch refused with a wrong approval hash" "not d['ok'] and 'plan hash' in d['error']" "$(node "$FX" launch --approve deadbeef0000)"
REH=$(node "$FX" rehearse); expect "rehearsal passes on the good app (both arms, identities, joined conversions)" "d['ok'] and d['receipt'] and len(d['checks'])==5" "$REH"
echo "$REH" | python3 -c "import sys,json;[print('      ',k,v) for k,v in json.load(sys.stdin)['checks'].items()]"
echo "// edited after rehearsal" >> server.js
expect "launch refused when code changed after the rehearsal" "not d['ok'] and 'changed' in d['error']" "$(node "$FX" launch --approve "$H")"
sed -i '$d' server.js
L=$(node "$FX" launch --approve "$H"); expect "launch succeeds: production running at 10%" "d['ok'] and d['status']=='running' and d['rollout_pct']==10" "$L"
expect "readout before data is not a verdict" "d['ok'] and d['verdict'] in ('no_results','collecting')" "$(node "$FX" readout)"
expect "shipping a variant without a winner is refused" "not d['ok']" "$(node "$FX" finish --decision show_bar --approve "$H")"
expect "finish back to control" "d['ok'] and d['status']=='completed'" "$(node "$FX" finish --decision control --approve "$H")"

cd "$W/bad"
node "$FX" plan >/dev/null
expect "map flags the per-request identity" "d['identity_risk'] is not None" "$(node "$FX" map)"
BR=$(node "$FX" rehearse); expect "rehearsal REFUSES the app with the identity bug" "not d['ok'] and not d['receipt'] and d['checks']['identity_stable'].startswith('✗')" "$BR"
echo "$BR" | python3 -c "import sys,json;[print('      ',k,v) for k,v in json.load(sys.stdin)['checks'].items()]"
HB=$(python3 -c "import json;print(json.load(open('.fx/plan.json'))['hash'])")
expect "production launch refused for the bad app" "not d['ok']" "$(node "$FX" launch --approve "$HB")"

echo "---- $PASS passed, $FAILN failed"; [ "$FAILN" = 0 ]
