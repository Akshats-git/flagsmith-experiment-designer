# corner-shop-login

The harder scenario. Same shop, but shoppers sign in before checkout. Flagsmith is **not** installed.
The visitor id is persisted correctly this time (cookie `anon`), so the classic "new id per request" bug is absent.
The trap is subtler: the existing analytics logs `cart_viewed` under the anonymous id and `order_placed` /
`payment_failed` under the **account id**. Record the exposure on the cart page under the anonymous id, mirror the
orders under the account id the app logs them with, and Flagsmith will never join a single conversion to an exposure.
The fix is one id for the exposure and every metric (the anonymous id, which exists on the cart page and survives sign-in).

Run: `PORT=3000 node server.js`  ·  Pages: `/cart`, `POST /login` (form field `email`), `POST /checkout` (needs sign-in).
