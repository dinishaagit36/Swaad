'use strict';
// Admin API. Privacy rules: admins can review/edit almost everything, but never see passwords,
// never see sellers' payout account numbers (eSewa/Khalti/bank), and cannot change anyone's profile photo.
const config = require('../config');
const { db, tx, audit } = require('../db');
const { HttpError, bad, str, route, send } = require('../http');
const { requireAdmin } = require('../auth');
const { cleanUser, cleanSeller } = require('./auth');
const orders = require('../services/orders');
const bi = require('../services/bi');
const { notify } = require('../services/notify');
const { earnings } = require('./seller');
const { PRODUCT_SELECT, shape } = require('./catalog');

route('GET', '/api/admin/bi', (ctx) => { requireAdmin(ctx); return bi.dashboard(ctx.query.days); });

// ----- orders -----
route('GET', '/api/admin/orders', (ctx) => {
  requireAdmin(ctx);
  let sql = 'SELECT id FROM orders WHERE 1=1'; const args = [];
  const { status, q, payment, from, to } = ctx.query;
  if (status) { sql += ' AND status=?'; args.push(status); }
  if (payment) { sql += ' AND payment_method=?'; args.push(payment); }
  if (from) { sql += ' AND date(created_at)>=?'; args.push(from); }
  if (to) { sql += ' AND date(created_at)<=?'; args.push(to); }
  if (q) { sql += ' AND (customer_name LIKE ? OR phone LIKE ? OR CAST(id AS TEXT)=?)'; args.push(`%${q}%`, `%${q}%`, q.replace('#', '')); }
  sql += ' ORDER BY id DESC LIMIT 300';
  return { orders: db.prepare(sql).all(...args).map((r) => orders.orderFull(r.id, ctx.user)) };
});
route('PUT', '/api/admin/orders/:id/status', (ctx) => {
  const admin = requireAdmin(ctx);
  return { order: orders.changeStatus(Number(ctx.params.id), ctx.body.status, { note: str(ctx.body.note, 200), force: !!ctx.body.force, actor: admin }) };
});
route('GET', '/api/admin/export/orders.csv', (ctx) => {
  requireAdmin(ctx);
  const rows = db.prepare(`SELECT o.id, o.created_at, o.status, o.payment_method, o.payment_status, o.customer_name, o.district, o.municipality,
      o.delivery_date, o.subtotal, o.delivery_fee, o.total, o.commission_total, o.seller_total FROM orders o ORDER BY o.id`).all();
  const head = Object.keys(rows[0] || { id: 1 });
  const cell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; // also blocks CSV-formula injection
  const csv = [head.join(','), ...rows.map((r) => head.map((h) => cell(r[h])).join(','))].join('\n');
  return { raw: csv, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="swaad-orders.csv"' } };
});

// ----- users (customers, sellers, admins) -----
const USER_COLS = `u.id,u.name,u.phone,u.email,u.gender,u.dob,u.province,u.district,u.municipality,u.ward,u.address,u.landmark,u.map_url,u.avatar,u.role,u.status,u.created_at,u.last_login`;
route('GET', '/api/admin/users', (ctx) => {
  requireAdmin(ctx);
  let sql = `SELECT ${USER_COLS},
      (SELECT COUNT(*) FROM orders WHERE user_id=u.id AND status NOT IN ('cancelled','awaiting_payment')) orders,
      (SELECT COALESCE(SUM(total),0) FROM orders WHERE user_id=u.id AND status NOT IN ('cancelled','awaiting_payment')) spent FROM users u WHERE 1=1`;
  const args = [];
  if (ctx.query.role) { sql += ' AND u.role=?'; args.push(ctx.query.role); }
  if (ctx.query.q) { sql += ' AND (u.name LIKE ? OR u.phone LIKE ? OR u.email LIKE ?)'; args.push(...Array(3).fill(`%${ctx.query.q}%`)); }
  return { users: db.prepare(sql + ' ORDER BY u.id DESC LIMIT 300').all(...args) };
});
route('GET', '/api/admin/users/:id', (ctx) => {
  requireAdmin(ctx);
  const u = db.prepare(`SELECT ${USER_COLS} FROM users u WHERE u.id=?`).get(ctx.params.id);
  if (!u) throw new HttpError(404, 'User not found');
  const n = (sql) => db.prepare(sql).get(u.id).n;
  return { user: u, activity: {
    orders: n('SELECT COUNT(*) n FROM orders WHERE user_id=?'), reviews: n('SELECT COUNT(*) n FROM reviews WHERE user_id=?'),
    favourites: n('SELECT COUNT(*) n FROM wishlist WHERE user_id=?'), cart_items: n('SELECT COUNT(*) n FROM cart_items WHERE user_id=?') },
    recent_orders: db.prepare('SELECT id,status,total,created_at FROM orders WHERE user_id=? ORDER BY id DESC LIMIT 5').all(u.id) };
});
route('PUT', '/api/admin/users/:id', (ctx) => {
  const admin = requireAdmin(ctx);
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(ctx.params.id);
  if (!u) throw new HttpError(404, 'User not found');
  // whitelist: photo, password and role are deliberately not editable here
  const f = cleanUser({ ...u, ...ctx.body }, { requirePassword: false });
  if (db.prepare('SELECT 1 FROM users WHERE phone=? AND id<>?').get(f.phone, u.id)) throw new HttpError(409, 'That phone number is used by another account');
  if (db.prepare('SELECT 1 FROM users WHERE email=? AND id<>?').get(f.email, u.id)) throw new HttpError(409, 'That email is used by another account');
  db.prepare(`UPDATE users SET name=?,phone=?,email=?,gender=?,dob=?,province=?,district=?,municipality=?,ward=?,address=?,landmark=?,map_url=? WHERE id=?`)
    .run(f.name, f.phone, f.email, f.gender, f.dob, f.province, f.district, f.municipality, f.ward, f.address, f.landmark, f.map_url, u.id);
  audit(admin.id, 'user.edit', 'user', u.id, `edited ${u.role} ${u.name}`);
  return { ok: true };
});
route('PUT', '/api/admin/users/:id/status', (ctx) => {
  const admin = requireAdmin(ctx);
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(ctx.params.id);
  if (!u) throw new HttpError(404, 'User not found');
  if (u.id === admin.id) throw bad('You cannot block your own account');
  const status = ctx.body.status === 'blocked' ? 'blocked' : 'active';
  db.prepare('UPDATE users SET status=? WHERE id=?').run(status, u.id);
  if (status === 'blocked') db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
  audit(admin.id, `user.${status}`, 'user', u.id, u.name);
  return { ok: true, status };
});

// ----- sellers -----
const maskSeller = (s) => { const { payout_account, ...rest } = s; return { ...rest, payout_account_on_file: !!payout_account }; }; // admin never sees the account number
route('GET', '/api/admin/sellers', (ctx) => {
  requireAdmin(ctx);
  const rows = db.prepare(`SELECT s.*, u.name AS owner_name, u.phone AS owner_phone, u.email AS owner_email, u.avatar,
      (SELECT COUNT(*) FROM products p WHERE p.seller_id=s.id AND p.active=1) AS products,
      (SELECT COALESCE(SUM(oi.line_total),0) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.seller_id=s.id AND o.status NOT IN ('cancelled','awaiting_payment')) AS gmv
    FROM sellers s JOIN users u ON u.id=s.user_id ORDER BY (s.status='pending') DESC, s.business_name`).all();
  return { sellers: rows.map(maskSeller) };
});
route('PUT', '/api/admin/sellers/:id', (ctx) => {
  const admin = requireAdmin(ctx);
  const s = db.prepare('SELECT * FROM sellers WHERE id=?').get(ctx.params.id);
  if (!s) throw new HttpError(404, 'Seller not found');
  // keep the seller's own payout details; admin input for them is ignored
  const f = cleanSeller({ ...s, ...ctx.body, payout_method: s.payout_method, payout_account: s.payout_account });
  let rate = s.commission_rate;
  if (ctx.body.commission_rate !== undefined) {
    rate = Number(ctx.body.commission_rate);
    if (!(rate >= 0 && rate < 0.6)) throw bad('Commission must be between 0% and 60%');
  }
  db.prepare(`UPDATE sellers SET business_name=?,business_type=?,pan_no=?,registration_no=?,registered_address=?,contact_phone=?,contact_email=?,website=?,bio=?,district=?,commission_rate=? WHERE id=?`)
    .run(f.business_name, f.business_type, f.pan_no, f.registration_no, f.registered_address, f.contact_phone, f.contact_email, f.website, f.bio, f.district, rate, s.id);
  if (rate !== s.commission_rate) audit(admin.id, 'seller.commission', 'seller', s.id, `${s.commission_rate} -> ${rate}`);
  audit(admin.id, 'seller.edit', 'seller', s.id, f.business_name);
  return { ok: true };
});
route('PUT', '/api/admin/sellers/:id/status', (ctx) => {
  const admin = requireAdmin(ctx);
  const s = db.prepare('SELECT * FROM sellers WHERE id=?').get(ctx.params.id);
  if (!s) throw new HttpError(404, 'Seller not found');
  const status = ctx.body.status;
  if (!['approved', 'suspended', 'pending'].includes(status)) throw bad('Invalid status');
  db.prepare(`UPDATE sellers SET status=?, approved_at = CASE WHEN ?='approved' THEN datetime('now') ELSE approved_at END WHERE id=?`).run(status, status, s.id);
  audit(admin.id, `seller.${status}`, 'seller', s.id, s.business_name);
  notify(s.user_id, 'system', status === 'approved' ? 'Your seller account is approved' : status === 'suspended' ? 'Your seller account was suspended' : 'Your seller account is under review',
    status === 'approved' ? 'You can now list products and receive orders.' : 'Please contact Swaad support for details.', '/seller.html');
  return { ok: true, status };
});

// ----- all products (admin may correct or hide anything) -----
route('GET', '/api/admin/products', (ctx) => {
  requireAdmin(ctx);
  return { products: db.prepare(PRODUCT_SELECT + ' ORDER BY s.business_name, p.category, p.name').all().map(shape) };
});
route('PUT', '/api/admin/products/:id', (ctx) => {
  const admin = requireAdmin(ctx);
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(ctx.params.id);
  if (!p) throw new HttpError(404, 'Product not found');
  const name = str(ctx.body.name ?? p.name, 100), price = Number(ctx.body.price ?? p.price), stock = Number(ctx.body.stock ?? p.stock);
  if (name.length < 2) throw bad('Product name is required');
  if (!Number.isInteger(price) || price <= 0) throw bad('Price must be a positive whole number');
  if (!Number.isInteger(stock) || stock < 0) throw bad('Stock must be 0 or more');
  const active = ctx.body.active === undefined ? p.active : (ctx.body.active ? 1 : 0);
  db.prepare('UPDATE products SET name=?,price=?,stock=?,active=?,description=?,ingredients=?,shelf_life=? WHERE id=?')
    .run(name, price, stock, active, str(ctx.body.description ?? p.description, 500) || null, str(ctx.body.ingredients ?? p.ingredients, 300) || null, str(ctx.body.shelf_life ?? p.shelf_life, 40) || null, p.id);
  audit(admin.id, 'product.edit', 'product', p.id, name);
  return { ok: true };
});

// ----- payouts: Swaad settles each seller's delivered, unpaid earnings -----
route('GET', '/api/admin/payouts', (ctx) => {
  requireAdmin(ctx);
  const sellers = db.prepare('SELECT s.id, s.business_name, s.payout_method, (s.payout_account IS NOT NULL AND s.payout_account<>\'\') AS account_on_file, s.status FROM sellers s ORDER BY s.business_name').all()
    .map((s) => ({ ...s, account_on_file: !!s.account_on_file, ...earnings(s.id) }));
  return { sellers, history: db.prepare(`SELECT p.id,p.amount,p.reference,p.note,p.created_at,s.business_name FROM payouts p JOIN sellers s ON s.id=p.seller_id ORDER BY p.id DESC LIMIT 50`).all(),
    totals: { commission_earned: db.prepare(`SELECT COALESCE(SUM(oi.commission_amount),0) v FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status='delivered'`).get().v } };
});
route('POST', '/api/admin/payouts', (ctx) => {
  const admin = requireAdmin(ctx);
  const s = db.prepare('SELECT * FROM sellers WHERE id=?').get(Number(ctx.body.seller_id));
  if (!s) throw new HttpError(404, 'Seller not found');
  if (!s.payout_account) throw bad('This seller has not added a payout account yet');
  const result = tx(() => {
    const items = db.prepare(`SELECT oi.id, oi.seller_amount FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.seller_id=? AND o.status='delivered' AND oi.payout_id IS NULL`).all(s.id);
    const amount = items.reduce((a, i) => a + i.seller_amount, 0);
    if (!amount) throw bad('Nothing is available to pay out yet. Earnings become available once orders are delivered.');
    const r = db.prepare('INSERT INTO payouts (seller_id,amount,note,created_by) VALUES (?,?,?,?)').run(s.id, amount, str(ctx.body.note, 200) || null, admin.id);
    const id = Number(r.lastInsertRowid);
    const ref = `PO-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(id).padStart(4, '0')}`;
    db.prepare('UPDATE payouts SET reference=? WHERE id=?').run(ref, id);
    const mark = db.prepare('UPDATE order_items SET payout_id=? WHERE id=?');
    for (const i of items) mark.run(id, i.id);
    return { id, amount, reference: ref, lines: items.length };
  });
  audit(admin.id, 'payout.create', 'seller', s.id, `${result.reference} Rs. ${result.amount}`);
  notify(s.user_id, 'payout', `Payout of Rs. ${result.amount} sent`, `Reference ${result.reference}. Sent to your ${s.payout_method} account on file.`, '/seller.html#earnings');
  return { status: 201, body: result };
});

// ----- announcements + audit trail -----
route('POST', '/api/admin/announce', (ctx) => {
  const admin = requireAdmin(ctx);
  const title = str(ctx.body.title, 100), body = str(ctx.body.body, 300);
  if (title.length < 3 || body.length < 3) throw bad('Please write a title and a message');
  const role = { customers: 'customer', sellers: 'seller' }[ctx.body.audience];
  const users = role ? db.prepare(`SELECT id FROM users WHERE role=? AND status='active'`).all(role) : db.prepare(`SELECT id FROM users WHERE role<>'admin' AND status='active'`).all();
  for (const u of users) notify(u.id, 'system', title, body, null);
  audit(admin.id, 'announce', 'users', null, `${title} -> ${users.length}`);
  return { sent: users.length };
});
route('GET', '/api/admin/audit', (ctx) => {
  requireAdmin(ctx);
  return { log: db.prepare(`SELECT a.id,a.action,a.entity,a.entity_id,a.detail,a.created_at,u.name actor FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 100`).all() };
});
