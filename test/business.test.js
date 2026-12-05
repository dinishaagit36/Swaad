'use strict';
// Business-rule tests: the 25/75 split, eSewa payment lifecycle, seller packing, payouts, reviews, privacy, BI.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, customer, delivery } = require('./helpers');

let app, admin, buyer, buyer2, anita, rojina, db, orders, esewa;
const P = {}; // products by name
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);

before(async () => {
  app = await boot();
  ({ db } = require('../server/db')); orders = require('../server/services/orders'); esewa = require('../server/services/esewa');
  admin = app.client(); buyer = app.client(); buyer2 = app.client(); anita = app.client(); rojina = app.client();
  await admin('POST', '/api/auth/login', { phone: '9800000000', password: 'adminpass1' });
  await anita('POST', '/api/auth/login', { phone: '9811111102', password: 'seller123' });  // Fewa Fruit Kitchen (jams)
  await rojina('POST', '/api/auth/login', { phone: '9811111104', password: 'seller123' }); // Lakeside Spreads
  await buyer('POST', '/api/auth/register', customer(10)); await buyer2('POST', '/api/auth/register', customer(11));
  for (const p of db.prepare('SELECT id,name,price,seller_id FROM products').all()) P[p.name] = p;
});
after(() => app.close());

const buy = async (c, items, over = {}) => {
  for (const [name, qty] of items) await c('POST', '/api/cart', { product_id: P[name].id, qty });
  return c('POST', '/api/orders', delivery(over));
};
const payload = (order, status = 'COMPLETE') => esewa.simulatorResponse({ total_amount: String(order.total), transaction_uuid: order.txn, product_code: 'EPAYTEST' }, status);

describe('B2B2C money split on a cash-on-delivery order', () => {
  let order;
  test('25% of every line goes to Swaad, 75% to the seller, and the totals add up', async () => {
    const r = await buy(buyer, [['Grapes Jam', 2], ['Peanut Butter', 1]]);   // two different makers
    assert.equal(r.status, 201); order = r.data.order;
    const a = await admin('GET', `/api/orders/${order.id}`); const o = a.data.order;
    assert.equal(o.subtotal, 350 * 2 + 270);
    for (const i of o.items) { assert.equal(i.commission_amount, Math.round(i.line_total * 0.25)); assert.equal(i.commission_amount + i.seller_amount, i.line_total); }
    assert.equal(o.commission_total, sum(o.items, (i) => i.commission_amount));
    assert.equal(o.seller_total, sum(o.items, (i) => i.seller_amount));
    assert.equal(o.commission_total + o.seller_total, o.subtotal);
    assert.equal(o.commission_total, 175 + 68);                           // 700*.25 + round(270*.25)
  });
  test('the customer never sees the commission split', async () => {
    const o = (await buyer('GET', `/api/orders/${order.id}`)).data.order;
    assert.equal(o.commission_total, undefined); assert.equal(o.items[0].commission_amount, undefined); assert.equal(o.items[0].seller_amount, undefined);
  });
  test('stock was reduced; delivery fee is Pokhara rate', async () => {
    assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(P['Grapes Jam'].id).stock, 38);
    assert.equal(order.delivery_fee, 60);
  });
  test('a seller sees only their own lines and no customer contact details', async () => {
    const { orders: so } = (await anita('GET', '/api/seller/orders')).data;
    const mine = so.find((x) => x.order_id === order.id);
    assert.equal(mine.items.length, 1); assert.equal(mine.items[0].name, 'Grapes Jam'); assert.equal(mine.items[0].seller_amount, 525);
    const raw = JSON.stringify(mine);
    assert.ok(!raw.includes('9812345678') && !raw.includes('Lakeside road'), 'no phone or address leaks to the maker');
    assert.equal(mine.customer_first_name, 'Receiver');
  });
  test('both makers and the admin got "new order" notifications; the customer got a receipt', async () => {
    for (const c of [anita, rojina]) assert.ok((await c('GET', '/api/notifications')).data.notifications.some((n) => n.title === `New order #${order.id}`));
    assert.ok((await admin('GET', '/api/notifications')).data.notifications.some((n) => n.title.includes(`#${order.id}`)));
    assert.ok((await buyer('GET', '/api/notifications')).data.notifications.some((n) => n.title.includes(`Order #${order.id} received`)));
  });
  test('admin cannot dispatch until every maker has packed (override exists)', async () => {
    await admin('PUT', `/api/admin/orders/${order.id}/status`, { status: 'confirmed' });
    const r = await admin('PUT', `/api/admin/orders/${order.id}/status`, { status: 'out_for_delivery' });
    assert.equal(r.status, 400); assert.match(r.data.error, /Waiting for makers to pack/); assert.equal(r.data.code, 'NOT_PACKED');
  });
  test('makers accept then pack; cannot go backwards; cannot touch another maker\'s line', async () => {
    const mine = (await anita('GET', '/api/seller/orders')).data.orders.find((x) => x.order_id === order.id).items[0];
    assert.equal((await anita('PUT', `/api/seller/items/${mine.item_id}`, { status: 'packed' })).status, 200);
    assert.match((await anita('PUT', `/api/seller/items/${mine.item_id}`, { status: 'accepted' })).data.error, /Already/);
    assert.equal((await rojina('PUT', `/api/seller/items/${mine.item_id}`, { status: 'packed' })).status, 404);
    const theirs = (await rojina('GET', '/api/seller/orders')).data.orders.find((x) => x.order_id === order.id).items[0];
    await rojina('PUT', `/api/seller/items/${theirs.item_id}`, { status: 'packed' });
    assert.ok((await admin('GET', '/api/notifications')).data.notifications.some((n) => /fully packed/.test(n.title)));
  });
  test('status can only move forward; delivered COD order becomes paid and earnings become available', async () => {
    assert.equal((await admin('PUT', `/api/admin/orders/${order.id}/status`, { status: 'pending' })).status, 400);
    assert.equal((await admin('PUT', `/api/admin/orders/${order.id}/status`, { status: 'out_for_delivery' })).status, 200);
    const before = (await anita('GET', '/api/seller/earnings')).data.summary;
    assert.equal(before.available, 0); assert.equal(before.pending, 525);
    const d = (await admin('PUT', `/api/admin/orders/${order.id}/status`, { status: 'delivered' })).data.order;
    assert.equal(d.payment_status, 'paid'); assert.ok(d.delivered_at);
    const after = (await anita('GET', '/api/seller/earnings')).data.summary;
    assert.equal(after.available, 525); assert.equal(after.pending, 0);
    assert.equal((await admin('PUT', `/api/admin/orders/${order.id}/status`, { status: 'cancelled' })).status, 400, 'delivered orders are final');
  });
  test('customer was notified at each stage, including out-for-delivery and delivered', async () => {
    const t = (await buyer('GET', '/api/notifications')).data.notifications.map((n) => n.title);
    for (const s of ['Confirmed', 'Out for delivery', 'Delivered']) assert.ok(t.some((x) => x === `Order #${order.id}: ${s}`), s);
  });
  test('payout settles exactly what is available, once, with a reference and a notification', async () => {
    const sid = db.prepare("SELECT id FROM sellers WHERE business_name='Fewa Fruit Kitchen'").get().id;
    const r = await admin('POST', '/api/admin/payouts', { seller_id: sid });
    assert.equal(r.status, 201); assert.equal(r.data.amount, 525); assert.match(r.data.reference, /^PO-\d{8}-\d{4}$/);
    assert.match((await admin('POST', '/api/admin/payouts', { seller_id: sid })).data.error, /Nothing is available/);
    const s = (await anita('GET', '/api/seller/earnings')).data;
    assert.equal(s.summary.available, 0); assert.equal(s.summary.paid, 525); assert.equal(s.payouts.length, 1);
    assert.ok((await anita('GET', '/api/notifications')).data.notifications.some((n) => /Payout of Rs. 525/.test(n.title)));
  });
  test('Swaad platform revenue = commission + delivery fees', async () => {
    const k = (await admin('GET', '/api/admin/bi?days=7')).data.kpis;
    assert.equal(k.platform_revenue, k.commission + k.delivery); assert.equal(k.commission + k.seller_payable, k.gmv);
  });
});

describe('eSewa payment lifecycle', () => {
  let o, f;
  test('creating an eSewa order holds stock but waits for payment and does not alert makers yet', async () => {
    const stock0 = db.prepare('SELECT stock FROM products WHERE id=?').get(P['Lemon Pickle'].id).stock;
    const r = await buy(buyer2, [['Lemon Pickle', 2]], { payment_method: 'esewa' });
    assert.equal(r.status, 201); o = r.data.order; f = r.data.payment;
    assert.equal(o.status, 'awaiting_payment'); assert.equal(o.payment_status, 'unpaid');
    assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(P['Lemon Pickle'].id).stock, stock0 - 2);
    assert.equal(f.fields.total_amount, String(o.total)); assert.equal(f.fields.product_delivery_charge, '60'); assert.equal(f.method, 'POST'); assert.equal(f.action, '/mock-esewa');
    o.txn = f.fields.transaction_uuid;
    const gh = await anita('GET', '/api/notifications');
    assert.ok(!gh.data.notifications.some((n) => n.title === `New order #${o.id}`));
  });
  test('admin cannot progress an unpaid eSewa order', async () => {
    assert.match((await admin('PUT', `/api/admin/orders/${o.id}/status`, { status: 'confirmed' })).data.error, /waiting for the customer/);
  });
  test('built-in gateway page rejects a forged request and shows the amount for a valid one', async () => {
    const form = new URLSearchParams({ ...f.fields, total_amount: '1' });
    assert.equal((await fetch(app.base + '/mock-esewa', { method: 'POST', body: form, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })).status, 400);
    const ok = await fetch(app.base + '/mock-esewa', { method: 'POST', body: new URLSearchParams(f.fields), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    assert.equal(ok.status, 200); assert.match(await ok.text(), new RegExp(`Rs. ${o.total}`));
  });
  test('the gateway decision redirects back to Swaad with a signed result', async () => {
    const r = await fetch(app.base + '/mock-esewa/decision', { method: 'POST', redirect: 'manual', body: new URLSearchParams({ ...f.fields, decision: 'pay' }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    assert.equal(r.status, 302); assert.match(r.headers.get('location'), /\/payment\/esewa\/success\?data=/);
  });
  test('a tampered amount is rejected and the order stays unpaid', async () => {
    const d = JSON.parse(Buffer.from(payload(o), 'base64').toString()); d.total_amount = '10';
    const r = await fetch(`${app.base}/payment/esewa/success?data=${encodeURIComponent(Buffer.from(JSON.stringify(d)).toString('base64'))}`, { redirect: 'manual' });
    assert.match(r.headers.get('location'), /payment=invalid/);
    assert.equal(db.prepare('SELECT payment_status FROM orders WHERE id=?').get(o.id).payment_status, 'unpaid');
  });
  test('a correctly signed but wrong amount is also refused', async () => {
    const cheap = esewa.simulatorResponse({ total_amount: '10', transaction_uuid: o.txn, product_code: 'EPAYTEST' });
    const r = await fetch(`${app.base}/payment/esewa/success?data=${encodeURIComponent(cheap)}`, { redirect: 'manual' });
    assert.match(r.headers.get('location'), /payment=failed/);
    assert.equal(db.prepare('SELECT payment_status FROM orders WHERE id=?').get(o.id).payment_status, 'unpaid');
  });
  test('retry creates a fresh transaction id, and a genuine payment confirms the order', async () => {
    const retry = (await buyer2('POST', `/api/orders/${o.id}/pay`, {})).data.payment;
    assert.notEqual(retry.fields.transaction_uuid, o.txn); o.txn = retry.fields.transaction_uuid;
    const r = await fetch(`${app.base}/payment/esewa/success?data=${encodeURIComponent(payload(o))}`, { redirect: 'manual' });
    assert.match(r.headers.get('location'), new RegExp(`order.html\\?id=${o.id}&payment=success`));
    const row = db.prepare('SELECT status,payment_status,paid_at FROM orders WHERE id=?').get(o.id);
    assert.equal(row.status, 'pending'); assert.equal(row.payment_status, 'paid'); assert.ok(row.paid_at);
    assert.equal(db.prepare("SELECT status FROM payments WHERE txn_uuid=?").get(o.txn).status, 'success');
  });
  test('replaying the same callback is harmless (idempotent) and makers are alerted exactly once', async () => {
    await fetch(`${app.base}/payment/esewa/success?data=${encodeURIComponent(payload(o))}`, { redirect: 'manual' });
    assert.equal(db.prepare("SELECT COUNT(*) n FROM payments WHERE order_id=? AND status='success'").get(o.id).n, 1);
    const n = (await rojina('GET', '/api/notifications')).data.notifications.filter((x) => x.title === `New order #${o.id}`);
    assert.equal(n.length, 0, 'pickle maker is a different seller');
    const gk = db.prepare("SELECT user_id FROM sellers WHERE business_name='Gandaki Achaar Ghar'").get().user_id;
    assert.equal(db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id=? AND title=?").get(gk, `New order #${o.id}`).n, 1);
    assert.ok((await buyer2('GET', '/api/notifications')).data.notifications.some((x) => x.type === 'payment' && x.title.includes(`#${o.id}`)));
  });
  test('cancelling a paid order restocks the items and marks the payment refunded', async () => {
    const stock0 = db.prepare('SELECT stock FROM products WHERE id=?').get(P['Lemon Pickle'].id).stock;
    const r = await buyer2('POST', `/api/orders/${o.id}/cancel`, { reason: 'Ordered by mistake' });
    assert.equal(r.status, 200); assert.equal(r.data.order.status, 'cancelled'); assert.equal(r.data.order.payment_status, 'refunded');
    assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(P['Lemon Pickle'].id).stock, stock0 + 2);
    assert.equal(db.prepare('SELECT status FROM payments WHERE order_id=? ORDER BY id DESC').get(o.id).status, 'refunded', 'the successful payment is marked refunded');
    assert.match((await buyer2('POST', `/api/orders/${o.id}/cancel`, {})).data.error, /no longer be cancelled/);
  });
  test('unpaid eSewa orders expire and release stock', async () => {
    const stock0 = db.prepare('SELECT stock FROM products WHERE id=?').get(P['Garlic Pickle'].id).stock;
    const r = await buy(buyer2, [['Garlic Pickle', 3]], { payment_method: 'esewa' });
    assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(P['Garlic Pickle'].id).stock, stock0 - 3);
    db.prepare(`UPDATE orders SET created_at=datetime('now','-31 minutes') WHERE id=?`).run(r.data.order.id);
    assert.equal(orders.expireUnpaid(), 1);
    assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(P['Garlic Pickle'].id).stock, stock0);
    assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(r.data.order.id).status, 'cancelled');
  });
  test('a payment that arrives after the order was cancelled does not revive it', async () => {
    const r = await buy(buyer2, [['Garlic Pickle', 1]], { payment_method: 'esewa' });
    const txn = r.data.payment.fields.transaction_uuid;
    await buyer2('POST', `/api/orders/${r.data.order.id}/cancel`, {});
    const resp = await fetch(`${app.base}/payment/esewa/success?data=${encodeURIComponent(esewa.simulatorResponse({ total_amount: String(r.data.order.total), transaction_uuid: txn, product_code: 'EPAYTEST' }))}`, { redirect: 'manual' });
    assert.match(resp.headers.get('location'), /payment=cancelled/);
    assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(r.data.order.id).status, 'cancelled');
    assert.equal(db.prepare('SELECT status FROM payments WHERE txn_uuid=?').get(txn).status, 'refunded');
  });
  test('free delivery above Rs. 1500', async () => {
    const r = await buy(buyer2, [['Chicken Pickle', 5]]);  // 350*5 = 1750
    assert.equal(r.data.order.delivery_fee, 0);
  });
});

describe('reviews: only real buyers, on the right product, with maker/team replies', () => {
  let reviewId;
  test('cannot review a product you have not received', async () => {
    assert.match((await buyer2('POST', `/api/products/${P['Grapes Jam'].id}/reviews`, { rating: 5, text: 'Nice' })).data.error, /after your order/);
    const g = (await buyer2('GET', `/api/products/${P['Grapes Jam'].id}/reviews`)).data; assert.equal(g.can_review, false);
  });
  test('a buyer whose order was delivered can review once, and it shows as verified', async () => {
    const pid = P['Grapes Jam'].id;
    assert.equal((await buyer('GET', `/api/products/${pid}/reviews`)).data.can_review, true);
    const r = await buyer('POST', `/api/products/${pid}/reviews`, { rating: 4, text: 'Tasty and not too sweet.' }); assert.equal(r.status, 201); reviewId = r.data.id;
    assert.match((await buyer('POST', `/api/products/${pid}/reviews`, { rating: 5, text: 'again' })).data.error, /already reviewed/);
    const list = (await buyer('GET', `/api/products/${pid}/reviews`)).data;
    assert.equal(list.reviews[0].verified, true); assert.equal(list.average, 4); assert.equal(list.my_review.id, reviewId);
    assert.equal((await buyer('GET', '/api/products/' + pid)).data.product.rating, 4);
  });
  test('rating must be 1-5; short text rejected; admins and makers cannot post top-level reviews', async () => {
    const pid = P['Peanut Butter'].id;
    assert.equal((await buyer('POST', `/api/products/${pid}/reviews`, { rating: 9, text: 'ok ok' })).status, 400);
    assert.equal((await buyer('POST', `/api/products/${pid}/reviews`, { rating: 5, text: '' })).status, 400);
    assert.equal((await admin('POST', `/api/products/${pid}/reviews`, { rating: 5, text: 'fine product' })).status, 403);
    assert.equal((await rojina('POST', `/api/products/${pid}/reviews`, { rating: 5, text: 'my own product' })).status, 403);
  });
  test('only the maker of that product, the Swaad team or the reviewer can reply; badges are shown', async () => {
    const pid = P['Grapes Jam'].id;
    assert.equal((await rojina('POST', `/api/products/${pid}/reviews`, { parent_id: reviewId, text: 'We make spreads, not this jam!' })).status, 403);
    assert.equal((await buyer2('POST', `/api/products/${pid}/reviews`, { parent_id: reviewId, text: 'random comment' })).status, 403);
    assert.equal((await anita('POST', `/api/products/${pid}/reviews`, { parent_id: reviewId, text: 'Thank you so much!' })).status, 201);
    assert.equal((await admin('POST', `/api/products/${pid}/reviews`, { parent_id: reviewId, text: 'Glad you enjoyed it.' })).status, 201);
    const rep = (await buyer('GET', `/api/products/${pid}/reviews`)).data.reviews[0].replies;
    assert.deepEqual(rep.map((r) => r.badge).sort(), ['Maker', 'Swaad Team']);
    assert.ok(rep.find((r) => r.badge === 'Maker').display_name === 'Fewa Fruit Kitchen');
    assert.ok((await buyer('GET', '/api/notifications')).data.notifications.some((n) => /Reply to your review/.test(n.title)));
    assert.ok((await anita('GET', '/api/notifications')).data.notifications.some((n) => /New 4-star review/.test(n.title)));
  });
  test('reviewers can edit their own review but nobody else\'s; votes toggle', async () => {
    assert.equal((await buyer('PUT', `/api/reviews/${reviewId}`, { rating: 5, text: 'Even better the second week.' })).status, 200);
    assert.equal((await buyer2('PUT', `/api/reviews/${reviewId}`, { rating: 1, text: 'hijacked review' })).status, 403);
    await buyer2('POST', `/api/reviews/${reviewId}/vote`, { value: 1 });
    let r = (await buyer2('GET', `/api/products/${P['Grapes Jam'].id}/reviews`)).data.reviews[0]; assert.equal(r.likes, 1); assert.equal(r.my_vote, 1);
    await buyer2('POST', `/api/reviews/${reviewId}/vote`, { value: 1 });
    r = (await buyer2('GET', `/api/products/${P['Grapes Jam'].id}/reviews`)).data.reviews[0]; assert.equal(r.likes, 0);
  });
  test('the account hub lists my reviews and purchases', async () => {
    assert.equal((await buyer('GET', '/api/me/reviews')).data.reviews.length, 1);
    const pu = (await buyer('GET', '/api/me/purchases')).data.purchases;
    assert.ok(pu.find((x) => x.name === 'Grapes Jam').reviewed); assert.equal(pu.find((x) => x.name === 'Grapes Jam').times_bought, 2);
  });
});

describe('privacy: what admins can and cannot see or change', () => {
  test('admin user list and detail never include password hashes', async () => {
    const list = (await admin('GET', '/api/admin/users')).data.users; assert.ok(list.length > 5);
    assert.ok(!JSON.stringify(list).includes('password')); 
    const one = (await admin('GET', `/api/admin/users/${list[0].id}`)).data; assert.ok(!JSON.stringify(one).includes('password'));
  });
  test('admin seller view hides payout account numbers, but shows PAN and registration for compliance', async () => {
    const { sellers } = (await admin('GET', '/api/admin/sellers')).data;
    for (const s of sellers) { assert.equal(s.payout_account, undefined); assert.equal(s.payout_account_on_file, true); assert.match(s.pan_no, /^\d{9}$/); assert.ok(s.registration_no); }
      });
  test('admin cannot change a seller\'s payout account or anyone\'s photo, even by sending the fields', async () => {
    const s = db.prepare("SELECT id,user_id,payout_account FROM sellers WHERE business_name='Fewa Fruit Kitchen'").get();
    const r = await admin('PUT', `/api/admin/sellers/${s.id}`, { ...(await admin('GET', '/api/admin/sellers')).data.sellers.find((x) => x.id === s.id), payout_account: 'HACKED', payout_method: 'bank', commission_rate: 0.2 });
    assert.equal(r.status, 200);
    const after = db.prepare('SELECT payout_account,payout_method,commission_rate FROM sellers WHERE id=?').get(s.id);
    assert.equal(after.payout_account, s.payout_account); assert.equal(after.payout_method, 'esewa'); assert.equal(after.commission_rate, 0.2);
    await admin('PUT', `/api/admin/sellers/${s.id}`, { commission_rate: 0.25 });
    const before = db.prepare('SELECT avatar FROM users WHERE id=?').get(s.user_id).avatar;
    await admin('PUT', `/api/admin/users/${s.user_id}`, { avatar: '/uploads/evil.png' });
    assert.equal(db.prepare('SELECT avatar FROM users WHERE id=?').get(s.user_id).avatar, before);
  });
  test('admin can edit a customer\'s details and the edit is recorded in the audit log', async () => {
    const id = db.prepare("SELECT id FROM users WHERE phone='9812345610'").get().id;
    assert.equal((await admin('PUT', `/api/admin/users/${id}`, { name: 'Test Buyer Ten', landmark: 'Corrected landmark' })).status, 200);
    assert.equal(db.prepare('SELECT name FROM users WHERE id=?').get(id).name, 'Test Buyer Ten');
    assert.ok((await admin('GET', '/api/admin/audit')).data.log.some((l) => l.action === 'user.edit'));
  });
  test('the seller is the only one who can see their own payout account', async () => {
    assert.equal((await anita('GET', '/api/seller/profile')).data.seller.payout_account, '9811111102');
  });
  test('admin can block a user: login stops and sessions end; unblock restores', async () => {
    const id = db.prepare("SELECT id FROM users WHERE phone='9812345611'").get().id;
    await admin('PUT', `/api/admin/users/${id}/status`, { status: 'blocked' });
    assert.equal((await buyer2('GET', '/api/auth/me')).data.user, null);
    assert.equal((await app.client()('POST', '/api/auth/login', { phone: '9812345611', password: 'secret123' })).status, 403);
    await admin('PUT', `/api/admin/users/${id}/status`, { status: 'active' });
    assert.equal((await buyer2('POST', '/api/auth/login', { phone: '9812345611', password: 'secret123' })).status, 200);
  });
});

describe('seller tools', () => {
  test('seller edits own product, toggles stock; customers can no longer add an out-of-stock item', async () => {
    const id = P['Honey Jam'].id;
    assert.equal((await anita('PUT', `/api/seller/products/${id}`, { price: 280, description: 'Updated' })).status, 200);
    assert.equal((await anita('PUT', `/api/seller/products/${id}/stock`, { stock: 0 })).status, 200);
    assert.match((await buyer('POST', '/api/cart', { product_id: id })).data.error, /out of stock/);
    await anita('PUT', `/api/seller/products/${id}/stock`, { stock: 25 });
    assert.equal((await buyer('POST', '/api/cart', { product_id: id })).status, 200); await buyer('DELETE', `/api/cart/${id}`);
  });
  test('a seller cannot edit another seller\'s product', async () => {
    assert.equal((await rojina('PUT', `/api/seller/products/${P['Honey Jam'].id}`, { price: 1 })).status, 404);
    assert.equal((await rojina('PUT', `/api/seller/products/${P['Honey Jam'].id}/stock`, { stock: 0 })).status, 404);
  });
  test('seller can add a product and hide it (soft delete keeps order history)', async () => {
    const r = await anita('POST', '/api/seller/products', { category: 'jam', name: 'Plum Jam', price: 310, stock: 12, ingredients: 'Plums, sugar', is_veg: true });
    assert.equal(r.status, 201);
    assert.ok((await buyer('GET', '/api/products?q=Plum')).data.products.length === 1);
    await anita('DELETE', `/api/seller/products/${r.data.id}`);
    assert.equal((await buyer('GET', '/api/products?q=Plum')).data.products.length, 0);
  });
  test('seller can edit business and personal details', async () => {
    const cur = (await anita('GET', '/api/seller/profile')).data.seller;
    const r = await anita('PUT', '/api/seller/profile', { ...cur, bio: 'New bio for the kitchen', contact_phone: '9811100000', personal: { name: 'Anita Thapa Magar' } });
    assert.equal(r.status, 200); assert.equal(r.data.seller.bio, 'New bio for the kitchen');
    assert.equal((await anita('GET', '/api/seller/profile')).data.user.name, 'Anita Thapa Magar');
    assert.equal((await anita('PUT', '/api/seller/profile', { ...cur, pan_no: '12' })).status, 400);
  });
  test('seller overview numbers are consistent with earnings', async () => {
    const o = (await anita('GET', '/api/seller/overview')).data;
    assert.equal(o.earnings.gross, o.earnings.commission + o.earnings.pending + o.earnings.available + o.earnings.paid);
  });
});

describe('testimonials: public read, admin-only edit, dated from the 2020 launch', () => {
  test('public list is newest first and every entry is dated on or after the 2020 launch', async () => {
    const t = (await app.client()('GET', '/api/testimonials')).data.testimonials;
    assert.ok(t.length >= 5);
    assert.deepEqual(t.map((x) => x.given_on), t.map((x) => x.given_on).sort().reverse());
    assert.ok(t.every((x) => x.given_on >= '2020-01-01'));
    assert.equal(t[t.length - 1].given_on.slice(0, 4), '2020', 'the earliest one is from launch year');
  });
  test('only admin can create, edit and delete', async () => {
    const body = { name: 'Gita Rai', location: 'Dharan', text: 'Excellent homemade taste, delivered on time.', rating: 5, given_on: '2023-05-01' };
    assert.equal((await buyer('POST', '/api/admin/testimonials', body)).status, 403);
    assert.equal((await anita('POST', '/api/admin/testimonials', body)).status, 403);
    assert.equal((await app.client()('POST', '/api/admin/testimonials', body)).status, 401);
    const r = await admin('POST', '/api/admin/testimonials', body); assert.equal(r.status, 201);
    await admin('POST', '/api/admin/testimonials', { ...body, name: 'Old Friend', given_on: '2020-12-24' });
    const list = (await app.client()('GET', '/api/testimonials')).data.testimonials;
    assert.ok(list.some((x) => x.name === 'Gita Rai') && list.some((x) => x.name === 'Old Friend'));
    assert.deepEqual(list.map((x) => x.given_on), list.map((x) => x.given_on).sort().reverse());
    assert.equal((await admin('PUT', `/api/admin/testimonials/${r.data.id}`, { ...body, given_on: '2024-02-02', text: 'Edited by the admin team today.' })).status, 200);
    assert.equal((await buyer('DELETE', `/api/admin/testimonials/${r.data.id}`)).status, 403);
    assert.equal((await admin('DELETE', `/api/admin/testimonials/${r.data.id}`)).status, 200);
  });
  test('dates before the 2020 launch or in the future are refused', async () => {
    const body = { name: 'Time Traveller', text: 'Loved it, will order again soon.', rating: 5 };
    assert.match((await admin('POST', '/api/admin/testimonials', { ...body, given_on: '2019-12-31' })).data.error, /launched in 2020/);
    assert.match((await admin('POST', '/api/admin/testimonials', { ...body, given_on: '2999-01-01' })).data.error, /future/);
    assert.equal((await admin('POST', '/api/admin/testimonials', { ...body, given_on: '2020-01-01', text: 'short' })).status, 400);
  });
});

describe('notifications', () => {
  test('mark one / all as read, and users cannot read each other\'s', async () => {
    const list = (await buyer('GET', '/api/notifications')).data; assert.ok(list.unread > 0);
    const r = await buyer('POST', '/api/notifications/read', { id: list.notifications[0].id }); assert.equal(r.data.unread, list.unread - 1);
    assert.equal((await buyer('POST', '/api/notifications/read', {})).data.unread, 0);
    const mine = list.notifications[0].id;
    await buyer2('POST', '/api/notifications/read', { id: mine });                       // someone else's id: must be a no-op
    await buyer('POST', '/api/notifications/read', {});
    assert.equal((await buyer2('DELETE', `/api/notifications/${mine}`)).status, 200);
    assert.ok((await buyer('GET', '/api/notifications')).data.notifications.some((n) => n.id === mine), 'still there');
  });
  test('admin announcements reach the chosen audience', async () => {
    const r = await admin('POST', '/api/admin/announce', { audience: 'sellers', title: 'Festival season', body: 'Please restock for Tihar.' });
    assert.equal(r.data.sent, 5);
    assert.ok((await anita('GET', '/api/notifications')).data.notifications.some((n) => n.title === 'Festival season'));
    assert.ok(!(await buyer('GET', '/api/notifications')).data.notifications.some((n) => n.title === 'Festival season'));
  });
});

describe('BI dashboard', () => {
  test('KPIs reconcile with the orders table', async () => {
    const bi = (await admin('GET', '/api/admin/bi?days=30')).data;
    const raw = db.prepare(`SELECT COUNT(*) n, SUM(subtotal) gmv, SUM(commission_total) c FROM orders WHERE status NOT IN ('cancelled','awaiting_payment')`).get();
    assert.equal(bi.kpis.orders, raw.n); assert.equal(bi.kpis.gmv, raw.gmv); assert.equal(bi.kpis.commission, raw.c);
    assert.equal(bi.series.length, 30); assert.equal(sum(bi.series, (d) => d.gmv), raw.gmv);
    assert.equal(sum(bi.categories, (c) => c.gmv), raw.gmv);
    assert.ok(bi.insights.length >= 1); assert.equal(bi.customers.funnel.length, 3);
  });
  test('only admins can open it', async () => {
    assert.equal((await buyer('GET', '/api/admin/bi')).status, 403); assert.equal((await anita('GET', '/api/admin/bi')).status, 403);
    assert.equal((await app.client()('GET', '/api/admin/bi')).status, 401);
  });
  test('period selector accepts 7, 30 and 90 days and ignores anything else', async () => {
    for (const [d, n] of [[7, 7], [90, 90], ['abc', 30], [5000, 30]]) assert.equal((await admin('GET', `/api/admin/bi?days=${d}`)).data.series.length, n);
  });
});
