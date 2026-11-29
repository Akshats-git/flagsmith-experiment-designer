---
name: flagsmith-experiment-designer
description: Design, verify and launch a Flagsmith A/B experiment from a plain-English ask ("A/B test the free-shipping bar"). Reads the code to choose the exposure point, identity, and metrics (reusing events the app already tracks, plus a value metric and a guardrail), instruments it, REHEARSES the real app against a non-production environment, and only launches production when Flagsmith's own data shows the test records correctly. Use for A/B test, experiment, exposure, conversion event, metric, guardrail, "will this test record anything", experiment readout. Flagsmith CLI v2.
license: BSD-3-Clause
compatibility: Flagsmith CLI v2+ (logged in or FLAGSMITH_API_KEY), Node 18+, git. Two environments with a connected warehouse (rehearsal + production). Cloud or self-hosted.
metadata:
  author: toggle-wars-2026
---

# Flagsmith experiment designer: measure twice, launch once

You design the measurement, prove it records, then launch. `fx` = `node <skill>/scripts/fx.mjs`, run from the app repo root. Every `fx` command prints **one JSON line**. `"ok":false` means stop: show `error` and `hint` to the human verbatim and do not work around it. Never print API keys. Never edit `.fx/receipt.json`.

## Steps

1. **Preflight** `fx preflight` (read-only). Needs CLI v2, a bound project, and a **rehearsal** environment (non-production, e.g. Development) plus the **production** environment, both with warehouse `connected`. It lists every environment and suggests the two client-side keys. If not ok, say how (Environment Settings > Warehouse > Enable) and stop. Resuming later? `fx status` says where things are and what is next.
2. **Map** `fx map --hint <words from the ask>` (read-only). It returns SDK, identity expressions, existing analytics events (with numeric value keys), routes, render candidates. Read only the files it points at. If `identity_risk` is set, fix it first (persist the id: cookie/storage), because an id that changes per request makes exposures and conversions unjoinable. If `identity_switch` is set (events logged under an anonymous id and an account id), pick ONE experiment identity, the one that exists at the exposure point and survives sign-in, and use it for the exposure and every Flagsmith event.
3. **Design** Write `.fx/spec.json` (schema and metric rules: `references/metrics.md`). Choose: exposure point `file:line` where the variant is *seen* (not where it is fetched); primary metric = an event the app **already tracks**; one `mean` value metric if the event has a numeric field; one guardrail (`not_increase`) for a harm. Add `power` (baseline rate, min_lift, daily_visitors), `app` (how to start the real app) and `drive.session` (first step = the exposure page, later steps carry `p` and `expects`; every metric's event, the guardrail too, must be in some step's `expects`). Then `fx plan` and show the human the hash, hypothesis, exposure point, metrics and sample size. **GATE 1: wait for an explicit yes.**
4. **Create** `fx create --env rehearsal` (flag, keyed variants, metrics, experiment at 0%, nothing is served).
5. **Instrument** Follow `references/instrument-node.md` (other SDKs: `references/instrument-other.md`). Minimal diff: init with events enabled; read the **experiment** flag where the variant is seen and branch on `flag.variant`; mirror the app's existing tracking calls to Flagsmith under the same identity; fail open to control; flush on exit. Event names must equal the metrics' exactly.
6. **Lint** `fx lint`. Fix every ✗.
7. **Rehearse** `fx rehearse`. It starts the real app against the rehearsal environment, drives synthetic visitors through it, and checks Flagsmith's own data: all event names received, both arms exposed with the planned split, no duplicate identities, no bystanders exposed (visitors who never open the exposure page), every metric joined to exposures. Pass writes a receipt for this plan and this code. It takes 1-3 minutes: run it with a tool timeout of at least 300 s. A ✗ names the cause: fix, then run it again; an interrupted run is cleaned up automatically.
8. **Launch** Show the human the passing rehearsal and the production rollout %. **GATE 2: explicit yes**, then `fx launch --approve <hash>`. It refuses without a receipt for this exact plan and unchanged code, and won't touch an experiment it didn't create. It then checks what production really serves with transient `flagsmith eval` probes (no identities stored, no exposures sent). Report the `live` line and the rollback line. `fx verify` repeats the live check any time.
9. **Readout** (later, when the planned sample size is reached) `fx readout --refresh`. Report the verdict in plain words. `collecting`, `too_early`, `inconclusive`: say so and stop; never call a winner early. `srm`: do not trust it. `guardrail_breach`: show it. For `incomplete_results`, report the missing guardrail evidence and hold the variant rollout.
10. **Finish** only on a human's decision. **GATE 3:** `fx finish --decision <variant|control|disable> --approve <hash>`. Shipping a variant needs `readout` = winner. Then hand off flag cleanup (remove the flag and losing branch in a PR; archive after merge).

## Rules
- Writes happen only after the human approved the plan hash. The agent must not approve for them.
- Production is touched only by `fx launch` and `fx finish`. Start small (`rollout_pct`).
- A completed experiment cannot restart: each rehearsal makes a fresh one.
- Output is small on purpose; don't dump raw API JSON. CLI/API quirks: `references/cli-notes.md`.
