# Designing the measurement (`.fx/spec.json`)

## Schema
```json
{
  "name": "Free-shipping progress bar",
  "flag": "cart_progress_bar",            // snake_case
  "control": "control",
  "variants": [{ "key": "show_bar", "value": "show_bar" }],   // every variant needs a key; "control" is reserved
  "hypothesis": "<change> raises <metric> by <size> within <timeframe>",
  "split_pct": 50,                        // % of enrolled identities PER variant (control gets the rest)
  "rollout_pct": 10,                      // % of identities enrolled at all in production
  "exposure": { "file": "server.js", "line": 37 },   // where the variant is SEEN
  "metrics": [
    { "name": "Order placed", "event": "order_placed", "aggregation": "occurrence", "direction": "up",   "expected_direction": "increase",     "role": "primary" },
    { "name": "Order value",  "event": "order_placed", "aggregation": "mean",       "direction": "up",   "expected_direction": "increase",     "role": "value", "value_field": "amount" },
    { "name": "Payment failed","event": "payment_failed","aggregation": "occurrence","direction": "down", "expected_direction": "not_increase", "role": "guardrail" }
  ],
  "power": { "baseline": 0.25, "min_lift": 0.1, "daily_visitors": 400 },
  "envs": { "rehearsal": "<client key, non-production>", "production": "<client key>" },
  "app": { "start": "node server.js", "port": 3100, "env": { "FLAGSMITH_ENVIRONMENT_KEY": "$ENV_KEY", "FLAGSMITH_API_URL": "$API_URL", "FLAGSMITH_EVENTS_URL": "$EVENTS_URL" } },
  "drive": { "identities": 200, "session": [
    { "method": "GET",  "path": "/cart" },                                              // exposure page: no "p"
    { "method": "POST", "path": "/checkout", "p": 0.5, "expects": ["order_placed", "payment_failed"] }    // "p" = chance this visitor does it
  ] }
}
```
`$ENV_KEY`, `$API_URL`, `$EVENTS_URL` are filled in by `fx rehearse` (API/events URLs are empty on Flagsmith Cloud, so the SDK defaults apply; on self-hosted they come from `FLAGSMITH_API_URL`).

## Choosing metrics
- **Primary**: the one event the hypothesis is about, ideally one that fires early in a visit. **Reuse an event the app already sends** (`fx map` lists them). Never invent a second event taxonomy.
- **Aggregations**: `occurrence` = happened at least once per identity (best default, immune to retry duplicates); `count`/`sum`/`mean` need a numeric `value` on the event (set `value_field`; the Flagsmith call is `trackEvent(name, {identifier, value})`).
- **Value metric** (optional): `mean` of an amount (order value, items per cart). It can move when conversion does not.
- **Guardrail** (one): a harm the change might cause (errors, refunds, payment failures, unsubscribes). `direction` says which way is better; `expected_direction` `not_increase` / `not_decrease` is the promise.
- Directions: `up` / `down` / `informational`. Expected: `increase` `decrease` `not_increase` `not_decrease`.
- **Event names are case-sensitive** and must equal the code's string exactly; Flagsmith silently ignores unmatched names.

## Exposure point
Record the exposure where the variant becomes visible, not where the flag is fetched. Reading in one place and rendering in another gives one arm a skewed exposure count. The experiment-flag call (`getExperimentFlag` / `useExperiment` / `get_experiment_flag`) is what records it; a plain `getFlags` does not.

## Identity
One stable identifier for flags and events. Anonymous visitors: generate once and persist (cookie/localStorage). `x || uuid()` without writing it back is the classic killer.

## Power
`fx plan` sizes the test (two-sided 95%, 80% power) from baseline rate, relative `min_lift` and traffic, and pre-registers `per_arm`. `fx readout` returns `too_early` below it. If the days are longer than the human can wait, say so now and suggest a bigger lift or more rollout.

## Rehearsal-only traffic
`p` values in `drive.session` are for the rehearsal, not predictions. Use >= 0.3 for steps whose `expects` must be proven. Never drive production.
- **Every metric is proven**: its event must be in some step's `expects` (the guardrail too: list every event a step can emit, e.g. `["order_placed", "payment_failed"]`). An event the rehearsal truly cannot cause (a refund days later) goes in `"drive": {"unverified": {"refund_issued": "emitted by a nightly job"}}` and is reported as not rehearsed.
- **Bystanders**: `fx rehearse` also sends visitors (25% extra by default) who open only `drive.bystander_path` (default `/`) and never the exposure page. They must not be exposed. Set `bystander_path` to a page that does not show the change; `"bystanders": 0` turns it off (say why).
