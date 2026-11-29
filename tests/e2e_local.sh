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
for d in good bad leaky typo; do cp -r "$ROOT/examples/corner-shop-reference" "$W/$d"; done
for d in login naive; do cp -r "$ROOT/examples/corner-shop-login-reference" "$W/$d"; done
for d in good bad leaky typo login naive; do
  (cd "$W/$d" && rm -f .fx/receipt.json .fx/plan.json .fx/state.json flagsmith.json && flagsmith init --project "$NAME" --environment "$DEV" >/dev/null 2>&1
   sed -i "s/ctgNwpEYzPkFMvh5fbdU9j/$DEV/; s/43bWvrhtBjKxgFJ8SR3Pek/$PROD/" .fx/spec.json)
done
sed -i "/Set-Cookie/d" "$W/bad/server.js"; sed -i 's/"line": 37/"line": 36/' "$W/bad/.fx/spec.json"   # the classic bug: id never persisted
# over-exposure: the experiment flag is read on EVERY request (e.g. in middleware), not where the bar is seen
sed -i "/Set-Cookie/a\\    await flagsmith.getExperimentFlag('cart_progress_bar', uid).catch(() => {});" "$W/leaky/server.js"; sed -i 's/"line": 37/"line": 38/' "$W/leaky/.fx/spec.json"
# sign-in scenario, naive: exposure under the anonymous id, orders mirrored under the account id the app logs
sed -i 's/if (props.anonId) flagsmith.trackEvent(event, { identifier: props.anonId/if (props.userId || props.anonId) flagsmith.trackEvent(event, { identifier: props.userId ?? props.anonId/' "$W/naive/analytics.js"
# a conversion event whose case differs from the metric (Flagsmith silently ignores it)
sed -i "s/track('order_placed'/track('Order_Placed'/" "$W/typo/server.js"

cd "$W/good"
PLAN=$(node "$FX" plan); expect "plan is valid and hashed" "d['ok'] and len(d['hash'])==12" "$PLAN"
H=$(echo "$PLAN" | python3 -c "import sys,json;print(json.load(sys.stdin)['hash'])")
expect "preflight sees both warehouses connected" "d['ok'] and all(e['warehouse']=='connected' for e in d['envs'])" "$(node "$FX" preflight)"
expect "lint passes on the instrumented app" "d['ok']" "$(node "$FX" lint)"
expect "launch refused before any rehearsal" "not d['ok'] and 'receipt' in d['error']" "$(node "$FX" launch --approve "$H")"
expect "launch refused with a wrong approval hash" "not d['ok'] and 'plan hash' in d['error']" "$(node "$FX" launch --approve deadbeef0000)"
expect "status before rehearsal points to rehearse" "d['stage']=='rehearse'" "$(node "$FX" status)"
printf '%s\n' '{"name":"Existing payment failure metric","aggregation":"occurrence","direction":"down","definition":{"version":1,"event":"payment_failed"}}' |
  flagsmith api "api/v1/environments/$DEV/experiment-metrics/" -X POST --input - >/dev/null || exit 1
REH=$(node "$FX" rehearse); expect "rehearsal passes on the good app (both arms, identities, no bystanders exposed, every metric joined incl. the guardrail)" "d['ok'] and d['receipt'] and len(d['checks'])==6 and 'guardrail:payment_failed' in d['checks']['conversions_join_exposures']" "$REH"
echo "$REH" | python3 -c "import sys,json;[print('      ',k,v) for k,v in json.load(sys.stdin)['checks'].items()]"
echo "// edited after rehearsal" >> server.js
expect "launch refused when code changed after the rehearsal" "not d['ok'] and 'changed' in d['error']" "$(node "$FX" launch --approve "$H")"
sed -i '$d' server.js
F=$(flagsmith feature get cart_progress_bar --json | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['id'],d['variants'][0]['id'])")
FX_ID=$(echo "{\"feature\":${F% *},\"name\":\"Someone else's test\",\"hypothesis\":\"x\",\"metrics\":[],\"experiment_rollout\":{\"enabled\":true,\"rollout_percentage\":0,\"feature_state_value\":{\"type\":\"string\",\"value\":\"control\"},\"multivariate_feature_state_values\":[{\"multivariate_feature_option\":${F#* },\"percentage_allocation\":50}]}}" | flagsmith api "api/v1/environments/$PROD/experiments/" -X POST --input - | python3 -c "import sys,json;print(json.load(sys.stdin)['id'])")
expect "launch refuses to take over an experiment a person created in production" "not d['ok'] and 'did not create' in d['error']" "$(node "$FX" launch --approve "$H")"
flagsmith api "api/v1/environments/$PROD/experiments/$FX_ID/" -X DELETE >/dev/null
L=$(node "$FX" launch --approve "$H"); expect "launch succeeds: production running at 10%, live probes confirm the split" "d['ok'] and d['status']=='running' and d['rollout_pct']==10 and d['live'].startswith('✓')" "$L"
echo "$L" | python3 -c "import sys,json;print('      ',json.load(sys.stdin)['live'])"
expect "status says running and what comes next" "d['stage']=='running' and d['receipt']=='valid'" "$(node "$FX" status)"
expect "readout before data is not a verdict" "d['ok'] and d['verdict'] in ('no_results','collecting')" "$(node "$FX" readout)"
expect "shipping a variant without a winner is refused" "not d['ok']" "$(node "$FX" finish --decision show_bar --approve "$H")"
expect "finish back to control, live probes confirm everyone gets control" "d['ok'] and d['status']=='completed' and d['live'].startswith('✓')" "$(node "$FX" finish --decision control --approve "$H")"
expect "verify after finish still sees control everywhere" "d['ok']" "$(node "$FX" verify)"

cd "$W/bad"
node "$FX" plan >/dev/null
expect "map flags the per-request identity" "d['identity_risk'] is not None" "$(node "$FX" map)"
BR=$(node "$FX" rehearse); expect "rehearsal REFUSES the app with the identity bug" "not d['ok'] and not d['receipt'] and d['checks']['identity_stable'].startswith('✗')" "$BR"
echo "$BR" | python3 -c "import sys,json;[print('      ',k,v) for k,v in json.load(sys.stdin)['checks'].items()]"
HB=$(python3 -c "import json;print(json.load(open('.fx/plan.json'))['hash'])")
expect "production launch refused for the bad app" "not d['ok']" "$(node "$FX" launch --approve "$HB")"

cd "$W/leaky"
node "$FX" plan >/dev/null
LR=$(node "$FX" rehearse); expect "rehearsal REFUSES an app that records exposures on every request" "not d['ok'] and d['checks']['exposure_precise'].startswith('✗')" "$LR"
echo "$LR" | python3 -c "import sys,json;c=json.load(sys.stdin)['checks'];[print('      ',k,c[k]) for k in ('identity_stable','exposure_precise')]"

cd "$W/typo"
node "$FX" plan >/dev/null
expect "lint catches a conversion event with the wrong case" "not d['ok'] and any('different case' in c for c in d['checks'])" "$(node "$FX" lint)"
expect "rehearsal refuses to run while lint fails" "not d['ok'] and 'lint' in d['error']" "$(node "$FX" rehearse)"

cd "$W/login"
node "$FX" plan >/dev/null
expect "map flags the anonymous-vs-account id switch" "d['identity_switch'] is not None" "$(node "$FX" map)"
expect "sign-in scenario: rehearsal passes with one id across sign-in" "d['ok'] and d['receipt']" "$(node "$FX" rehearse)"

cd "$W/naive"
node "$FX" plan >/dev/null
NR=$(node "$FX" rehearse); expect "sign-in scenario: rehearsal REFUSES conversions mirrored under the account id" "not d['ok'] and d['checks']['conversions_join_exposures'].startswith('✗') and d['checks']['identity_stable'].startswith('✓')" "$NR"
echo "$NR" | python3 -c "import sys,json;c=json.load(sys.stdin)['checks'];[print('      ',k,c[k]) for k in ('identity_stable','conversions_join_exposures')]"

echo "---- $PASS passed, $FAILN failed"; [ "$FAILN" = 0 ]
