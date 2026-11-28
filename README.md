# flagsmith-experiment-designer

**Measure twice, launch once.** An [Agent Skill](https://agentskills.io) that takes a coding agent from *"A/B test the free-shipping bar"* to a **correctly measured Flagsmith experiment running in production**, and that refuses to launch until Flagsmith's own data proves the test records.

Built for **Toggle Wars, Track 4 (Flagsmith Agent Skills)**. Uses the Flagsmith CLI v2 for everything it can, and `flagsmith api` for the Experimentation endpoints the CLI has no commands for.

> Other experiment skills ask you what to measure. This one reads your code, designs the measurement, and **rehearses the real app against a non-production environment** before a single real user is enrolled.

## The problem

Most A/B tests fail *before the first visitor*, silently. Flagsmith ignores events it can't match, so a test with a wrong-case event name, an exposure recorded in the wrong place, or a visitor id that changes on every request just shows empty results a week later. The organisers list these as the classic killers. In our demo app the bug is one line:

```js
const uid = cookies.uid || randomUUID();   // never written back: every request is a new visitor
```

`fx rehearse` on that app: **400 exposed identities for 200 visitors and 0 conversions joined to exposures** → production launch refused.

## What the skill does

```
you: "A/B test the free-shipping progress bar in the cart."
 1 preflight   CLI v2, project, rehearsal + production environments, warehouses connected
 2 map         read-only scan: SDK, identity source, EXISTING analytics events (+ numeric fields), routes
 3 design      .fx/spec.json: exposure point file:line, primary metric (an event the app already sends),
               a value metric (mean), a guardrail (should not increase), sample size   >>> GATE 1 (plan hash)
 4 create      flag + KEYED variants + metrics + experiment at 0% in the rehearsal env
 5 instrument  minimal diff: experiment-flag read where the variant is seen, mirrored tracking, fail open, flush
 6 lint        static checks of the code against the plan
 7 rehearse    start the REAL app against the rehearsal env, drive 200 synthetic visitors, then check
               Flagsmith's own data: events received, both arms exposed at the planned split (chi-square),
               no duplicated identities, conversions joined to exposures  -> receipt (plan hash + code hash)
 8 launch      production at the planned rollout.  Refused without a receipt for THIS plan and UNCHANGED code
                                                                                     >>> GATE 2
 9 readout     honest verdict: collecting / too_early (pre-registered sample) / srm / guardrail_breach /
               inconclusive / winner (>=95% AND interval above zero)
10 finish      ship a winner only on a human decision                                >>> GATE 3
```

Everything runs through one script, [`scripts/fx.mjs`](skills/flagsmith-experiment-designer/scripts/fx.mjs) (Node 18+, no dependencies). Every command prints **one JSON line**, so the agent reads results instead of raw API payloads. `SKILL.md` is ~1.2k tokens; the rest loads on demand from `references/`.

## Results: with vs without the skill

Same prompt, same app, same model (Claude Sonnet 5.5), same local self-hosted Flagsmith, a fresh project per run, an **objective 8-check grader** (`bench/grade.mjs`), 5 runs per arm. Medians:

| | score /8 | turns | output tokens | total tokens processed | wall time | cost |
|---|---|---|---|---|---|---|
| **with skill** | **8** (8,8,8,8,8) | 16 | 5.7k | **0.71M** | **100 s** | **$0.28** |
| without skill | 6 (7,6,5,5,6) | 29 | 12.3k | 1.96M | 225 s | $0.61 |

With the skill the agent finished every run with a perfect score at about **2.8× fewer tokens, 2.2× less time, 2.2× lower cost**. Without it, agents missed the **value metric** in 5 of 5 runs, **keyed variants** in 4 of 5 and the **guardrail metric** in 2 of 5, i.e. the things that make an experiment readable (an unkeyed variant isn't counted in Flagsmith's results at all). Per-run table: [`bench/results.md`](bench/results.md).

The 8 checks: variants have keys · a value (mean) metric exists · a guardrail metric exists · production experiment running at the requested 10% · the agent sent traffic in non-production before launch · `$flag_exposure` reaches Flagsmith when the final app runs · `order_placed` reaches Flagsmith · the app persists a visitor id.

**Read this before trusting the numbers**
- The prompt asks for "a Flagsmith Experimentation A/B test … with metrics", which favours the no-skill arm. With a looser prompt ("A/B test whether…") a first, single-run check had the no-skill agent skip Flagsmith Experimentation entirely (1/8); we do not count it.
- Our first with/without comparison was **invalid**: the no-skill agent ran inside this repo's directory and read the skill. We caught it because its summary used our vocabulary, moved both arms to an isolated directory, and reran. The contaminated runs are not in the table.
- No-skill run 1's agent used background tasks, so its token counter covers only the final continuation and **understates** its usage (this favours the baseline).
- One demo app, one model, local self-hosted Flagsmith, the prompt pre-authorises the production launch (no human in the loop). The grader is ours. Tokens are Claude Code's reported usage, mostly cache reads of the agent's own context. Reproduce: `bench/run-all.sh 3`.

## Map to the Track 4 criteria

| Criterion | How |
|---|---|
| **Completes the whole job** | Ask → design → instrument → verify on the real app → production launch → honest readout → finish. Not one command. |
| **Token efficiency** | `map`/`plan`/`lint`/`rehearse` do the mechanical work and print one JSON line; one reference file per SDK, loaded on demand; measured above (0.71M vs 1.96M total, 5.7k vs 12.3k output). |
| **Creative use of the CLI** | `flagsmith api` as the Experimentation engine (no CLI commands exist): metrics, experiments, rollout, exposures, results and the warehouse's *received event names*; `feature variant add --key` around CLI issue #126; `git`/static scan for exposure points and existing analytics events; the real app as the test harness. |
| **Safety around production** | Read-only until the plan hash is approved · production only via `launch`/`finish` · **launch refused without a rehearsal receipt for this exact plan hash and unchanged code** · experiments created at 0% · small initial rollout · fail-open instrumentation · pre-registered sample size, so an early peek is `too_early` · a variant ships only if the readout says winner · keys never printed. |

## How Flagsmith is used

Flag with keyed variants, per-environment metrics (occurrence / mean / guardrail with expected direction), experiments with rollout and variant split, exposure and result computation, the warehouse's received-event list, and the SDK's experiment-flag + `trackEvent`. Delete Flagsmith and nothing works: the experiment *is* the output.

## Quickstart (from a clean clone, local Flagsmith, no account)

```bash
git clone <this repo> && cd flagsmith-experiment-designer
curl -fsSL https://get.flagsmith.com | sh                 # Flagsmith CLI v2
eval "$(bench/bootstrap-local.sh | grep '^export')"       # throwaway Flagsmith on :8000 (Docker)
npm install --prefix examples/corner-shop-reference
tests/e2e_local.sh                                        # 14 checks, ~3 min; expected: "14 passed, 0 failed"
node --test tests/unit.test.mjs                           # 9 offline tests
```

Use it with an agent: copy `skills/flagsmith-experiment-designer/` to your repo's `.claude/skills/` (or your agent's skills folder), log in (`flagsmith login`, or `FLAGSMITH_API_KEY`), bind the project (`flagsmith init`), enable a **Warehouse** (Environment Settings > Warehouse) on a non-production and the production environment, then ask: *"A/B test <your change>."*

Environment variables: `FLAGSMITH_API_URL` (self-hosted host root, e.g. `http://localhost:8000`), `FLAGSMITH_API_KEY[_host]` (master API key, for CI), `FLAGSMITH_BIN` (CLI path), `FX_STATE_DIR` (default `.fx`).

## CLI / API quirks found while building
See [`references/cli-notes.md`](skills/flagsmith-experiment-designer/references/cli-notes.md): `flagsmith api` needs the full `api/v1/` path; `feature create --variants` drops keys (#126); a started experiment stays at 0% until `rollout` is PATCHed; metric ids are per environment; a completed experiment can't restart; the warehouse's event-name list is cumulative (so `fx` waits on `total_events_received` instead); self-hosted free organisations hold one project.

## Honest limits
- Rehearsal exercises the app **in a non-production environment with synthetic visitors**: it proves the wiring records and joins, not that the change helps. Rehearsal rates (`p` in `drive.session`) are not predictions.
- The approval gate binds a **plan hash**, but code cannot tell a person from an agent typing it: the skill tells the agent to ask. What *is* enforced in code: the rehearsal receipt (plan + code hash), the verdict rule for shipping, and the production-only-via-launch path.
- `map` is regex-based: JS/TS and Python, best effort, and it says what it did not find. Rehearsal drives plain HTTP (server-rendered apps); browser-only SPAs need the same steps by hand.
- Tested on Flagsmith 2.295 (self-hosted) with the Node server SDK. Other SDKs have instrumentation notes, not tests.
- Not covered: cleanup of the flag after a decision (the skill hands off), RBAC.

## AI tools used
Built with Claude Code (Claude Fable 5.2, Opus 5.5 and Sonnet 5.5): research of the Flagsmith source, writing `fx.mjs`, the tests and the benchmark harness. The benchmark agents are headless Claude Code (Sonnet 5.5). Every design decision, test result and number above was run and read, not assumed.

## Layout
```
skills/flagsmith-experiment-designer/   SKILL.md, scripts/fx.mjs, references/
examples/corner-shop/                   demo app with the identity bug
examples/corner-shop-reference/         the same app, correctly instrumented (used by the e2e test)
tests/                                  unit.test.mjs (offline), e2e_local.sh (local Flagsmith)
bench/                                  run-one.sh, run-all.sh, grade.mjs, results.md
docs/                                   demo notes
```
BSD-3-Clause.
