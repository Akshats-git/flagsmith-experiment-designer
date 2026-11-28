Scenario: login

| | runs | score /9 | turns | output tokens | total tokens processed | wall time (s) | cost (USD) |
|---|---|---|---|---|---|---|---|
| **with skill** (median) | 3 | 9 | 12 | 4,936 | 546,210 | 98 | 0.26 |
| **without skill** (median) | 3 | 6 | 33 | 13,602 | 2,314,071 | 257 | 0.62 |

Per run:

| mode | n | score | turns | output tok | total tok | secs | failed checks |
|---|---|---|---|---|---|---|---|
| with | 1 | 9 | 12 | 4,936 | 546,210 | 98 | - |
| with | 2 | 9 | 12 | 4,613 | 536,473 | 85 | - |
| with | 3 | 9 | 13 | 5,453 | 603,843 | 101 | - |
| without | 1 | 6 | 33 | 13,534 | 2,314,071 | 257 | variants_keyed (1 variants); value_metric (occurrence); guardrail_metric (order_placed) |
| without | 2 | 7 | 42 | 19,757 | 3,153,819 | 926 | value_metric (occurrence,occurrence); conversions_join (0 exposed, 0 orders joined to an exposure) |
| without | 3 | 6 | 29 | 13,602 | 1,882,963 | 173 | variants_keyed (1 variants); value_metric (occurrence,occurrence); conversions_join (0 exposed, 0 orders joined to an exposure) |
