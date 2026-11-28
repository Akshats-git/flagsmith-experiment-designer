# CLI / API notes (found while building; CLI v2.0.0, Flagsmith 2.295.x)
- No experiment, metric or exposure commands exist: use `flagsmith api api/v1/...`. **The path needs the `api/v1/` prefix** (without it: 405).
- `feature create --variants` drops each variant's `key` (CLI issue #126): create the feature, then `feature variant add <flag> --value v --key k --weight 0`. Unkeyed variants are not counted in experiments.
- Creating an experiment leaves it `created`; `start/` makes it `running` but rollout stays 0: raise it with PATCH `experiments/<id>/rollout/` (full body: percentage, control value, per-variant `percentage_allocation`).
- Metrics and experiments are per environment, so their ids differ (dev 1, prod 2). Resolve ids per environment.
- A completed experiment cannot be restarted; one open experiment per flag. `fx rehearse` therefore creates a fresh experiment each run and completes it afterwards.
- Exposures/results refresh at most once per 5 minutes per experiment; both compute in ~15 s on a few hundred identities.
- `warehouse-connections/<id>/events/` lists distinct event names received (cumulative: a name seen in the past still shows). `total_events_received` on the connection is what `fx rehearse` watches to know this run's events landed.
- Self-hosted warehouse: `{"warehouse_type":"postgres","config":{"source":"flagsmith_database"}}` (the `flagsmith` type is Cloud-only).
- `flagsmith api` error bodies are printed before the CLI's own error line: read both.

- A never-started experiment cannot be completed (`/complete/` returns 400); delete it instead (`DELETE .../experiments/<id>/`). `fx rehearse` does this for the idle experiment `fx create` leaves.
- Flagsmith Cloud (verified Nov 28): the managed warehouse received rehearsal events within the same run; a 200-visitor rehearsal takes about 50-65 s end to end.
- `flagsmith eval <flag> --identity <id> -e <client key> --json` is transient by default (no identity stored, no exposure sent) and reports `variant` and `reason`: `DEFAULT` = not enrolled, `TARGETING_MATCH; segment=experiment-<id>-rollout` = enrolled in control, `SPLIT; weight=..` = enrolled in a variant. After `complete` with control every identity gets `STATIC` control; with a variant, `SPLIT` to that variant. `fx launch`/`finish`/`verify` sample 300 such probes to check what production really serves.
- Creating an experiment needs `experiment_rollout` in the POST body even at 0%.
