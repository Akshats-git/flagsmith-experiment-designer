# The recorded demo run

One interactive Claude Code session on Flagsmith Cloud (project 56927), 2026-11-29, 12:19-12:47 IST. A person typed the prompt and approved both gates. Token figures are from `/cost` and match the sum of per-call usage in the session transcript (14 model calls). Nothing is estimated.

| | |
|---|---|
| Agent / model | Claude Code, claude-sonnet-5-5 (plus 1.2k input / 229 output tokens of claude-haiku-5-5 for housekeeping) |
| Flagsmith | Cloud: rehearsal = Development, production = Production |
| Prompt | see `docs/demo-script.md` (typed exactly) |
| Tokens (Sonnet 5.5) | input 34 · output 5,854 · cache read 734,757 · cache write 35,824 · **total 776,469** |
| Cost / model time / wall / turns | $0.2756 · 1 m 6 s of API time · 29 m wall (mostly tool time, Cloud waits and waiting for the human at the gates) · 3 user messages (prompt, plan approval, launch approval) · 14 model calls |
| Plan hash | `acf8e8dc1cbd` (stayed the same after instrumentation, so the receipt matched) |
| Dashboard | Development experiment 2194 (rehearsal) · Production experiment 2241, running at 10% |

The agent chose a 30% baseline and 400 visitors a day on its own and said both were guesses. At 10% rollout it reported that the test needs about 189 days, and it did not claim a result. No real visitors were served: the instrumented code was not deployed anywhere, and the live check used transient `flagsmith eval` probes.

## Transcript excerpt (tool output, trimmed)
```
rehearse (88 s):
{"ok":true,"plan":"acf8e8dc1cbd","experiment_id":2194,"checks":{
 "app_errors":"✓ 0 failed of 596 requests",
 "events_received":"✓ $flag_exposure, order_placed, payment_failed",
 "both_arms_exposed":"✓ control 91 / show_bar 109 (split p=0.203)",
 "identity_stable":"✓ 200 exposed identities for 200 visitors, 0 seen in two variants",
 "exposure_precise":"✓ 0 of 50 visitors who only opened / were exposed",
 "conversions_join_exposures":"✓ primary:order_placed/occurrence joined total 87; value:order_placed/mean joined total 2714.4; guardrail:payment_failed/occurrence joined total 9"},"receipt":true}

launch (after the human's yes at gate 2):
{"ok":true,"env":"production","experiment_id":2241,"status":"running","rollout_pct":10,"rehearsal":2194,
 "live":"✓ 34 of 290 probes enrolled (11.7%, planned 10%): control 18 / show_bar 16 (transient probes, after 18s)",
 "rollback":"node fx.mjs finish --env production --decision control --approve acf8e8dc1cbd"}
```

## What the first take taught us
An earlier take of the same prompt (plan `d7623e8007a1`, about 1.2 M tokens, includes the failed rollback attempts) found two bugs that the scripted runs missed, both fixed before this take:
- `fx launch` and `fx finish` crashed after the experiment had already changed state, because one failed `flagsmith eval` probe was parsed as `null`. Failed probes are now skipped (hence "290 probes" above).
- `fx rehearse` printed the sum of order values under a "mean" label. It now says "joined total".
