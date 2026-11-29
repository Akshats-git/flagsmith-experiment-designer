# flagsmith-experiment-designer

[![tests](https://github.com/Akshats-git/flagsmith-experiment-designer/actions/workflows/test.yml/badge.svg)](https://github.com/Akshats-git/flagsmith-experiment-designer/actions/workflows/test.yml)

**Measure twice, launch once.** An [Agent Skill](https://agentskills.io) that takes a coding agent from *"A/B test the free-shipping bar"* to a **correctly measured Flagsmith experiment running in production**. It refuses to launch until Flagsmith's own data proves the test records, then checks what production actually serves.

Built for **Toggle Wars, Track 4 (Flagsmith Agent Skills)**. It uses the Flagsmith CLI v2 for everything it can (`feature`, `environment`, `eval`, `config`), and `flagsmith api` for the Experimentation endpoints the CLI has no commands for.

> Other experiment skills ask you what to measure. This one reads your code, designs the measurement, **rehearses the real app against a non-production environment** before a single real user is enrolled, and **probes production after launch** to confirm the planned split is what users get.

## The problem

Most A/B tests fail *before the first visitor*, silently. Flagsmith ignores events it can't match, so the test just shows empty or wrong results a week later. The usual causes:

| Bug | What Flagsmith shows a week later | Caught by | Proven in |
|---|---|---|---|
| Visitor id regenerated on every request | 2× the exposures, 0 conversions joined | `map` (identity_risk) + rehearsal `identity_stable` | e2e, Cloud run |
| Exposure recorded on every request (middleware, layout) instead of where the variant is seen | Diluted arms, effect hidden | rehearsal `exposure_precise` (bystander visitors) | e2e |
| Conversions logged under a different id (anonymous before sign-in, account after) | Exposures fine, **0 conversions joined** | `map` (identity_switch) + rehearsal `conversions_join_exposures` | e2e, sign-in benchmark |
| Event name in a different case (`Order_Placed`) | Metric stays at 0 | `lint` (refuses to rehearse) | e2e |
| Guardrail event never sent to Flagsmith | Guardrail can't fire | rehearsal proves **every** metric, guardrail included | e2e, Cloud run |
| Unkeyed variant | Variant not counted at all | variants created with keys | benchmark (6 of 6 no-skill runs) |
| Code edited after the rehearsal | Launches something untested | launch refused (code hash covers source, templates, manifests) | e2e |
| Production serves something other than the plan | Wrong exposure from day one | live `flagsmith eval` probes after launch | e2e, Cloud run |
| Someone else's experiment on the same flag | Their test gets overwritten | launch refuses a foreign experiment | e2e |

## What the skill does

```
you: "A/B test the free-shipping progress bar in the cart."
 1 preflight   CLI v2, project, every environment with its warehouse status, suggested rehearsal + production keys
 2 map         read-only scan: SDK, identity sources (and switches), EXISTING analytics events (+ numeric fields), routes
 3 design      .fx/spec.json: exposure point file:line, primary metric (an event the app already sends),
               a value metric (mean), a guardrail (should not increase), sample size     >>> GATE 1 (plan hash)
 4 create      flag + KEYED variants + metrics + experiment at 0% in the rehearsal env
 5 instrument  minimal diff: experiment-flag read where the variant is seen, mirrored tracking, fail open, flush
 6 lint        static checks of the code against the plan
 7 rehearse    start the REAL app against the rehearsal env, drive 200 synthetic visitors + 50 bystanders, then
               check Flagsmith's own data: events received, both arms at the planned split (chi-square), no
               duplicated identities, no bystander exposed, every metric joined   -> receipt (plan hash + code hash)
 8 launch      production at the planned rollout. Refused without a receipt for THIS plan and UNCHANGED code.
               Then 300 transient `flagsmith eval` probes check the live enrolment and both arms   >>> GATE 2
 9 readout     honest verdict: collecting / too_early (pre-registered sample) / srm / guardrail_breach /
               inconclusive / winner (>=95% AND interval above zero)
10 finish      ship a winner only on a human decision, then probes confirm everyone gets it   >>> GATE 3
   status      where an interrupted experiment is and what to do next;   verify: re-run the live check
```

Everything runs through one script, [`scripts/fx.mjs`](skills/flagsmith-experiment-designer/scripts/fx.mjs) (Node 18+, no dependencies). Every command prints **one JSON line**, so the agent reads results instead of raw API payloads. `SKILL.md` is ~830 words; the rest loads on demand from `references/`.

## Verified on Flagsmith Cloud (Nov 28, 2026)

The scripted `fx` flow (no agent) against a Flagsmith Cloud project with Development as the rehearsal environment and Production, both with Flagsmith-managed warehouses:

| Step | Result |
|---|---|
| Rehearsal, app with the visitor-id bug | **refused**: 400 exposed identities for 200 visitors, 0 conversions joined (65 s) |
| Rehearsal, correct app | **passed**: 200/200 identities, control 101 / show_bar 99 (split p=0.89), 0 of 50 bystanders exposed, `order_placed` 104 joined, mean order value joined, guardrail `payment_failed` 11 joined (77 s) |
| Launch at 10% | running; live probes: **27 of 300 enrolled (9.0%)**, control 12 / show_bar 15, 6 s after launch |
| Finish → control | **300 of 300 probes get control** |

The Cloud run found two bugs that local testing missed, and both are fixed. `rehearse` refused to replace the idle experiment `create` had left. And Cloud can't `complete` a never-started experiment, so `rehearse` now deletes it. The managed warehouse received events within the same run, and the environment document showed no lag.

**Demo video (2:27, voiced and captioned): [YouTube](https://youtu.be/OozUSu-6OaE) ·** [demo.mp4](https://github.com/Akshats-git/flagsmith-experiment-designer/releases/download/v1.0-demo/demo.mp4), a captioned replay typeset from the recorded output of the run below (not a screen capture). Source: [demo-video/](demo-video/).

## One interactive run on Cloud (Nov 29, 2026)

A real Claude Code session (Sonnet 5.5) was given one sentence, and a person approved the plan and the launch. It fixed the visitor-id bug, wrote the plan, rehearsed in Development (200/200 identities, 0 of 50 bystanders exposed, all three metrics joined) and launched at 10% (live probes: 34 of 290 enrolled, 11.7%). **Total 776,469 tokens (output 5,854), $0.28, 14 model calls, 1 min of model time**, as reported by `/cost`. It also told the human that at 10% this test needs about 189 days, and that its 30% baseline was an assumption. Full record and trimmed output: [docs/demo-run.md](docs/demo-run.md). An earlier take of the same prompt found two bugs (a crash on a failed probe, a "mean" label that was a sum), fixed before this run.

## Results: with vs without the skill

Two scenarios, 3 runs per arm each (12 headless runs, Nov 28 evening). Same prompt, same model (Claude Sonnet 5.5), same local self-hosted Flagsmith, a fresh project per run, an objective 9-check grader ([`bench/grade.mjs`](bench/grade.mjs)). Both arms run in an isolated directory outside this repo, with the example's README removed so the agent can't read the planted bug's description.

| Scenario | arm | score /9 | turns | output tokens | total tokens processed | wall time | cost |
|---|---|---|---|---|---|---|---|
| **corner-shop** (visitor id never persisted) | **with skill** | **9** (9,9,9) | 12 | 4.4k | **0.53M** | **81 s** | **$0.24** |
| | without skill | 7 (7,7,7) | 42 | 17.0k | 2.76M | 318 s | $0.69 |
| **corner-shop-login** (ids differ across sign-in) | **with skill** | **9** (9,9,9) | 13 | 4.8k | **0.59M** | **91 s** | **$0.26** |
| | without skill | 6 (6,5,6) | 32 | 11.1k | 1.99M | 135 s | $0.53 |

Medians. Per-run tables: [`bench/results.md`](bench/results.md), [`bench/results-login.md`](bench/results-login.md).

**What this does and doesn't show**
- **The skill's win is not "it catches the cookie bug".** The no-skill agent persisted the visitor id and recorded exposures and orders in 6 of 6 runs, even with the example's README removed. It also kept using the anonymous id across sign-in in the login scenario.
- **What the no-skill agent got wrong** is what makes an experiment readable in Flagsmith:
  - **No value metric**, in 6 of 6 runs.
  - **Unkeyed variants** in 6 of 6 (Flagsmith doesn't count an unkeyed variant at all).
  - **No guardrail** in 2 of 3 login runs.
  - In 2 of 3 login runs it ended with **no running production experiment that had keyed variants**.
- **The score gap is partly by construction.** Four of the 9 checks (value metric, guardrail, keyed variants, traffic sent in non-production before launch) reward practices the skill teaches, and `conversions_join` returns "no running production experiment with keyed variants to test" for runs that failed those. The token, turn, time and cost differences are not by construction. Wall time on the login scenario is the weakest: the median gap is 135 s vs 91 s.
- **An earlier, superseded benchmark** (shop only, 5 runs per arm, with skill 8/8 and without 6/8) was run with the example README visible and without the `conversions_join` check. It's replaced by the table above and isn't reported.
- n = 3 per cell. These are directional, not statistical.

**Benchmark mistakes we found and fixed (all in git history)**
1. Our first comparison was **invalid**: the no-skill agent ran inside this repo's directory and read the skill. We caught it because its summary used our vocabulary, moved both arms to an isolated directory, and reran.
2. The example apps' READMEs, which describe the planted bug, were copied into the agent's folder. Now removed.
3. Our new `conversions_join` check stopped the app 1-2 s after driving traffic, before the SDK's 10 s periodic flush, so it wrongly failed apps without a flush-on-exit handler. It now waits for the flush. Results from before that fix were discarded.

**Read this before trusting the numbers**
- The prompt asks for "a Flagsmith Experimentation A/B test … with metrics", which favours the no-skill arm. With a looser prompt ("A/B test whether…") a first, single-run check had the no-skill agent skip Flagsmith Experimentation entirely (1/8); we don't count it.
- Two small demo apps, one model, local self-hosted Flagsmith. The prompt pre-authorises the production launch (no human in the loop). The grader is ours. Tokens are Claude Code's reported usage, mostly cache reads of the agent's own context. Reproduce: `bench/run-all.sh 3` (scenario 2: `FX_SCENARIO=login bench/run-all.sh 3`).

## Map to the Track 4 criteria

| Criterion | How |
|---|---|
| **Completes the whole job** | Ask → design → instrument → verify on the real app → production launch → live check → honest readout → finish, and `fx status` resumes an interrupted run. Not one command. |
| **Token efficiency** | `map`/`plan`/`lint`/`rehearse`/`launch` do the mechanical work and print one JSON line. One reference file per SDK, loaded on demand. Measured above (shop: 0.53M vs 2.76M total tokens, 4.4k vs 17.0k output; login: 0.59M vs 1.99M). |
| **Creative use of the CLI** | `flagsmith eval` as a **production probe**: 300 transient identities show the live enrolment and split without storing identities or sending exposures. `flagsmith api` as the Experimentation engine: metrics, experiments, rollout, exposures, results and the warehouse's *received event names*. `environment list` for preflight. `feature variant add --key` around CLI issue #126. The real app as the test harness. |
| **Safety around production** | Read-only until the plan hash is approved. Production is touched only via `launch`/`finish`. **Launch refused without a rehearsal receipt for this exact plan hash and unchanged code** (source, templates, manifests). Never takes over an experiment it didn't create. Experiments are created at 0%, with a small initial rollout, and the live split is verified right after launch. Fail-open instrumentation. Pre-registered sample size, so an early peek is `too_early`. A variant ships only if the readout says winner. Keys are never printed. |

## How Flagsmith is used

Flag with keyed variants. Per-environment metrics (occurrence / mean / guardrail with expected direction). Experiments with rollout and variant split, plus exposure and result computation. The warehouse's received-event list. The SDK's experiment flag + `trackEvent`. CLI evaluation for live checks. Delete Flagsmith and nothing works: the experiment *is* the output.

## Quickstart (from a clean clone, local Flagsmith, no account)

```bash
git clone https://github.com/Akshats-git/flagsmith-experiment-designer && cd flagsmith-experiment-designer
curl -fsSL https://get.flagsmith.com | sh                 # Flagsmith CLI v2
eval "$(bench/bootstrap-local.sh | grep '^export')"       # throwaway Flagsmith on :8000 (Docker)
npm install --prefix examples/corner-shop-reference && npm install --prefix examples/corner-shop-login-reference
tests/e2e_local.sh                                        # 24 checks, ~5 min; expected: "24 passed, 0 failed"
node --test tests/unit.test.mjs                           # 13 offline tests
```

To use it with an agent:
1. Copy `skills/flagsmith-experiment-designer/` to your repo's `.claude/skills/` (or your agent's skills folder).
2. Log in with `flagsmith login`, or set `FLAGSMITH_API_KEY`.
3. Bind the project with `flagsmith init`.
4. Enable a **Warehouse** (Environment Settings > Warehouse) on one non-production environment and on the production environment.
5. Ask: *"A/B test <your change>."*

Environment variables: `FLAGSMITH_API_URL` (self-hosted host root, e.g. `http://localhost:8000`), `FLAGSMITH_API_KEY[_host]` (master API key, for CI), `FLAGSMITH_BIN` (CLI path), `FX_STATE_DIR` (default `.fx`).

## Since the first benchmark (all covered by the e2e test)
- Rehearsal proves **every** metric, guardrail included. It used to check only the primary conversion.
- Bystander visitors catch exposures recorded before the variant is seen.
- `map` flags events tracked under different ids (anonymous vs signed in), and a second example app covers that case.
- Live production check with `flagsmith eval` probes after `launch` and `finish`, plus `fx verify`.
- `launch` refuses to take over an experiment it didn't create.
- The receipt's code hash covers templates and manifests, not only `.js/.py`.
- `lint`/`map` skip dot-directories. Before this, a skill installed in the app's `.claude/skills/` could satisfy 4 of 7 lint checks with its own source.
- `preflight` lists every environment with its warehouse status. `fx status` resumes.

## CLI / API quirks found while building
See [`references/cli-notes.md`](skills/flagsmith-experiment-designer/references/cli-notes.md):
- `flagsmith api` needs the full `api/v1/` path.
- `feature create --variants` drops keys (#126).
- A started experiment stays at 0% until `rollout` is PATCHed.
- A never-started experiment can't be completed, only deleted.
- Metric ids are per environment.
- A completed experiment can't restart.
- The warehouse's event-name list is cumulative.
- `eval` reasons reveal experiment enrolment.
- Self-hosted free organisations hold one project.

## Honest limits
- Rehearsal exercises the app **in a non-production environment with synthetic visitors**. It proves the wiring records and joins, not that the change helps. Rehearsal rates (`p` in `drive.session`) are not predictions.
- The approval gate binds a **plan hash**, but code can't tell a person from an agent typing it: the skill tells the agent to ask. What *is* enforced in code: the rehearsal receipt (plan + code hash), the verdict rule for shipping, the production-only-via-launch path, and the foreign-experiment refusal.
- `map` and `lint` are regex-based: JS/TS and Python, best effort. `map` says what it didn't find. Rehearsal drives plain HTTP (server-rendered apps). Browser-only SPAs and mobile apps need the same steps by hand.
- The live check costs ~300 SDK evaluations per run against your plan's API quota. Its enrolment band is binomial (±4σ), so it catches gross misconfiguration (0%, 100%, one arm missing), not a 1-point drift.
- Tested on Flagsmith 2.295 (self-hosted) and Flagsmith Cloud with the Node server SDK. Other SDKs have instrumentation notes, not tests.
- Not covered: cleanup of the flag after a decision (the skill hands off), RBAC.

## AI tools used
Built with Claude Code (Claude Fable 5.2, Opus 5.5 and Sonnet 5.5): research of the Flagsmith source, writing `fx.mjs`, the tests and the benchmark harness. The benchmark agents are headless Claude Code (Sonnet 5.5). Every test result and number above was run and read, not assumed.

## Layout
```
skills/flagsmith-experiment-designer/   SKILL.md, scripts/fx.mjs, references/
examples/corner-shop/                   demo app with the visitor-id bug (scenario 1)
examples/corner-shop-reference/         the same app, correctly instrumented (used by the e2e test)
examples/corner-shop-login/             sign-in before checkout, ids differ (scenario 2)
examples/corner-shop-login-reference/   the same app, one experiment id across sign-in
tests/                                  unit.test.mjs (offline), e2e_local.sh (local Flagsmith)
bench/                                  run-one.sh, run-all.sh, grade.mjs, results*.md
docs/                                   demo script and demo-run record
```
BSD-3-Clause.
