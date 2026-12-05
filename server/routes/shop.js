'use strict';
// Customer-side: cart, favourites, orders, purchase history, own reviews, notifications, payments.
const config = require('../config');
const { db } = require('../db');
const { HttpError, bad, route, str } = require('../http');
const { requireUser } = require('../auth');
const orders = require('../services/orders');
const esewa = require('../services/esewa');
const geo = require('../services/geo');
const { PRODUCT_SELECT, shape } = require('./catalog');

// ----- cart -----
route('GET', '/api/cart', (ctx) => orders.cartDetails(requireUser(ctx).id, ctx.query.district));
route('POST', '/api/cart', (ctx) => {
  const u = requireUser(ctx);
  if (u.role !== 'customer') throw new HttpError(403, 'Only customer accounts can shop. Log in with a customer account.');
  const pid = Number(ctx.body.product_id), qty = Math.max(1, Math.min(20, Number(ctx.body.qty) || 1));
  const p = db.prepare(`SELECT p.id,p.stock FROM products p JOIN sellers s ON s.id=p.seller_id WHERE p.id=? AND p.active=1 AND s.status='approved'`).get(pid);
  if (!p) throw new HttpError(404, 'Product not found');
  const cur = db.prepare('SELECT qty FROM cart_items WHERE user_id=? AND product_id=?').get(u.id, pid);
  const next = Math.min(20, (cur ? cur.qty : 0) + qty);
  if (p.stock <= 0) throw bad('Sorry, this product is out of stock');
  if (next > p.stock) throw bad(`Only ${p.stock} left in stock`);
  db.prepare(`INSERT INTO cart_items (user_id,product_id,qty) VALUES (?,?,?) ON CONFLICT(user_id,product_id) DO UPDATE SET qty=excluded.qty, updated_at=datetime('now')`).run(u.id, pid, next);
  return orders.cartDetails(u.id, ctx.query.district);
});
route('PUT', '/api/cart/:pid', (ctx) => {
  const u = requireUser(ctx);
  const qty = Number(ctx.body.qty);
  if (!Number.isInteger(qty) || qty < 0 || qty > 20) throw bad('Quantity must be between 0 and 20');
  const p = db.prepare('SELECT stock FROM products WHERE id=?').get(ctx.params.pid);
  if (!p) throw new HttpError(404, 'Product not found');
  if (qty > p.stock) throw bad(`Only ${p.stock} left in stock`);
  if (qty === 0) db.prepare('DELETE FROM cart_items WHERE user_id=? AND product_id=?').run(u.id, ctx.params.pid);
  else db.prepare(`UPDATE cart_items SET qty=?, updated_at=datetime('now') WHERE user_id=? AND product_id=?`).run(qty, u.id, ctx.params.pid);
  return orders.cartDetails(u.id, ctx.query.district);
});
route('DELETE', '/api/cart/:pid', (ctx) => {
  const u = requireUser(ctx);
  db.prepare('DELETE FROM cart_items WHERE user_id=? AND product_id=?').run(u.id, ctx.params.pid);
  return orders.cartDetails(u.id, ctx.query.district);
});

// ----- favourites -----
route('GET', '/api/wishlist', (ctx) => {
  const u = requireUser(ctx);
  return { items: db.prepare(PRODUCT_SELECT + ` JOIN wishlist w ON w.product_id=p.id WHERE w.user_id=? AND p.active=1 ORDER BY w.created_at DESC`).all(u.id).map(shape) };
});
route('GET', '/api/wishlist/ids', (ctx) => {
  const u = requireUser(ctx);
  return { ids: db.prepare('SELECT product_id FROM wishlist WHERE user_id=?').all(u.id).map((r) => r.product_id) };
});
route('POST', '/api/wishlist/:pid', (ctx) => {
  const u = requireUser(ctx);
  if (!db.prepare('SELECT 1 FROM products WHERE id=?').get(ctx.params.pid)) throw new HttpError(404, 'Product not found');
  const has = db.prepare('SELECT 1 FROM wishlist WHERE user_id=? AND product_id=?').get(u.id, ctx.params.pid);
  if (has) db.prepare('DELETE FROM wishlist WHERE user_id=? AND product_id=?').run(u.id, ctx.params.pid);
  else db.prepare('INSERT INTO wishlist (user_id,product_id) VALUES (?,?)').run(u.id, ctx.params.pid);
  return { wished: !has };
});

// ----- orders -----
route('POST', '/api/orders', (ctx) => {
  const u = requireUser(ctx);
  if (u.role !== 'customer') throw new HttpError(403, 'Only customer accounts can place orders');
  const out = orders.createOrder(u, ctx.body, ctx.req);
  if (ctx.body.save_address) {  // "save this address to my profile" checkbox
    const o = out.order;
    db.prepare(`UPDATE users SET province=?,district=?,municipality=?,ward=?,address=?,landmark=?,map_url=COALESCE(?,map_url) WHERE id=?`)
      .run(o.province, o.district, o.municipality, o.ward, o.address, o.landmark, o.map_url, u.id);
  }
  return { status: 201, body: out };
});
route('GET', '/api/orders', (ctx) => {
  const u = requireUser(ctx);
  return { orders: db.prepare('SELECT id FROM orders WHERE user_id=? ORDER BY id DESC').all(u.id).map((r) => orders.orderFull(r.id, u)) };
});
route('GET', '/api/orders/:id', (ctx) => {
  const u = requireUser(ctx);
  const o = orders.orderFull(ctx.params.id, u);
  if (!o || (o.user_id !== u.id && u.role !== 'admin')) throw new HttpError(404, 'Order not found');
  return { order: o };
});
route('POST', '/api/orders/:id/cancel', (ctx) => {
  const u = requireUser(ctx);
  const o = db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(ctx.params.id, u.id);
  if (!o) throw new HttpError(404, 'Order not found');
  if (!['awaiting_payment', 'pending', 'confirmed'].includes(o.status)) throw bad('This order can no longer be cancelled');
  orders.cancelOrder(o.id, str(ctx.body.reason, 200) || 'Cancelled by customer', u);
  return { order: orders.orderFull(o.id, u) };
});
// retry eSewa payment for an order that is still awaiting payment
route('POST', '/api/orders/:id/pay', (ctx) => {
  const u = requireUser(ctx);
  const o = orders.orderFull(ctx.params.id, u);
  if (!o || o.user_id !== u.id) throw new HttpError(404, 'Order not found');
  if (o.status !== 'awaiting_payment') throw bad('This order does not need payment');
  return { payment: orders.startPayment(o, ctx.req) };
});

// ----- purchase history + own reviews (account hub) -----
route('GET', '/api/me/purchases', (ctx) => {
  const u = requireUser(ctx);
  const rows = db.prepare(`SELECT oi.product_id, oi.name, oi.image, oi.category, s.business_name AS seller_name,
      SUM(oi.qty) AS times_bought, COUNT(DISTINCT o.id) AS orders, MAX(o.created_at) AS last_bought, MAX(oi.unit_price) AS price,
      EXISTS(SELECT 1 FROM reviews r WHERE r.product_id=oi.product_id AND r.user_id=? AND r.parent_id IS NULL) AS reviewed,
      MAX(CASE WHEN o.status='delivered' THEN 1 ELSE 0 END) AS delivered
    FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN sellers s ON s.id=oi.seller_id
    WHERE o.user_id=? AND o.status NOT IN ('cancelled','awaiting_payment') GROUP BY oi.product_id, oi.name ORDER BY last_bought DESC`).all(u.id, u.id);
  return { purchases: rows.map((r) => ({ ...r, reviewed: !!r.reviewed, delivered: !!r.delivered })) };
});
route('GET', '/api/me/reviews', (ctx) => {
  const u = requireUser(ctx);
  return { reviews: db.prepare(`SELECT r.id, r.product_id, r.parent_id, r.rating, r.text, r.created_at, p.name AS product_name, p.image AS product_image,
      (SELECT COALESCE(SUM(value=1),0) FROM review_votes WHERE review_id=r.id) AS likes,
      (SELECT COUNT(*) FROM reviews c WHERE c.parent_id=r.id) AS replies
    FROM reviews r JOIN products p ON p.id=r.product_id WHERE r.user_id=? ORDER BY r.id DESC`).all(u.id) };
});

// ----- notifications (bell) -----
route('GET', '/api/notifications', (ctx) => {
  const u = requireUser(ctx);
  const limit = Math.min(100, Number(ctx.query.limit) || 30);
  return { notifications: db.prepare('SELECT id,type,title,body,link,is_read,created_at FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT ?').all(u.id, limit),
    unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND is_read=0').get(u.id).c };
});
route('POST', '/api/notifications/read', (ctx) => {
  const u = requireUser(ctx);
  if (ctx.body.id) db.prepare('UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?').run(Number(ctx.body.id), u.id);
  else db.prepare('UPDATE notifications SET is_read=1 WHERE user_id=?').run(u.id);
  return { unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND is_read=0').get(u.id).c };
});
route('DELETE', '/api/notifications/:id', (ctx) => { const u = requireUser(ctx); db.prepare('DELETE FROM notifications WHERE id=? AND user_id=?').run(ctx.params.id, u.id); return { ok: true }; });

// ----- payment gateway callbacks (browser redirects, not JSON) -----
route('GET', '/payment/esewa/success', (ctx) => {
  const v = esewa.verifyCallback(ctx.query.data);
  if (!v.ok) return { redirect: '/profile.html?tab=orders&payment=invalid' };
  const d = v.data;
  const pay = db.prepare('SELECT * FROM payments WHERE txn_uuid=?').get(d.transaction_uuid);
  if (!pay) return { redirect: '/profile.html?tab=orders&payment=invalid' };
  if (d.status !== 'COMPLETE') { orders.markPaymentFailed(d.transaction_uuid, JSON.stringify(d)); return { redirect: `/order.html?id=${pay.order_id}&payment=failed` }; }
  if (v.amount !== pay.amount) {            // amount tampering check
    orders.markPaymentFailed(d.transaction_uuid, JSON.stringify({ ...d, reason: 'amount mismatch' }));
    return { redirect: `/order.html?id=${pay.order_id}&payment=failed` };
  }
  try { orders.markPaid(d.transaction_uuid, d.transaction_code, JSON.stringify(d)); }
  catch (e) { return { redirect: `/order.html?id=${pay.order_id}&payment=cancelled` }; }
  return { redirect: `/order.html?id=${pay.order_id}&payment=success` };
});
route('GET', '/payment/esewa/failure', (ctx) => {
  // eSewa sends no signed data on failure; we only learn the transaction through our own session cookie-less redirect, so use the uuid when present
  const uuid = ctx.query.transaction_uuid || '';
  const res = uuid ? orders.markPaymentFailed(uuid, null) : null;
  return { redirect: res ? `/order.html?id=${res.order_id}&payment=failed` : '/profile.html?tab=orders&payment=failed' };
});

// ----- built-in eSewa-style demo gateway (PAYMENT_MODE=simulator) -----
const html = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
route('POST', '/mock-esewa', (ctx) => {
  if (config.PAYMENT_MODE !== 'simulator') throw new HttpError(404, 'Not found');
  const f = ctx.form;
  const expected = esewa.sign(f, f.signed_field_names || '');
  if (expected !== f.signature) throw bad('Invalid payment request signature');
  const hidden = Object.entries(f).map(([k, v]) => `<input type="hidden" name="${html(k)}" value="${html(v)}">`).join('');
  return { html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>eSewa demo gateway</title>
<link rel="stylesheet" href="/css/mock-esewa.css"></head><body>
<main class="box"><div class="logo">eSewa <small>demo gateway</small></div>
<p class="warn">Simulator mode. No real money moves. Set <code>PAYMENT_MODE=sandbox</code> to use eSewa's real test environment.</p>
<dl><dt>Merchant</dt><dd>Swaad (${html(f.product_code)})</dd><dt>Reference</dt><dd>${html(f.transaction_uuid)}</dd>
<dt>Amount</dt><dd class="amt">Rs. ${html(f.total_amount)}</dd></dl>
<form method="post" action="/mock-esewa/decision">${hidden}
<label>eSewa ID<input value="9806800001" readonly></label><label>Password<input type="password" value="Nepal@123" readonly></label>
<div class="row"><button name="decision" value="pay" class="pay">Pay Rs. ${html(f.total_amount)}</button><button name="decision" value="cancel" class="cancel">Cancel</button></div></form></main></body></html>` };
});
route('POST', '/mock-esewa/decision', (ctx) => {
  if (config.PAYMENT_MODE !== 'simulator') throw new HttpError(404, 'Not found');
  const f = ctx.form;
  if (esewa.sign(f, f.signed_field_names || '') !== f.signature) throw bad('Invalid payment request signature');
  if (f.decision === 'pay') return { redirect: `${f.success_url}?data=${encodeURIComponent(esewa.simulatorResponse(f))}` };
  return { redirect: `${f.failure_url}?transaction_uuid=${encodeURIComponent(f.transaction_uuid)}` };
});
