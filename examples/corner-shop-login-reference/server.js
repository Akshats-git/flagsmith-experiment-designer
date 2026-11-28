import http from 'node:http';
import { randomUUID, createHash } from 'node:crypto';
import { track } from './analytics.js';
import { flagsmith } from './flags.js';

const CART = [
  { name: 'Green tea (250g)', price: 12.5, qty: 2 },
  { name: 'Oat biscuits', price: 6.2, qty: 1 },
];
const FREE_SHIPPING_AT = 40;
const total = CART.reduce((s, i) => s + i.price * i.qty, 0);

const parseCookies = (h = '') =>
  Object.fromEntries(h.split(';').map((s) => s.trim().split('=')).filter((a) => a[0]));
const readBody = (req) => new Promise((ok) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => ok(new URLSearchParams(b))); });
// demo accounts: the account id is derived from the e-mail address
const accountFor = (email) => 'acct_' + createHash('sha256').update(email).digest('hex').slice(0, 10);

function cartPage(signedIn, showBar) {
  const rows = CART.map((i) => `<li>${i.qty} × ${i.name} <b>£${(i.price * i.qty).toFixed(2)}</b></li>`).join('');
  const gap = Math.max(0, FREE_SHIPPING_AT - total);
  return `<!doctype html><title>Cart</title><h1>Your cart</h1><ul>${rows}</ul>
<p>Total £${total.toFixed(2)}. ${gap > 0 ? `Add £${gap.toFixed(2)} for free shipping.` : 'You get free shipping.'}</p>
${showBar ? `<progress max="${FREE_SHIPPING_AT}" value="${Math.min(total, FREE_SHIPPING_AT)}"></progress>` : ''}
${signedIn ? '<form method="post" action="/checkout"><button>Checkout</button></form>'
    : '<form method="post" action="/login"><input name="email" placeholder="e-mail"><button>Sign in to check out</button></form>'}`;
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const cookies = parseCookies(req.headers.cookie);
    // anonymous visitor id: kept for the whole visit, also after sign-in
    const anonId = cookies.anon || randomUUID();
    const setCookies = cookies.anon ? [] : [`anon=${anonId}; Path=/; HttpOnly; SameSite=Lax`];
    const userId = cookies.account || null;

    if (url.pathname === '/cart') {
      track('cart_viewed', { anonId, userId });
      let showBar = false;
      try {
        // the experiment identity is the anonymous id: it exists here and survives sign-in
        const flag = await flagsmith.getExperimentFlag('cart_progress_bar', anonId);
        showBar = flag.variant === 'show_bar';
      } catch {
        showBar = false; // Flagsmith unreachable: serve control
      }
      res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': setCookies });
      return res.end(cartPage(!!userId, showBar));
    }
    if (url.pathname === '/login' && req.method === 'POST') {
      const email = (await readBody(req)).get('email') || `${anonId}@example.com`;
      const account = accountFor(email);
      track('signed_in', { userId: account });
      res.writeHead(303, { location: '/cart', 'set-cookie': [...setCookies, `account=${account}; Path=/; HttpOnly; SameSite=Lax`] });
      return res.end();
    }
    if (url.pathname === '/checkout' && req.method === 'POST') {
      if (!userId) { res.writeHead(303, { location: '/cart' }); return res.end(); }
      if (Math.random() < 0.08) {
        track('payment_failed', { userId, anonId });
        res.writeHead(402);
        return res.end('payment failed');
      }
      track('order_placed', { userId, anonId, amount: total });
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end('<h1>Thanks for your order</h1>');
    }
    res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': setCookies });
    res.end('<a href="/cart">Cart</a>');
  })
  .listen(process.env.PORT || 3000);
