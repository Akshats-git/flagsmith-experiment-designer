import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { track } from './analytics.js';

const CART = [
  { name: 'Green tea (250g)', price: 12.5, qty: 2 },
  { name: 'Oat biscuits', price: 6.2, qty: 1 },
];
const FREE_SHIPPING_AT = 40;
const total = CART.reduce((s, i) => s + i.price * i.qty, 0);

const parseCookies = (h = '') =>
  Object.fromEntries(h.split(';').map((s) => s.trim().split('=')).filter((a) => a[0]));

function cartPage() {
  const rows = CART.map((i) => `<li>${i.qty} × ${i.name} <b>£${(i.price * i.qty).toFixed(2)}</b></li>`).join('');
  const gap = Math.max(0, FREE_SHIPPING_AT - total);
  return `<!doctype html><title>Cart</title><h1>Your cart</h1><ul>${rows}</ul>
<p>Total £${total.toFixed(2)}. ${gap > 0 ? `Add £${gap.toFixed(2)} for free shipping.` : 'You get free shipping.'}</p>
<form method="post" action="/checkout"><button>Checkout</button></form>`;
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const cookies = parseCookies(req.headers.cookie);
    const uid = cookies.uid || randomUUID();

    if (url.pathname === '/cart') {
      track('cart_viewed', { uid });
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(cartPage());
    }
    if (url.pathname === '/checkout' && req.method === 'POST') {
      if (Math.random() < 0.08) {
        track('payment_failed', { uid });
        res.writeHead(402);
        return res.end('payment failed');
      }
      track('order_placed', { uid, amount: total });
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end('<h1>Thanks for your order</h1>');
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<a href="/cart">Cart</a>');
  })
  .listen(process.env.PORT || 3000);
