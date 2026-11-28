| | runs | score /8 | turns | output tokens | total tokens processed | wall time (s) | cost (USD) |
|---|---|---|---|---|---|---|---|
| **with skill** (median) | 5 | 8 | 16 | 5,717 | 708,559 | 100 | 0.28 |
| **without skill** (median) | 5 | 6 | 29 | 12,342 | 1,961,109 | 225 | 0.61 |

Per run:

| mode | n | score | turns | output tok | total tok | secs | failed checks |
|---|---|---|---|---|---|---|---|
| with | 1 | 8 | 15 | 5,549 | 650,684 | 95 | - |
| with | 2 | 8 | 16 | 6,013 | 813,785 | 105 | - |
| with | 3 | 8 | 16 | 5,717 | 708,559 | 98 | - |
| with | 4 | 8 | 14 | 5,396 | 642,692 | 103 | - |
| with | 5 | 8 | 16 | 5,988 | 765,867 | 100 | - |
| without | 1 | 7 | 1 | 171 | 91,662 | 489 | value_metric (occurrence,occurrence) |
| without | 2 | 6 | 36 | 12,342 | 2,409,741 | 177 | variants_keyed (1 variants); value_metric (occurrence,occurrence) |
| without | 3 | 5 | 36 | 15,771 | 2,605,649 | 323 | variants_keyed (1 variants); value_metric (occurrence); guardrail_metric (order_placed) |
| without | 4 | 5 | 27 | 12,131 | 1,856,120 | 225 | variants_keyed (1 variants); value_metric (occurrence); guardrail_metric (order_placed) |
| without | 5 | 6 | 29 | 14,760 | 1,961,109 | 199 | variants_keyed (1 variants); value_metric (occurrence,occurrence) |
