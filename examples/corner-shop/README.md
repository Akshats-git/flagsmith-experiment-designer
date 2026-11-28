# corner-shop

A tiny server-rendered shop (no framework) used to demo and test `flagsmith-experiment-designer`.
It starts with Flagsmith **not** installed, an existing `track()` analytics helper, and one realistic bug:
`const uid = cookies.uid || randomUUID()` never sets the cookie, so every request is a new visitor.

Run: `PORT=3000 node server.js`  ·  Pages: `/cart`, `POST /checkout`.
`../corner-shop-reference/` holds a hand-instrumented copy, used by the e2e test to prove the skill's gates pass on a good implementation.
