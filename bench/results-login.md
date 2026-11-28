Scenario: login

| | runs | score /9 | turns | output tokens | total tokens processed | wall time (s) | cost (USD) |
|---|---|---|---|---|---|---|---|
| **with skill** (median) | 3 | 9 | 13 | 4,833 | 594,799 | 91 | 0.26 |
| **without skill** (median) | 3 | 6 | 32 | 11,056 | 1,991,814 | 135 | 0.53 |

Per run:

| mode | n | score | turns | output tok | total tok | secs | failed checks |
|---|---|---|---|---|---|---|---|
| with | 1 | 9 | 11 | 4,126 | 475,269 | 91 | - |
| with | 2 | 9 | 13 | 5,100 | 601,973 | 87 | - |
| with | 3 | 9 | 13 | 4,833 | 594,799 | 93 | - |
| without | 1 | 6 | 41 | 18,380 | 2,937,396 | 313 | variants_keyed (2 variants); value_metric (occurrence,occurrence); conversions_join (no running production experiment with keyed variants to test) |
| without | 2 | 5 | 25 | 11,056 | 1,643,372 | 135 | variants_keyed (2 variants); value_metric (occurrence); guardrail_metric (order_placed); conversions_join (no running production experiment with keyed variants to test) |
| without | 3 | 6 | 32 | 10,977 | 1,991,814 | 115 | variants_keyed (1 variants); value_metric (occurrence); guardrail_metric (order_placed) |
