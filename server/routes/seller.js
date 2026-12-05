'use strict';
// Seller (maker) dashboard API: profile, products & stock, orders to pack, earnings.
const config = require('../config');
const { db, audit } = require('../db');
const { HttpError, bad, str, route } = require('../http');
const { requireSeller } = require('../auth');
const { cleanSeller, cleanUser } = require('./auth');
const { saveImage } = require('../services/uploads');
const { notifyAdmins, notify } = require('../services/notify');
const { PRODUCT_SELECT, shape } = require('./catalog');

// Earnings rule: a line is "pending" until the order is delivered, then "available" until Swaad pays it out.
const LIVE = `o.status NOT IN ('cancelled','awaiting_payment')`;
function earnings(sellerId) {
  const one = (sql) => db.prepare(sql).get(sellerId);
  return {
    pending: one(`SELECT COALESCE(SUM(oi.seller_amount),0) v FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.seller_id=? AND ${LIVE} AND o.status<>'delivered'`).v,
    available: one(`SELECT COALESCE(SUM(oi.seller_amount),0) v FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.seller_id=? AND o.status='delivered' AND oi.payout_id IS NULL`).v,
    paid: one(`SELECT COALESCE(SUM(amount),0) v FROM payouts WHERE seller_id=?`).v,
    gross: one(`SELECT COALESCE(SUM(oi.line_total),0) v FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.seller_id=? AND ${LIVE}`).v,
    commission: one(`SELECT COALESCE(SUM(oi.commission_amount),0) v FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.seller_id=? AND ${LIVE}`).v,
  };
}

route('GET', '/api/seller/overview', (ctx) => {
  const { seller } = requireSeller(ctx);
  const q = (sql) => db.prepare(sql).get(seller.id).v;
  return {
    seller: { id: seller.id, business_name: seller.business_name, status: seller.status, commission_rate: seller.commission_rate },
    earnings: earnings(seller.id),
    products: q('SELECT COUNT(*) v FROM products WHERE seller_id=? AND active=1'),
    out_of_stock: q('SELECT COUNT(*) v FROM products WHERE seller_id=? AND active=1 AND stock=0'),
    to_pack: q(`SELECT COUNT(DISTINCT oi.order_id) v FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.seller_id=? AND oi.fulfil_status<>'packed' AND o.status IN ('pending','confirmed','preparing')`),
    low_stock: db.prepare('SELECT id,name,stock FROM products WHERE seller_id=? AND active=1 AND stock<=10 ORDER BY stock LIMIT 8').all(seller.id),
    top: db.prepare(`SELECT oi.name, SUM(oi.qty) sold, SUM(oi.seller_amount) revenue FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE oi.seller_id=? AND ${LIVE} GROUP BY oi.name ORDER BY sold DESC LIMIT 5`).all(seller.id),
    last14: db.prepare(`SELECT date(o.created_at) d, SUM(oi.seller_amount) revenue FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE oi.seller_id=? AND ${LIVE} AND o.created_at >= datetime('now','-13 days') GROUP BY d ORDER BY d`).all(seller.id),
    rating: db.prepare(`SELECT AVG(r.rating) avg, COUNT(*) n FROM reviews r JOIN products p ON p.id=r.product_id WHERE p.seller_id=? AND r.parent_id IS NULL`).get(seller.id),
  };
});

// ----- own business + personal details (payout account is visible only to its owner) -----
route('GET', '/api/seller/profile', (ctx) => {
  const { user, seller } = requireSeller(ctx);
  const { password_hash, ...u } = user;
  return { user: u, seller };
});
route('PUT', '/api/seller/profile', (ctx) => {
  const { user, seller } = requireSeller(ctx);
  const f = cleanSeller({ ...seller, ...ctx.body });
  if (f.business_name.toLowerCase() !== seller.business_name.toLowerCase() && db.prepare('SELECT 1 FROM sellers WHERE business_name=? COLLATE NOCASE AND id<>?').get(f.business_name, seller.id))
    throw new HttpError(409, 'A business with that name already exists');
  db.prepare(`UPDATE sellers SET business_name=?,business_type=?,pan_no=?,registration_no=?,registered_address=?,contact_phone=?,contact_email=?,website=?,bio=?,district=?,payout_method=?,payout_account=? WHERE id=?`)
    .run(f.business_name, f.business_type, f.pan_no, f.registration_no, f.registered_address, f.contact_phone, f.contact_email, f.website, f.bio, f.district, f.payout_method, f.payout_account, seller.id);
  if (f.pan_no !== seller.pan_no || f.payout_account !== seller.payout_account) audit(user.id, 'seller.sensitive_edit', 'seller', seller.id, 'PAN or payout account changed');
  if (ctx.body.personal) {  // personal details of the owner (name, phone, email, address)
    const p = cleanUser({ ...user, ...ctx.body.personal }, { requirePassword: false });
    if (db.prepare('SELECT 1 FROM users WHERE phone=? AND id<>?').get(p.phone, user.id)) throw new HttpError(409, 'That phone number is used by another account');
    if (db.prepare('SELECT 1 FROM users WHERE email=? AND id<>?').get(p.email, user.id)) throw new HttpError(409, 'That email is used by another account');
    db.prepare(`UPDATE users SET name=?,phone=?,email=?,gender=?,dob=?,province=?,district=?,municipality=?,ward=?,address=?,landmark=?,map_url=? WHERE id=?`)
      .run(p.name, p.phone, p.email, p.gender, p.dob, p.province, p.district, p.municipality, p.ward, p.address, p.landmark, p.map_url, user.id);
  }
  return { seller: db.prepare('SELECT * FROM sellers WHERE id=?').get(seller.id) };
});

// ----- products -----
function productFields(b) {
  const category = str(b.category, 30).toLowerCase(), name = str(b.name, 100);
  const price = Number(b.price), stock = Number(b.stock);
  if (!config.CATEGORIES.includes(category)) throw bad('Invalid category');
  if (name.length < 2) throw bad('Product name is required');
  if (!Number.isInteger(price) || price <= 0 || price > 100000) throw bad('Price must be a positive whole number of rupees');
  if (!Number.isInteger(stock) || stock < 0 || stock > 100000) throw bad('Stock must be 0 or more');
  const image = str(b.image, 200) || null;
  if (image && !/^(\/uploads\/[\w.-]+|assets\/[^\\]+)$/.test(image)) throw bad('Invalid image path');
  return { category, name, price, stock, image, shelf_life: str(b.shelf_life, 40) || null, description: str(b.description, 500) || null,
    ingredients: str(b.ingredients, 300) || null, is_veg: b.is_veg === false || b.is_veg === 0 ? 0 : 1, active: b.active === false || b.active === 0 ? 0 : 1 };
}
route('GET', '/api/seller/products', (ctx) => {
  const { seller } = requireSeller(ctx);
  return { products: db.prepare(PRODUCT_SELECT + ' WHERE p.seller_id=? ORDER BY p.active DESC, p.category, p.name').all(seller.id).map(shape) };
});
route('POST', '/api/seller/products', (ctx) => {
  const { user, seller } = requireSeller(ctx, { approved: true });
  const f = productFields(ctx.body);
  const r = db.prepare(`INSERT INTO products (seller_id,category,name,image,price,shelf_life,description,ingredients,is_veg,stock,active) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(seller.id, f.category, f.name, f.image, f.price, f.shelf_life, f.description, f.ingredients, f.is_veg, f.stock, f.active);
  audit(user.id, 'product.create', 'product', Number(r.lastInsertRowid), f.name);
  return { status: 201, body: { id: Number(r.lastInsertRowid) } };
});
function ownProduct(seller, id) {
  const p = db.prepare('SELECT * FROM products WHERE id=? AND seller_id=?').get(id, seller.id);
  if (!p) throw new HttpError(404, 'Product not found in your shop');
  return p;
}
route('PUT', '/api/seller/products/:id', (ctx) => {
  const { user, seller } = requireSeller(ctx, { approved: true });
  const p = ownProduct(seller, ctx.params.id);
  const f = productFields({ ...p, ...ctx.body });
  db.prepare(`UPDATE products SET category=?,name=?,image=?,price=?,shelf_life=?,description=?,ingredients=?,is_veg=?,stock=?,active=? WHERE id=?`)
    .run(f.category, f.name, f.image, f.price, f.shelf_life, f.description, f.ingredients, f.is_veg, f.stock, f.active, p.id);
  if (f.price !== p.price) audit(user.id, 'product.price', 'product', p.id, `${p.price} -> ${f.price}`);
  return { ok: true };
});
// quick stock / availability toggle ("mark out of stock")
route('PUT', '/api/seller/products/:id/stock', (ctx) => {
  const { seller } = requireSeller(ctx, { approved: true });
  const p = ownProduct(seller, ctx.params.id);
  const stock = ctx.body.stock === undefined ? p.stock : Number(ctx.body.stock);
  if (!Number.isInteger(stock) || stock < 0 || stock > 100000) throw bad('Stock must be 0 or more');
  const active = ctx.body.active === undefined ? p.active : (ctx.body.active ? 1 : 0);
  db.prepare('UPDATE products SET stock=?, active=? WHERE id=?').run(stock, active, p.id);
  return { ok: true, stock, active: !!active };
});
route('DELETE', '/api/seller/products/:id', (ctx) => {
  const { seller } = requireSeller(ctx, { approved: true });
  const p = ownProduct(seller, ctx.params.id);
  db.prepare('UPDATE products SET active=0 WHERE id=?').run(p.id); // soft delete keeps past orders intact
  return { ok: true };
});
route('POST', '/api/seller/upload', (ctx) => {
  requireSeller(ctx, { approved: true });
  return { path: saveImage(ctx.body.data, 'product') };
}, { bodyLimit: 3e6 });

// ----- orders to pack (customer contact details are NOT shared with makers; Swaad delivers) -----
route('GET', '/api/seller/orders', (ctx) => {
  const { seller } = requireSeller(ctx);
  const rows = db.prepare(`SELECT oi.id AS item_id, oi.order_id, oi.name, oi.image, oi.qty, oi.unit_price, oi.line_total, oi.commission_amount, oi.seller_amount, oi.fulfil_status,
      o.status AS order_status, o.created_at, o.delivery_date, o.delivery_slot, o.district, o.is_gift, o.payment_status, o.payment_method,
      substr(o.customer_name, 1, instr(o.customer_name || ' ', ' ') - 1) AS customer_first_name
    FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.seller_id=? AND o.status<>'awaiting_payment' ORDER BY o.id DESC, oi.id`).all(seller.id);
  const groups = new Map();
  for (const r of rows) {
    if (!groups.has(r.order_id)) groups.set(r.order_id, { order_id: r.order_id, order_status: r.order_status, created_at: r.created_at, delivery_date: r.delivery_date,
      delivery_slot: r.delivery_slot, district: r.district, is_gift: !!r.is_gift, payment_method: r.payment_method, customer_first_name: r.customer_first_name, items: [], seller_total: 0 });
    const g = groups.get(r.order_id);
    g.items.push({ item_id: r.item_id, name: r.name, image: r.image, qty: r.qty, line_total: r.line_total, commission_amount: r.commission_amount, seller_amount: r.seller_amount, fulfil_status: r.fulfil_status });
    g.seller_total += r.seller_amount;
  }
  return { orders: [...groups.values()] };
});
route('PUT', '/api/seller/items/:id', (ctx) => {
  const { seller } = requireSeller(ctx, { approved: true });
  const item = db.prepare(`SELECT oi.*, o.status AS order_status FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id=? AND oi.seller_id=?`).get(ctx.params.id, seller.id);
  if (!item) throw new HttpError(404, 'Order line not found');
  const status = ctx.body.status;
  if (!['accepted', 'packed'].includes(status)) throw bad('Status must be accepted or packed');
  if (!['pending', 'confirmed', 'preparing'].includes(item.order_status)) throw bad(`This order is ${item.order_status.replace('_', ' ')}, nothing to update`);
  const order = { pending: 0, accepted: 1, packed: 2 };
  if (order[status] <= order[item.fulfil_status]) throw bad(`Already marked ${item.fulfil_status}`);
  db.prepare('UPDATE order_items SET fulfil_status=? WHERE id=?').run(status, item.id);
  const left = db.prepare(`SELECT COUNT(*) n FROM order_items WHERE order_id=? AND fulfil_status<>'packed'`).get(item.order_id).n;
  if (status === 'packed' && left === 0) notifyAdmins('order', `Order #${item.order_id} fully packed`, 'All makers have packed their items. Ready for dispatch.', '/admin.html#orders');
  return { ok: true, fulfil_status: status };
});

// ----- earnings -----
route('GET', '/api/seller/earnings', (ctx) => {
  const { seller } = requireSeller(ctx);
  const lines = db.prepare(`SELECT oi.order_id, oi.name, oi.qty, oi.line_total, oi.commission_rate, oi.commission_amount, oi.seller_amount, o.status AS order_status, o.created_at,
      CASE WHEN oi.payout_id IS NOT NULL THEN 'paid out' WHEN o.status='delivered' THEN 'available' ELSE 'pending delivery' END AS state
    FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.seller_id=? AND o.status NOT IN ('cancelled','awaiting_payment') ORDER BY oi.id DESC LIMIT 200`).all(seller.id);
  return { summary: earnings(seller.id), rate: seller.commission_rate, lines,
    payouts: db.prepare('SELECT id,amount,reference,note,created_at FROM payouts WHERE seller_id=? ORDER BY id DESC').all(seller.id) };
});

module.exports = { earnings };
