Scenario: shop

| | runs | score /9 | turns | output tokens | total tokens processed | wall time (s) | cost (USD) |
|---|---|---|---|---|---|---|---|
| **with skill** (median) | 3 | 9 | 12 | 4,415 | 533,871 | 81 | 0.24 |
| **without skill** (median) | 3 | 7 | 42 | 17,028 | 2,758,609 | 318 | 0.69 |

Per run:

| mode | n | score | turns | output tok | total tok | secs | failed checks |
|---|---|---|---|---|---|---|---|
| with | 1 | 9 | 12 | 4,369 | 531,010 | 80 | - |
| with | 2 | 9 | 12 | 4,415 | 534,101 | 81 | - |
| with | 3 | 9 | 12 | 4,453 | 533,871 | 87 | - |
| without | 1 | 7 | 26 | 11,795 | 1,775,218 | 278 | variants_keyed (1 variants); value_metric (occurrence,occurrence) |
| without | 2 | 7 | 44 | 17,137 | 3,193,362 | 318 | variants_keyed (1 variants); value_metric (occurrence,occurrence) |
| without | 3 | 7 | 42 | 17,028 | 2,758,609 | 409 | variants_keyed (1 variants); value_metric (occurrence,occurrence) |
