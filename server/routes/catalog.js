'use strict';
// Public catalogue: config, geography, categories, products, makers, reviews, votes, testimonials.
const config = require('../config');
const { db } = require('../db');
const { HttpError, bad, str, route } = require('../http');
const { requireUser, requireAdmin, sellerOf } = require('../auth');
const geo = require('../services/geo');
const { notify, notifySeller } = require('../services/notify');

const CAT_LABEL = { pickles: 'Pickles', jam: 'Jam', titaura: 'Titaura', spreads: 'Spreads' };
const CAT_COVER = { pickles: 'assets/pickles.jpg', jam: 'assets/jam.jpg', titaura: 'assets/titaura.jpg', spreads: 'assets/spread.jpg' };

route('GET', '/api/config', () => ({
  founded: 2020, payment_mode: config.PAYMENT_MODE, demo: config.DEMO_MODE,
  commission_rate: config.COMMISSION_RATE, free_delivery_above: config.FREE_DELIVERY_ABOVE, delivery_fees: config.DELIVERY_FEES,
  lead_days: config.LEAD_DAYS, max_advance_days: config.MAX_ADVANCE_DAYS, slots: geo.SLOTS,
  contact: config.CONTACT,
}));
route('GET', '/api/geo', () => ({ provinces: geo.GEO }));
route('GET', '/api/delivery-window', (ctx) => {
  const d = String(ctx.query.district || '');
  if (!geo.DISTRICT_TO_PROVINCE.has(d)) throw bad('Unknown district');
  const w = geo.deliveryWindow(d);
  return { ...w, province: geo.DISTRICT_TO_PROVINCE.get(d), fee: config.DELIVERY_FEES[w.zone], slots: geo.SLOTS };
});

// Used by the delivery form: turn a pasted Google Maps / OpenStreetMap link (or "lat,lng") into coordinates.
route('POST', '/api/geo/parse-map', (ctx) => {
  const p = geo.parseMapInput(ctx.body.input);
  if (!p) throw bad('Paste a map link or "lat,lng" first');
  return { lat: p.lat, lng: p.lng, url: p.url, osm: geo.osmLink(p.lat, p.lng), google: geo.googleLink(p.lat, p.lng) };
});

route('GET', '/api/categories', () => {
  const counts = Object.fromEntries(db.prepare(`SELECT category, COUNT(*) n FROM products p JOIN sellers s ON s.id=p.seller_id
    WHERE p.active=1 AND s.status='approved' GROUP BY category`).all().map((r) => [r.category, r.n]));
  return { categories: config.CATEGORIES.map((k) => ({ key: k, label: CAT_LABEL[k], cover: CAT_COVER[k], count: counts[k] || 0 })) };
});

// product list SQL, with live rating / like counts computed from reviews and votes
const PRODUCT_SELECT = `SELECT p.id,p.seller_id,p.category,p.name,p.image,p.price,p.shelf_life,p.description,p.ingredients,p.is_veg,p.stock,p.active,p.created_at,
    s.business_name AS seller_name,
    (SELECT COUNT(*) FROM reviews r WHERE r.product_id=p.id AND r.parent_id IS NULL) AS review_count,
    (SELECT AVG(rating) FROM reviews r WHERE r.product_id=p.id AND r.parent_id IS NULL) AS avg_rating,
    p.base_rating,
    (SELECT COUNT(*) FROM product_votes v WHERE v.product_id=p.id AND v.value=1) AS likes,
    (SELECT COUNT(*) FROM product_votes v WHERE v.product_id=p.id AND v.value=-1) AS dislikes,
    (SELECT COALESCE(SUM(qty),0) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=p.id AND o.status NOT IN ('cancelled','awaiting_payment')) AS sold
  FROM products p JOIN sellers s ON s.id=p.seller_id`;
const shape = (p) => ({ ...p, active: !!p.active, is_veg: !!p.is_veg,
  rating: p.avg_rating ? Math.round(p.avg_rating * 10) / 10 : p.base_rating, rating_source: p.avg_rating ? 'reviews' : 'shop' });
module.exports = { PRODUCT_SELECT, shape };

route('GET', '/api/products', (ctx) => {
  const { category, q, sort, seller, veg } = ctx.query;
  let sql = PRODUCT_SELECT + ` WHERE p.active=1 AND s.status='approved'`; const args = [];
  if (category) { sql += ' AND p.category=?'; args.push(category); }
  if (q) { sql += ' AND (p.name LIKE ? OR s.business_name LIKE ?)'; args.push(`%${q}%`, `%${q}%`); }
  if (seller) { sql += ' AND p.seller_id=?'; args.push(Number(seller)); }
  if (veg === '1') sql += ' AND p.is_veg=1';
  const order = { price_asc: 'p.price ASC', price_desc: 'p.price DESC', newest: 'p.id DESC', popular: 'sold DESC, p.name', rating: 'COALESCE(avg_rating, base_rating) DESC, review_count DESC' }[sort] || 'p.category, p.name';
  sql += ` ORDER BY ${order}`;
  return { products: db.prepare(sql).all(...args).map(shape) };
});
route('GET', '/api/products/:id', (ctx) => {
  const p = db.prepare(PRODUCT_SELECT + ' WHERE p.id=? AND p.active=1 AND s.status=\'approved\'').get(ctx.params.id);
  if (!p) throw new HttpError(404, 'Product not found');
  const seller = db.prepare('SELECT s.id,s.business_name,s.bio,s.district,s.status,u.avatar, (s.pan_no IS NOT NULL AND s.registration_no IS NOT NULL) AS registered FROM sellers s JOIN users u ON u.id=s.user_id WHERE s.id=?').get(p.seller_id);
  const mine = ctx.user ? db.prepare('SELECT value FROM product_votes WHERE product_id=? AND user_id=?').get(p.id, ctx.user.id) : null;
  return { product: shape(p), seller: { ...seller, registered: !!seller.registered }, my_vote: mine ? mine.value : 0 };
});
route('POST', '/api/products/:id/vote', (ctx) => {
  const u = requireUser(ctx);
  const value = Number(ctx.body.value);
  if (![1, -1].includes(value)) throw bad('Invalid vote');
  if (!db.prepare('SELECT 1 FROM products WHERE id=?').get(ctx.params.id)) throw new HttpError(404, 'Product not found');
  const cur = db.prepare('SELECT value FROM product_votes WHERE product_id=? AND user_id=?').get(ctx.params.id, u.id);
  if (cur && cur.value === value) db.prepare('DELETE FROM product_votes WHERE product_id=? AND user_id=?').run(ctx.params.id, u.id);
  else db.prepare('INSERT OR REPLACE INTO product_votes (product_id,user_id,value) VALUES (?,?,?)').run(ctx.params.id, u.id, value);
  const c = db.prepare(`SELECT COALESCE(SUM(value=1),0) likes, COALESCE(SUM(value=-1),0) dislikes FROM product_votes WHERE product_id=?`).get(ctx.params.id);
  return { ...c, my_vote: cur && cur.value === value ? 0 : value };
});

route('GET', '/api/sellers', () => ({ sellers: db.prepare(`SELECT s.id, s.business_name, s.bio, s.district, s.business_type, u.avatar,
    (SELECT COUNT(*) FROM products p WHERE p.seller_id=s.id AND p.active=1) AS products,
    (s.pan_no IS NOT NULL AND s.registration_no IS NOT NULL) AS registered
  FROM sellers s JOIN users u ON u.id=s.user_id WHERE s.status='approved' ORDER BY s.business_name`).all().map((x) => ({ ...x, registered: !!x.registered })) }));

// ---------- reviews ----------
const hasReceived = (userId, productId) => !!db.prepare(`SELECT 1 FROM order_items oi JOIN orders o ON o.id=oi.order_id
  WHERE o.user_id=? AND oi.product_id=? AND o.status='delivered' LIMIT 1`).get(userId, productId);

route('GET', '/api/products/:id/reviews', (ctx) => {
  const uid = ctx.user ? ctx.user.id : -1;
  const pid = Number(ctx.params.id);
  const rows = db.prepare(`SELECT r.id, r.user_id, r.parent_id, r.rating, r.text, r.created_at, u.name AS user_name, u.role AS user_role, u.avatar AS user_avatar,
      (SELECT business_name FROM sellers WHERE user_id=u.id) AS business_name,
      EXISTS(SELECT 1 FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.user_id=r.user_id AND oi.product_id=r.product_id AND o.status='delivered') AS verified,
      (SELECT COALESCE(SUM(value=1),0) FROM review_votes WHERE review_id=r.id) AS likes,
      (SELECT COALESCE(SUM(value=-1),0) FROM review_votes WHERE review_id=r.id) AS dislikes,
      (SELECT value FROM review_votes WHERE review_id=r.id AND user_id=?) AS my_vote
    FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.product_id=? ORDER BY r.id DESC`).all(uid, pid);
  const label = (r) => ({ ...r, verified: !!r.verified && r.user_role === 'customer', is_mine: r.user_id === uid,
    display_name: r.user_role === 'admin' ? 'Swaad Team' : (r.user_role === 'seller' ? (r.business_name || r.user_name) : r.user_name),
    badge: r.user_role === 'admin' ? 'Swaad Team' : r.user_role === 'seller' ? 'Maker' : null });
  const top = rows.filter((r) => !r.parent_id).map((r) => ({ ...label(r), replies: [] }));
  const byId = new Map(top.map((r) => [r.id, r]));
  for (const r of rows.slice().reverse()) if (r.parent_id && byId.has(r.parent_id)) byId.get(r.parent_id).replies.push(label(r));
  const rated = top.filter((r) => r.rating);
  const dist = [5, 4, 3, 2, 1].map((s) => ({ stars: s, n: rated.filter((r) => r.rating === s).length }));
  return { reviews: top, count: top.length, average: rated.length ? rated.reduce((s, r) => s + r.rating, 0) / rated.length : null, distribution: dist,
    can_review: !!ctx.user && ctx.user.role === 'customer' && hasReceived(uid, pid),
    my_review: top.find((r) => r.user_id === uid) || null,
    product_seller_user: (db.prepare('SELECT s.user_id FROM products p JOIN sellers s ON s.id=p.seller_id WHERE p.id=?').get(pid) || {}).user_id || null,
    logged_in: !!ctx.user, role: ctx.user ? ctx.user.role : null };
});

route('POST', '/api/products/:id/reviews', (ctx) => {
  const u = requireUser(ctx);
  const text = str(ctx.body.text, 1000);
  if (text.length < 2) throw bad('Please write something');
  const p = db.prepare('SELECT p.id,p.name,p.seller_id,s.user_id AS seller_user FROM products p JOIN sellers s ON s.id=p.seller_id WHERE p.id=?').get(ctx.params.id);
  if (!p) throw new HttpError(404, 'Product not found');
  let parent = null, rating = null;
  if (ctx.body.parent_id) {
    parent = db.prepare('SELECT id,parent_id,user_id FROM reviews WHERE id=? AND product_id=?').get(ctx.body.parent_id, p.id);
    if (!parent || parent.parent_id) throw bad('Invalid review to reply to');
    // replies: the reviewer, the maker of this product, or Swaad. (Keeps feedback threads on-topic.)
    if (!(u.role === 'admin' || u.id === parent.user_id || u.id === p.seller_user)) throw new HttpError(403, 'Only the reviewer, the maker or the Swaad team can reply here');
  } else {
    if (u.role !== 'customer') throw new HttpError(403, 'Only customers can review products');
    if (!hasReceived(u.id, p.id)) throw new HttpError(403, 'You can review a product after your order with it has been delivered');
    if (db.prepare('SELECT 1 FROM reviews WHERE product_id=? AND user_id=? AND parent_id IS NULL').get(p.id, u.id)) throw bad('You already reviewed this product. You can edit your review instead.');
    rating = Number(ctx.body.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw bad('Please choose a rating from 1 to 5');
  }
  const r = db.prepare('INSERT INTO reviews (product_id,user_id,parent_id,rating,text) VALUES (?,?,?,?,?)').run(p.id, u.id, parent ? parent.id : null, rating, text);
  if (parent) { if (parent.user_id !== u.id) notify(parent.user_id, 'review', `Reply to your review of ${p.name}`, text.slice(0, 120), `/shop.html?open=${p.id}`); }
  else notifySeller(p.seller_id, 'review', `New ${rating}-star review on ${p.name}`, text.slice(0, 120), `/shop.html?open=${p.id}`);
  return { status: 201, body: { id: Number(r.lastInsertRowid) } };
});

route('PUT', '/api/reviews/:id', (ctx) => {
  const u = requireUser(ctx);
  const r = db.prepare('SELECT * FROM reviews WHERE id=?').get(ctx.params.id);
  if (!r) throw new HttpError(404, 'Review not found');
  if (r.user_id !== u.id) throw new HttpError(403, 'You can only edit your own review');
  const text = str(ctx.body.text, 1000); if (text.length < 2) throw bad('Please write something');
  let rating = r.rating;
  if (!r.parent_id) { rating = Number(ctx.body.rating); if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw bad('Please choose a rating from 1 to 5'); }
  db.prepare('UPDATE reviews SET text=?, rating=? WHERE id=?').run(text, rating, r.id);
  return { ok: true };
});
route('POST', '/api/reviews/:id/vote', (ctx) => {
  const u = requireUser(ctx);
  const value = Number(ctx.body.value);
  if (![1, -1].includes(value)) throw bad('Invalid vote');
  if (!db.prepare('SELECT 1 FROM reviews WHERE id=?').get(ctx.params.id)) throw new HttpError(404, 'Review not found');
  const cur = db.prepare('SELECT value FROM review_votes WHERE review_id=? AND user_id=?').get(ctx.params.id, u.id);
  if (cur && cur.value === value) db.prepare('DELETE FROM review_votes WHERE review_id=? AND user_id=?').run(ctx.params.id, u.id);
  else db.prepare('INSERT OR REPLACE INTO review_votes (review_id,user_id,value) VALUES (?,?,?)').run(ctx.params.id, u.id, value);
  return { ok: true };
});
route('DELETE', '/api/reviews/:id', (ctx) => {
  const u = requireUser(ctx);
  const r = db.prepare('SELECT user_id FROM reviews WHERE id=?').get(ctx.params.id);
  if (!r) throw new HttpError(404, 'Review not found');
  if (r.user_id !== u.id && u.role !== 'admin') throw new HttpError(403, 'Not allowed');
  db.prepare('DELETE FROM reviews WHERE id=?').run(ctx.params.id);
  return { ok: true };
});

// ---------- Swaad service testimonials (public read, admin-only write) ----------
route('GET', '/api/testimonials', () => ({ testimonials: db.prepare('SELECT id,name,location,text,rating,given_on FROM testimonials WHERE published=1 ORDER BY given_on DESC').all() }));

function testimonialFields(b) {
  const name = str(b.name, 60), text = str(b.text, 600), location = str(b.location, 60);
  const rating = Number(b.rating ?? 5), given_on = str(b.given_on, 10);
  if (name.length < 2) throw bad('Name is required');
  if (text.length < 10) throw bad('Testimonial text must be at least 10 characters');
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw bad('Rating must be 1 to 5');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(given_on) || Number.isNaN(Date.parse(given_on))) throw bad('Please choose the date');
  if (given_on < '2020-01-01') throw bad('Swaad launched in 2020, so the date cannot be earlier');
  if (given_on > geo.nepalToday()) throw bad('The date cannot be in the future');
  return { name, text, location: location || null, rating, given_on, published: b.published === false ? 0 : 1 };
}
route('GET', '/api/admin/testimonials', (ctx) => { requireAdmin(ctx); return { testimonials: db.prepare('SELECT * FROM testimonials ORDER BY given_on DESC').all() }; });
route('POST', '/api/admin/testimonials', (ctx) => {
  requireAdmin(ctx); const f = testimonialFields(ctx.body);
  const r = db.prepare('INSERT INTO testimonials (name,location,text,rating,given_on,published) VALUES (?,?,?,?,?,?)').run(f.name, f.location, f.text, f.rating, f.given_on, f.published);
  return { status: 201, body: { id: Number(r.lastInsertRowid) } };
});
route('PUT', '/api/admin/testimonials/:id', (ctx) => {
  requireAdmin(ctx);
  if (!db.prepare('SELECT 1 FROM testimonials WHERE id=?').get(ctx.params.id)) throw new HttpError(404, 'Testimonial not found');
  const f = testimonialFields(ctx.body);
  db.prepare('UPDATE testimonials SET name=?,location=?,text=?,rating=?,given_on=?,published=? WHERE id=?').run(f.name, f.location, f.text, f.rating, f.given_on, f.published, ctx.params.id);
  return { ok: true };
});
route('DELETE', '/api/admin/testimonials/:id', (ctx) => { requireAdmin(ctx); db.prepare('DELETE FROM testimonials WHERE id=?').run(ctx.params.id); return { ok: true }; });
