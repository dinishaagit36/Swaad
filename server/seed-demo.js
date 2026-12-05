'use strict';
// Deterministic demo data: customers, ~140 orders over the last 90 days, reviews, replies, payouts.
// Everything here is synthetic and only created when DEMO_MODE=1 (or `npm run seed:demo`).
const { db, hashPassword, tx } = require('./db');
const config = require('./config');
const orders = require('./services/orders');

let seed = 20201;                                    // fixed seed => same demo every time
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const ts = (daysAgo, hour = 10) => { const d = new Date(Date.now() - daysAgo * 864e5); d.setUTCHours(hour, between(0, 59), 0, 0); return d.toISOString().replace('T', ' ').slice(0, 19); };

const CUSTOMERS = [
  ['Aakash Sharma', '9822222201', 'Male', 'Kaski', 'Pokhara', 10], ['Sita Karki', '9822222202', 'Female', 'Kaski', 'Pokhara', 8],
  ['Ramesh Thapa', '9822222203', 'Male', 'Kathmandu', 'Kathmandu', 4], ['Nisha Maharjan', '9822222204', 'Female', 'Lalitpur', 'Lalitpur', 5],
  ['Bikash Rana', '9822222205', 'Male', 'Chitwan', 'Bharatpur', 6], ['Anju Shrestha', '9822222206', 'Female', 'Kathmandu', 'Kathmandu', 16],
  ['Prabin Gurung', '9822222207', 'Male', 'Kaski', 'Pokhara', 17], ['Sarita Poudel', '9822222208', 'Female', 'Syangja', 'Waling', 3],
  ['Krishna Bhandari', '9822222209', 'Male', 'Rupandehi', 'Butwal', 9], ['Laxmi Tamang', '9822222210', 'Female', 'Bhaktapur', 'Bhaktapur', 2],
  ['Sunil Oli', '9822222211', 'Male', 'Morang', 'Biratnagar', 7], ['Pooja Basnet', '9822222212', 'Female', 'Kaski', 'Pokhara', 5],
  ['Hari Dahal', '9822222213', 'Male', 'Tanahun', 'Damauli', 6], ['Roshani Lama', '9822222214', 'Female', 'Kathmandu', 'Kathmandu', 11],
  ['Manish Adhikari', '9822222215', 'Male', 'Kaski', 'Pokhara', 14], ['Kamala Pun', '9822222216', 'Female', 'Baglung', 'Baglung', 4],
];
// 24 more generated customers so the BI charts (repeat rate, district spread) look like a real customer base
{
  const first = ['Asmita', 'Bibek', 'Chandra', 'Dipa', 'Elina', 'Gaurav', 'Hira', 'Indira', 'Jiban', 'Kiran', 'Lalita', 'Mohan', 'Namrata', 'Om', 'Puja', 'Rabin', 'Sangita', 'Tek', 'Uma', 'Vishal', 'Yamuna', 'Zenisha', 'Arjun', 'Bina'];
  const last = ['Khadka', 'Ghimire', 'Neupane', 'Bhattarai', 'Chaudhary', 'Magar', 'Rai', 'Limbu', 'Sherpa', 'Koirala', 'Pandey', 'Joshi'];
  const places = [['Kathmandu', 'Kathmandu'], ['Lalitpur', 'Lalitpur'], ['Kaski', 'Pokhara'], ['Chitwan', 'Bharatpur'], ['Morang', 'Biratnagar'], ['Jhapa', 'Birtamod'], ['Rupandehi', 'Butwal'], ['Banke', 'Nepalgunj'], ['Dhanusha', 'Janakpur'], ['Kailali', 'Dhangadhi'], ['Surkhet', 'Birendranagar'], ['Gorkha', 'Gorkha']];
  first.forEach((f, i) => { const [d, c] = places[(i * 5 + 3) % places.length]; CUSTOMERS.push([`${f} ${last[(i * 7) % last.length]}`, `98222222${17 + i}`, i % 2 ? 'Male' : 'Female', d, c, 1 + (i % 12)]); });
}
const REVIEWS = {
  pickles: [[5, 'Tangy, crunchy and the oil is not too heavy. Tastes like it was made at home, which it was.'], [4, 'Good spice level. A little salty for me but it goes perfectly with dal bhat.'], [5, 'The packaging was neat and the jar was sealed properly. Finished it in a week.'], [3, 'Taste is nice but I wanted it a bit less sour. Will try a different flavour next time.']],
  jam: [[5, 'Real fruit pieces and not overly sweet. My kids ask for it on toast every morning.'], [4, 'Lovely colour and flavour. Spreads smoothly. Would like a larger jar option.'], [5, 'Tastes like homemade, no strange aftertaste. Bought a second jar as a gift.'], [3, 'Good taste, a bit too thick for my liking.']],
  titaura: [[5, 'Exactly the sour-sweet candy of my school days. Finished the pack in one sitting!'], [4, 'Good tang and chewy texture. The packet could be a little bigger for the price.'], [5, 'Fresh and not too dry. Ordering more for Tihar.']],
  spreads: [[5, 'Great on sandwiches and momo. The flavour is balanced and not oily.'], [4, 'Smooth texture and real ingredients. Heat level is medium, as described.'], [5, 'Perfect for the cafe, consistent every batch.']],
};
const REPLIES = {
  maker: ['Thank you for the kind words! We make every batch by hand and your feedback keeps us going.', 'Thanks for trying our product. We are happy you enjoyed it, and we will share your note with the kitchen.', 'We appreciate the honest feedback. We will look into the taste balance in the next batch.'],
  admin: ['Thank you for your feedback! We are glad you enjoyed it and hope to serve you again soon.', 'Thanks for ordering from Swaad. We have passed your comment to the maker.'],
};

function run() {
  if (db.prepare('SELECT COUNT(*) c FROM orders').get().c > 0) return;       // already seeded
  console.log('Seeding demo data...');
  const pw = hashPassword('customer123');
  const adminId = db.prepare("SELECT id FROM users WHERE role='admin'").get().id;
  const products = db.prepare('SELECT p.*, s.commission_rate FROM products p JOIN sellers s ON s.id=p.seller_id').all();
  const geoJson = require('./services/geo');
  const custIds = [];

  tx(() => {
    CUSTOMERS.forEach(([name, phone, gender, district, city, ward], i) => {
      const r = db.prepare(`INSERT INTO users (name,phone,email,gender,province,district,municipality,ward,address,landmark,password_hash,role,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?, 'customer', ?)`).run(name, phone, `${name.split(' ')[0].toLowerCase()}${i}@example.com`, gender, geoJson.DISTRICT_TO_PROVINCE.get(district),
        district, city, ward, `Tole ${between(1, 9)}, ${city}-${ward}`, 'Near the main chowk', pw, ts(between(40, 95)));
      custIds.push(Number(r.lastInsertRowid));
    });

    // orders spread across the last 90 days; weekend and recent bias gives the charts shape
    for (let n = 0; n < 170; n++) {
      const daysAgo = Math.floor(Math.pow(rnd(), 1.3) * 88) + 1;
      const ci = Math.floor(Math.pow(rnd(), 1.15) * CUSTOMERS.length), uid = custIds[ci], c = CUSTOMERS[ci];
      const k = between(1, 4), chosen = new Set();
      while (chosen.size < k) chosen.add(pick(products));
      const lines = [...chosen].map((p) => ({ p, qty: between(1, 3) }));
      const subtotal = lines.reduce((s, l) => s + l.p.price * l.qty, 0);
      const fee = geoJson.deliveryFee(c[3], subtotal);
      let commission = 0, sellerTotal = 0;
      const calc = lines.map((l) => { const line = l.p.price * l.qty; const s = orders.splitLine(line, l.p.commission_rate); commission += s.commission; sellerTotal += s.seller; return { ...l, line, ...s }; });
      const method = rnd() < 0.55 ? 'esewa' : 'cod';
      let status = daysAgo > 9 ? (rnd() < 0.07 ? 'cancelled' : 'delivered') : pick(['pending', 'confirmed', 'preparing', 'out_for_delivery', 'delivered']);
      if (daysAgo <= 2) status = pick(['pending', 'confirmed']);
      const created = ts(daysAgo, between(8, 21));
      const delDate = new Date(Date.parse(created.slice(0, 10) + 'T00:00:00Z') + 3 * 864e5).toISOString().slice(0, 10);
      const paid = status === 'cancelled' ? (method === 'esewa' ? 'refunded' : 'unpaid') : (method === 'esewa' || status === 'delivered' ? 'paid' : 'unpaid');
      const deliveredAt = status === 'delivered' ? ts(Math.max(0, daysAgo - between(2, 5)), 15) : null;
      const r = db.prepare(`INSERT INTO orders (user_id,status,customer_name,phone,province,district,municipality,ward,address,landmark,delivery_date,delivery_slot,payment_method,payment_status,
          subtotal,delivery_fee,total,commission_total,seller_total,created_at,paid_at,delivered_at,cancel_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(uid, status, c[0], c[1], geoJson.DISTRICT_TO_PROVINCE.get(c[3]), c[3], c[4], c[5], `Tole ${between(1, 9)}, ${c[4]}-${c[5]}`, 'Near the main chowk', delDate,
          pick(['morning', 'afternoon', 'evening']), method, paid, subtotal, fee, subtotal + fee, commission, sellerTotal, created, paid === 'paid' ? created : null, deliveredAt,
          status === 'cancelled' ? 'Customer changed their mind' : null);
      const oid = Number(r.lastInsertRowid);
      for (const l of calc) db.prepare(`INSERT INTO order_items (order_id,product_id,seller_id,name,image,category,unit_price,qty,line_total,commission_rate,commission_amount,seller_amount,fulfil_status)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(oid, l.p.id, l.p.seller_id, l.p.name, l.p.image, l.p.category, l.p.price, l.qty, l.line, l.p.commission_rate, l.commission, l.seller,
          ['out_for_delivery', 'delivered'].includes(status) ? 'packed' : status === 'preparing' ? 'accepted' : 'pending');
      orders.addEvent(oid, 'pending', 'Order placed');
      if (status !== 'pending' && status !== 'cancelled') orders.addEvent(oid, status, null);
      db.prepare('UPDATE order_events SET created_at=? WHERE order_id=?').run(created, oid);
      if (method === 'esewa' && paid === 'paid') db.prepare(`INSERT INTO payments (order_id,provider,txn_uuid,provider_ref,amount,status,created_at) VALUES (?,?,?,?,?,'success',?)`)
        .run(oid, 'esewa:simulator', `SW${oid}-demo${n}`, 'DEMO' + (100000 + n), subtotal + fee, created);
    }
  });

  // reviews from customers who really received the product, with maker / team replies
  const delivered = db.prepare(`SELECT DISTINCT o.user_id, oi.product_id, oi.category, p.seller_id, su.id AS seller_user, o.delivered_at FROM order_items oi JOIN orders o ON o.id=oi.order_id
    JOIN products p ON p.id=oi.product_id JOIN sellers s ON s.id=p.seller_id JOIN users su ON su.id=s.user_id WHERE o.status='delivered'`).all();
  const grapes = products.find((p) => p.name === 'Grapes Jam');
  const seen = new Set([custIds[0] + '-' + grapes.id]);   // reserved for the hand-written example thread below
  for (const d of delivered) {
    const key = d.user_id + '-' + d.product_id;
    if (seen.has(key) || rnd() > 0.32) continue; seen.add(key);
    const [rating, text] = pick(REVIEWS[d.category]);
    const when = (d.delivered_at || ts(5)).slice(0, 10) + ' 18:' + String(between(10, 59));
    const r = db.prepare('INSERT INTO reviews (product_id,user_id,rating,text,created_at) VALUES (?,?,?,?,?)').run(d.product_id, d.user_id, rating, text, when);
    const rid = Number(r.lastInsertRowid);
    for (const u of custIds) if (rnd() < 0.18) db.prepare('INSERT OR IGNORE INTO review_votes (review_id,user_id,value) VALUES (?,?,?)').run(rid, u, rnd() < 0.82 ? 1 : -1);
    if (rnd() < 0.55) {
      const maker = rnd() < 0.6;
      db.prepare('INSERT INTO reviews (product_id,user_id,parent_id,text,created_at) VALUES (?,?,?,?,?)')
        .run(d.product_id, maker ? d.seller_user : adminId, rid, pick(maker ? REPLIES.maker : REPLIES.admin), when.slice(0, 10) + ' 20:30');
    }
  }
  // product-level likes
  for (const p of products) for (const u of custIds) if (rnd() < 0.2) db.prepare('INSERT OR IGNORE INTO product_votes (product_id,user_id,value) VALUES (?,?,?)').run(p.id, u, rnd() < 0.88 ? 1 : -1);
  // favourites for the demo customer, a few cart items, one saved wishlist
  for (const p of products.slice(0, 40)) if (rnd() < 0.12) db.prepare('INSERT OR IGNORE INTO wishlist (user_id,product_id) VALUES (?,?)').run(custIds[0], p.id);
  db.prepare('INSERT OR IGNORE INTO cart_items (user_id,product_id,qty) VALUES (?,?,?)').run(custIds[0], products.find((p) => p.name === 'Grapes Jam').id, 1);

  // an example review thread like the one in the design mock: Grapes Jam by Aakash Sharma, with a Swaad Team reply
  if (!db.prepare('SELECT 1 FROM reviews WHERE product_id=? AND user_id=? AND parent_id IS NULL').get(grapes.id, custIds[0])) {
    // make sure he really bought and received it
    const o = db.prepare(`INSERT INTO orders (user_id,status,customer_name,phone,province,district,municipality,ward,address,delivery_date,delivery_slot,payment_method,payment_status,subtotal,delivery_fee,total,commission_total,seller_total,created_at,paid_at,delivered_at)
      VALUES (?, 'delivered','Aakash Sharma','9822222201','Gandaki','Kaski','Pokhara',10,'Tole 3, Pokhara-10','2026-10-24','morning','esewa','paid',?,0,?,?,?,?,?,?)`)
      .run(custIds[0], grapes.price, grapes.price, orders.splitLine(grapes.price, grapes.commission_rate).commission, orders.splitLine(grapes.price, grapes.commission_rate).seller, '2026-10-20 09:00:00', '2026-10-20 09:00:00', '2026-10-25 16:00:00');
    const sp = orders.splitLine(grapes.price, grapes.commission_rate);
    db.prepare(`INSERT INTO order_items (order_id,product_id,seller_id,name,image,category,unit_price,qty,line_total,commission_rate,commission_amount,seller_amount,fulfil_status) VALUES (?,?,?,?,?,?,?,1,?,?,?,?, 'packed')`)
      .run(Number(o.lastInsertRowid), grapes.id, grapes.seller_id, grapes.name, grapes.image, grapes.category, grapes.price, grapes.price, grapes.commission_rate, sp.commission, sp.seller);
    orders.addEvent(Number(o.lastInsertRowid), 'delivered', 'Delivered');
    db.prepare(`INSERT INTO payments (order_id,provider,txn_uuid,provider_ref,amount,status,created_at) VALUES (?,?,?,?,?,'success',?)`)
      .run(Number(o.lastInsertRowid), 'esewa:simulator', `SW${Number(o.lastInsertRowid)}-demoaakash`, 'DEMO900001', grapes.price, '2026-10-20 09:00:00');
    const r = db.prepare('INSERT INTO reviews (product_id,user_id,rating,text,created_at) VALUES (?,?,?,?,?)')
      .run(grapes.id, custIds[0], 5, 'Absolutely delicious! The flavor is authentic and reminds me of my grandmother\'s recipe.', '2026-10-26 18:20:00');
    for (const u of custIds.slice(1, 9)) db.prepare('INSERT OR IGNORE INTO review_votes (review_id,user_id,value) VALUES (?,?,1)').run(Number(r.lastInsertRowid), u);
    for (const u of custIds.slice(9, 11)) db.prepare('INSERT OR IGNORE INTO review_votes (review_id,user_id,value) VALUES (?,?,-1)').run(Number(r.lastInsertRowid), u);
    db.prepare('INSERT INTO reviews (product_id,user_id,parent_id,text,created_at) VALUES (?,?,?,?,?)')
      .run(grapes.id, adminId, Number(r.lastInsertRowid), "Thank you for your feedback! We're glad you enjoyed our product. We'll keep making it the way your grandmother would.", '2026-11-10 11:00:00');
  }

  // settle older delivered earnings so the payout screen shows history and a current balance
  for (const s of db.prepare('SELECT id,user_id FROM sellers').all()) {
    const items = db.prepare(`SELECT oi.id, oi.seller_amount FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.seller_id=? AND o.status='delivered' AND oi.payout_id IS NULL AND date(o.delivered_at) < date('now','-20 days')`).all(s.id);
    const amount = items.reduce((a, i) => a + i.seller_amount, 0);
    if (!amount) continue;
    const r = db.prepare('INSERT INTO payouts (seller_id,amount,note,created_by,created_at) VALUES (?,?,?,?,?)').run(s.id, amount, 'Monthly settlement', adminId, ts(18));
    const id = Number(r.lastInsertRowid);
    db.prepare('UPDATE payouts SET reference=? WHERE id=?').run(`PO-DEMO-${String(id).padStart(4, '0')}`, id);
    for (const i of items) db.prepare('UPDATE order_items SET payout_id=? WHERE id=?').run(id, i.id);
  }
  // notifications so the bell is alive on first login
  const { notify } = require('./services/notify');
  notify(custIds[0], 'delivery', 'Order delivered', 'Your Grapes Jam was delivered. Tell others what you thought!', '/profile.html?tab=orders');
  notify(custIds[0], 'system', 'Welcome to Swaad', 'Homemade pickles, jams, titaura and spreads from Pokhara\'s home kitchens.', '/shop.html');
  const anita = db.prepare("SELECT id FROM users WHERE phone='9811111102'").get();
  if (anita) notify(anita.id, 'order', 'New order to pack', 'You have orders waiting to be accepted and packed.', '/seller.html#orders');
  notify(adminId, 'system', 'Demo data loaded', 'The BI dashboard now shows 90 days of sample sales.', '/admin.html');
  console.log('Demo data ready: 40 customers, 170 orders, reviews, payouts. Customer login 9822222201 / customer123');
}
module.exports = { run };
if (require.main === module) { run(); }
