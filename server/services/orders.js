'use strict';
// Order engine: checkout, commission split, payments, status changes, cancellation, expiry.
const crypto = require('crypto');
const config = require('../config');
const { db, tx, audit } = require('../db');
const { HttpError, bad, str } = require('../http');
const geo = require('./geo');
const esewa = require('./esewa');
const { notify, notifyAdmins, notifySeller } = require('./notify');

const FLOW = ['pending', 'confirmed', 'preparing', 'out_for_delivery', 'delivered'];
const STATUS_LABEL = { awaiting_payment: 'Awaiting payment', pending: 'Order placed', confirmed: 'Confirmed', preparing: 'Preparing',
  out_for_delivery: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled' };

// ---- the money rule: 25% (configurable per seller) to Swaad, the rest to the seller ----
function splitLine(lineTotal, rate) {
  const commission = Math.round(lineTotal * rate);
  return { commission, seller: lineTotal - commission };
}

function cartDetails(userId, district) {
  const items = db.prepare(`SELECT c.product_id, c.qty, p.name, p.image, p.price, p.stock, p.category, p.seller_id, s.business_name AS seller_name
    FROM cart_items c JOIN products p ON p.id = c.product_id JOIN sellers s ON s.id = p.seller_id
    WHERE c.user_id = ? AND p.active = 1 AND s.status = 'approved' ORDER BY p.name`).all(userId);
  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
  const fee = district ? geo.deliveryFee(district, subtotal) : (subtotal >= config.FREE_DELIVERY_ABOVE ? 0 : config.DELIVERY_FEES.kaski);
  return { items, subtotal, delivery_fee: items.length ? fee : 0, total: subtotal + (items.length ? fee : 0),
    free_delivery_above: config.FREE_DELIVERY_ABOVE, delivery_fees: config.DELIVERY_FEES };
}

// ---- validation of the delivery form ----
function validateDelivery(b) {
  const name = str(b.name, 80), phone = str(b.phone, 20).replace(/[\s-]/g, ''), alt = str(b.alt_phone, 20).replace(/[\s-]/g, '');
  if (name.length < 2) throw bad('Please enter the receiver\'s full name');
  if (!/^9\d{9}$/.test(phone)) throw bad('Enter a valid 10-digit Nepali mobile number (starts with 9)');
  if (alt && !/^(9\d{9}|0\d{1,2}-?\d{6,7})$/.test(alt)) throw bad('Alternate phone must be a mobile (98XXXXXXXX) or landline number');
  const district = str(b.district, 40), province = geo.DISTRICT_TO_PROVINCE.get(district);
  if (!province) throw bad('Please choose a valid district');
  if (b.province && b.province !== province) throw bad(`${district} is in ${province} Province`);
  const municipality = str(b.municipality, 80);
  if (municipality.length < 2) throw bad('Please enter your municipality / city (e.g. Pokhara)');
  let ward = null;
  if (b.ward !== undefined && b.ward !== null && b.ward !== '') {
    ward = Number(b.ward);
    if (!Number.isInteger(ward) || ward < 1 || ward > 35) throw bad('Ward number must be between 1 and 35');
  }
  const address = str(b.address, 250);
  if (address.length < 5) throw bad('Please enter the street / tole / house details');

  // location: manual pin (lat/lng from the browser) and/or a pasted map link
  let lat = null, lng = null, map_url = null;
  if (b.lat !== undefined && b.lat !== null && b.lat !== '') {
    lat = Number(b.lat); lng = Number(b.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !geo.inNepal(lat, lng)) throw bad('Location pin must be inside Nepal');
  }
  if (b.map_url) {
    const p = geo.parseMapInput(b.map_url);
    if (p) { map_url = p.url; if (lat === null) { lat = p.lat; lng = p.lng; } }
  }

  const win = geo.deliveryWindow(district);
  const delivery_date = str(b.delivery_date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(delivery_date) || Number.isNaN(Date.parse(delivery_date))) throw bad('Please choose a delivery date');
  if (delivery_date < win.min) throw bad(`The earliest delivery to ${district} is ${win.min} (homemade products are prepared fresh)`);
  if (delivery_date > win.max) throw bad(`Delivery can be scheduled up to ${config.MAX_ADVANCE_DAYS} days ahead (latest ${win.max})`);
  const slot = str(b.delivery_slot, 12);
  if (!geo.SLOTS[slot]) throw bad('Please choose a delivery time slot');

  const is_gift = b.is_gift ? 1 : 0;
  const gift_message = is_gift ? str(b.gift_message, 200) : null;
  const gift_from = is_gift ? str(b.gift_from, 60) : null;
  const method = b.payment_method;
  if (!['cod', 'esewa'].includes(method)) throw bad('Please choose a payment method');
  return { name, phone, alt_phone: alt || null, province, district, municipality, ward, address, landmark: str(b.landmark, 120) || null,
    lat, lng, map_url, delivery_date, delivery_slot: slot, notes: str(b.notes, 500) || null,
    delivery_instructions: str(b.delivery_instructions, 300) || null, contactless: b.contactless ? 1 : 0,
    is_gift, gift_message, gift_from, payment_method: method };
}

function orderFull(id, viewer) {
  const o = db.prepare(`SELECT o.*, u.name AS account_name FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id = ?`).get(id);
  if (!o) return null;
  o.items = db.prepare(`SELECT oi.id,oi.product_id,oi.seller_id,oi.name,oi.image,oi.unit_price,oi.qty,oi.line_total,oi.fulfil_status,
      oi.commission_rate,oi.commission_amount,oi.seller_amount, s.business_name AS seller_name
    FROM order_items oi JOIN sellers s ON s.id=oi.seller_id WHERE oi.order_id = ?`).all(id);
  o.events = db.prepare('SELECT status,note,created_at FROM order_events WHERE order_id = ? ORDER BY id').all(id);
  o.payment = db.prepare('SELECT provider,txn_uuid,provider_ref,amount,status,created_at FROM payments WHERE order_id=? ORDER BY id DESC LIMIT 1').get(id) || null;
  o.map_link = o.lat != null ? (o.map_url || geo.googleLink(o.lat, o.lng)) : null;
  o.slot_label = geo.SLOTS[o.delivery_slot];
  o.status_label = STATUS_LABEL[o.status];
  // privacy: money split is only shown to admin / the seller's own lines; customers see prices only
  if (!viewer || viewer.role === 'customer') {
    for (const i of o.items) { delete i.commission_rate; delete i.commission_amount; delete i.seller_amount; }
    delete o.commission_total; delete o.seller_total;
  }
  return o;
}

function addEvent(orderId, status, note) {
  db.prepare('INSERT INTO order_events (order_id,status,note) VALUES (?,?,?)').run(orderId, status, note || null);
}

function sellerNotifyNewOrder(orderId) {
  const rows = db.prepare('SELECT seller_id, COUNT(*) n, SUM(seller_amount) amt FROM order_items WHERE order_id=? GROUP BY seller_id').all(orderId);
  for (const r of rows) notifySeller(r.seller_id, 'order', `New order #${orderId}`, `${r.n} item line(s). Your share: Rs. ${r.amt}. Please accept and pack them.`, '/seller.html#orders');
}

// ---- checkout ----
function createOrder(user, body, req) {
  const f = validateDelivery(body);
  const result = tx(() => {
    const cart = cartDetails(user.id, f.district);
    if (!cart.items.length) throw bad('Your cart is empty');
    for (const i of cart.items) if (i.qty > i.stock) throw bad(`"${i.name}" only has ${i.stock} left in stock`);
    const sellerRate = new Map(db.prepare('SELECT id, commission_rate FROM sellers').all().map((s) => [s.id, s.commission_rate]));
    const lines = cart.items.map((i) => {
      const line = i.price * i.qty, rate = sellerRate.get(i.seller_id) ?? config.COMMISSION_RATE;
      const { commission, seller } = splitLine(line, rate);
      return { ...i, line, rate, commission, seller };
    });
    const commission_total = lines.reduce((s, l) => s + l.commission, 0);
    const seller_total = lines.reduce((s, l) => s + l.seller, 0);
    const status = f.payment_method === 'esewa' ? 'awaiting_payment' : 'pending';
    const r = db.prepare(`INSERT INTO orders (user_id,status,customer_name,phone,alt_phone,province,district,municipality,ward,address,landmark,
        lat,lng,map_url,delivery_instructions,contactless,is_gift,gift_message,gift_from,delivery_date,delivery_slot,notes,
        payment_method,subtotal,delivery_fee,total,commission_total,seller_total)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(user.id, status, f.name, f.phone, f.alt_phone, f.province, f.district, f.municipality, f.ward, f.address, f.landmark,
        f.lat, f.lng, f.map_url, f.delivery_instructions, f.contactless, f.is_gift, f.gift_message, f.gift_from, f.delivery_date, f.delivery_slot,
        f.notes, f.payment_method, cart.subtotal, cart.delivery_fee, cart.total, commission_total, seller_total);
    const id = Number(r.lastInsertRowid);
    const insItem = db.prepare(`INSERT INTO order_items (order_id,product_id,seller_id,name,image,category,unit_price,qty,line_total,commission_rate,commission_amount,seller_amount)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
    const dec = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
    for (const l of lines) {
      insItem.run(id, l.product_id, l.seller_id, l.name, l.image, l.category, l.price, l.qty, l.line, l.rate, l.commission, l.seller);
      if (dec.run(l.qty, l.product_id, l.qty).changes !== 1) throw bad(`"${l.name}" just sold out`);
    }
    addEvent(id, status, status === 'awaiting_payment' ? 'Order created, waiting for eSewa payment' : 'Order placed (cash on delivery)');
    db.prepare('DELETE FROM cart_items WHERE user_id=?').run(user.id);
    return id;
  });
  notify(user.id, 'order', `Order #${result} received`, f.payment_method === 'esewa' ? 'Complete the eSewa payment to confirm it.' : `We will deliver on ${f.delivery_date}. Pay cash on delivery.`, `/order.html?id=${result}`);
  if (f.payment_method === 'cod') { sellerNotifyNewOrder(result); notifyAdmins('order', `New COD order #${result}`, `Rs. ${orderFull(result).total} to ${f.district}`, '/admin.html#orders'); }
  const order = orderFull(result, user);
  return { order, payment: f.payment_method === 'esewa' ? startPayment(order, req) : null };
}

// ---- payments ----
function startPayment(order, req) {
  const txnUuid = `SW${order.id}-${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
  db.prepare(`INSERT INTO payments (order_id,provider,txn_uuid,amount) VALUES (?,?,?,?)`).run(order.id, 'esewa:' + config.PAYMENT_MODE, txnUuid, order.total);
  return esewa.buildForm({ amount: order.subtotal, delivery: order.delivery_fee, txnUuid, req });
}

function markPaid(txnUuid, ref, raw) {
  const pay = db.prepare('SELECT * FROM payments WHERE txn_uuid=?').get(txnUuid);
  if (!pay) throw new HttpError(404, 'Unknown payment');
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(pay.order_id);
  if (pay.status === 'success') return { order: o, already: true }; // idempotent (user refreshed the callback URL)
  if (o.status === 'cancelled') {
    db.prepare(`UPDATE payments SET status='refunded', provider_ref=?, raw=?, updated_at=datetime('now') WHERE id=?`).run(ref, raw, pay.id);
    throw bad('This order was cancelled before payment arrived. The amount will be refunded.');
  }
  tx(() => {
    db.prepare(`UPDATE payments SET status='success', provider_ref=?, raw=?, updated_at=datetime('now') WHERE id=?`).run(ref, raw, pay.id);
    db.prepare(`UPDATE orders SET payment_status='paid', paid_at=datetime('now'), status = CASE WHEN status='awaiting_payment' THEN 'pending' ELSE status END WHERE id=?`).run(o.id);
    addEvent(o.id, 'pending', `Payment of Rs. ${pay.amount} received via eSewa (ref ${ref})`);
  });
  notify(o.user_id, 'payment', `Payment received for order #${o.id}`, `Rs. ${pay.amount} paid via eSewa. Your order is now confirmed with the makers.`, `/order.html?id=${o.id}`);
  notifyAdmins('payment', `Payment received: order #${o.id}`, `Rs. ${pay.amount} via eSewa`, '/admin.html#orders');
  sellerNotifyNewOrder(o.id);
  return { order: db.prepare('SELECT * FROM orders WHERE id=?').get(o.id), already: false };
}
function markPaymentFailed(txnUuid, raw) {
  const pay = db.prepare('SELECT * FROM payments WHERE txn_uuid=?').get(txnUuid);
  if (!pay || pay.status === 'success') return pay && { order_id: pay.order_id };
  db.prepare(`UPDATE payments SET status='failed', raw=?, updated_at=datetime('now') WHERE id=?`).run(raw || null, pay.id);
  const o = db.prepare('SELECT user_id FROM orders WHERE id=?').get(pay.order_id);
  notify(o.user_id, 'payment', `Payment failed for order #${pay.order_id}`, 'No money was taken. You can retry the payment from your order page.', `/order.html?id=${pay.order_id}`);
  return { order_id: pay.order_id };
}

// ---- cancellation (restocks, refunds if paid) ----
function cancelOrder(id, reason, actor) {
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
  tx(() => {
    for (const i of db.prepare('SELECT product_id, qty FROM order_items WHERE order_id=?').all(id))
      if (i.product_id) db.prepare('UPDATE products SET stock = stock + ? WHERE id=?').run(i.qty, i.product_id);
    db.prepare(`UPDATE orders SET status='cancelled', cancel_reason=?, payment_status = CASE WHEN payment_status='paid' THEN 'refunded' ELSE payment_status END WHERE id=?`).run(reason, id);
    if (o.payment_status === 'paid') db.prepare(`UPDATE payments SET status='refunded', updated_at=datetime('now') WHERE order_id=? AND status='success'`).run(id);
    addEvent(id, 'cancelled', reason);
    if (actor) audit(actor.id, 'order.cancel', 'order', id, reason);
  });
  notify(o.user_id, 'order', `Order #${id} cancelled`, o.payment_status === 'paid' ? `${reason}. Your payment of Rs. ${o.total} will be refunded to eSewa.` : reason, `/order.html?id=${id}`);
  for (const s of db.prepare('SELECT DISTINCT seller_id FROM order_items WHERE order_id=?').all(id))
    notifySeller(s.seller_id, 'order', `Order #${id} cancelled`, 'Stop preparing the items from this order.', '/seller.html#orders');
}

// ---- admin status changes ----
function changeStatus(id, status, { note, force, actor }) {
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
  if (!o) throw new HttpError(404, 'Order not found');
  if (!STATUS_LABEL[status]) throw bad('Invalid status');
  if (o.status === status) return orderFull(id, actor);
  if (['delivered', 'cancelled'].includes(o.status)) throw bad(`A ${o.status} order cannot be changed`);
  if (status === 'cancelled') { cancelOrder(id, note || 'Cancelled by Swaad', actor); return orderFull(id, actor); }
  if (o.status === 'awaiting_payment') throw bad('This order is still waiting for the customer\'s eSewa payment');
  if (status === 'awaiting_payment' || FLOW.indexOf(status) < FLOW.indexOf(o.status)) throw bad('Orders can only move forward');
  if (status === 'out_for_delivery' && !force) {
    const open = db.prepare(`SELECT DISTINCT s.business_name FROM order_items oi JOIN sellers s ON s.id=oi.seller_id WHERE oi.order_id=? AND oi.fulfil_status<>'packed'`).all(id);
    if (open.length) throw bad(`Waiting for makers to pack: ${open.map((x) => x.business_name).join(', ')}`, { code: 'NOT_PACKED' });
  }
  tx(() => {
    db.prepare('UPDATE orders SET status=? WHERE id=?').run(status, id);
    if (status === 'delivered') {
      db.prepare(`UPDATE orders SET delivered_at=datetime('now'), payment_status = CASE WHEN payment_method='cod' THEN 'paid' ELSE payment_status END,
        paid_at = CASE WHEN payment_method='cod' AND paid_at IS NULL THEN datetime('now') ELSE paid_at END WHERE id=?`).run(id);
    }
    addEvent(id, status, note || null);
    audit(actor && actor.id, 'order.status', 'order', id, status);
  });
  const msg = { confirmed: 'The makers have confirmed your order.', preparing: 'Your order is being freshly prepared.',
    out_for_delivery: `On its way. Expected ${o.delivery_date} (${geo.SLOTS[o.delivery_slot]}).`, delivered: 'Delivered. Enjoy! Please leave a review for the products you liked.' }[status];
  notify(o.user_id, status === 'out_for_delivery' || status === 'delivered' ? 'delivery' : 'order', `Order #${id}: ${STATUS_LABEL[status]}`, msg, `/order.html?id=${id}`);
  if (status === 'delivered') for (const s of db.prepare('SELECT seller_id, SUM(seller_amount) amt FROM order_items WHERE order_id=? GROUP BY seller_id').all(id))
    notifySeller(s.seller_id, 'payout', `Order #${id} delivered`, `Rs. ${s.amt} is now available in your earnings.`, '/seller.html#earnings');
  return orderFull(id, actor);
}

// ---- housekeeping: release stock held by unpaid eSewa orders ----
function expireUnpaid() {
  const rows = db.prepare(`SELECT id FROM orders WHERE status='awaiting_payment' AND created_at < datetime('now', ?)`).all(`-${config.UNPAID_ORDER_MINUTES} minutes`);
  for (const r of rows) cancelOrder(r.id, `eSewa payment not completed within ${config.UNPAID_ORDER_MINUTES} minutes`);
  return rows.length;
}

module.exports = { FLOW, STATUS_LABEL, splitLine, cartDetails, validateDelivery, orderFull, createOrder, startPayment, markPaid, markPaymentFailed, cancelOrder, changeStatus, expireUnpaid, addEvent };
