# Demo video script (2:30-3:00)

## Before recording (off camera)
```bash
export PATH=$HOME/.local/bin:$PATH
rm -rf ~/demo && mkdir -p ~/demo && cp -r examples/corner-shop ~/demo/ && cd ~/demo/corner-shop
mkdir -p .claude/skills && cp -r <repo>/skills/flagsmith-experiment-designer .claude/skills/
git init -q && git add -A && git commit -qm start          # so the agent's diff is easy to show
flagsmith login                                           # or export FLAGSMITH_API_KEY_api_flagsmith_com=<key>
flagsmith init --project <project id> --environment <Development client-side key>
```
Both environments need a connected warehouse (Environment Settings > Warehouse). Have three browser tabs ready: Flagsmith **Features** (Development), **Experiments** (Development), **Experiments** (Production). Start `claude` in `~/demo/corner-shop`. Never put a key on screen.

## The prompt (type it exactly)
> A/B test the free-shipping progress bar in the cart: does showing shoppers how close they are to free shipping raise completed orders? Rehearse in Development, then launch to 10% of Production.

Answer **yes** at GATE 1 (plan) and GATE 2 (launch). At the end, run `/cost` and keep that screen for the numbers card.

## Shot list
| Time | On screen | Say (short) |
|---|---|---|
| 0:00-0:15 | A Flagsmith results page with nothing joined (or the rehearsal refusal on the unfixed app: `400 exposed identities for 200 visitors, 0 conversions joined`) | "Most A/B tests fail before the first visitor, and you find out a week later." |
| 0:15-0:25 | Typing the prompt | "One sentence. The skill does the rest." |
| 0:25-0:55 | `map` output: `identity_risk` at `server.js:27`, existing `order_placed` event with `amount`; then the plan card: exposure point, primary / value / guardrail metrics, sample size, plan hash. **GATE 1** | "It reads the code: the visitor id is never saved, so nothing would join. It reuses the shop's own events as metrics and sizes the test." |
| 0:55-1:20 | Flagsmith **Features**: `cart_progress_bar` with the keyed variant; **Experiments** (Development) with 3 metrics. Code diff (~15 lines). `lint` all ✓ | "Flag, keyed variants, metrics: created at 0%. Minimal diff." |
| 1:20-1:55 | `fx rehearse` line by line: 200/200 identities, both arms, **0 of 50 bystanders exposed**, every metric joined incl. the guardrail → receipt. Development experiment page showing exposures. | "It runs the real app against Development with synthetic shoppers and reads Flagsmith's own data. Pass gives a receipt for this plan and this code." |
| 1:55-2:20 | **GATE 2** → `fx launch`: `live ✓ N of 300 probes enrolled (~10%)`, rollback line. Production Experiments page: running at 10%. | "Launch is refused without the receipt. Then it probes production with flagsmith eval to confirm 10% really get the test." |
| 2:20-2:50 | Numbers card: this run's tokens (from `/cost`), with vs without skill (shop: 9/9 vs 7/9 checks, 0.53M vs 2.76M tokens; login: 9/9 vs 6/9, 0.59M vs 1.99M; medians of 3 runs, see README), "caught in e2e: visitor id, over-exposure, sign-in id switch, case typo" | "Built for Flagsmith's experimentation skill slot. Numbers and caveats in the README." |

Cut the waits (rehearsal ~60-80 s) but keep a timestamp visible so it's clear nothing was faked.

## Afterwards
Fill in `docs/demo-run.md` (tokens from `/cost`, the plan hash, the `rehearse` and `launch` lines, dashboard links). Then roll production back if you don't want it running: `node .claude/skills/flagsmith-experiment-designer/scripts/fx.mjs finish --env production --decision control --approve <hash>`.
