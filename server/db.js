'use strict';
// Database layer: schema, migrations, base seed (admin, sellers, catalogue), password hashing.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

const SCHEMA_VERSION = 2;
const DB_FILE = config.DB_FILE;

if (DB_FILE !== ':memory:') fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
if (process.argv.includes('--reset') && DB_FILE !== ':memory:' && fs.existsSync(DB_FILE)) {
  fs.rmSync(DB_FILE);
  for (const ext of ['-wal', '-shm']) if (fs.existsSync(DB_FILE + ext)) fs.rmSync(DB_FILE + ext);
  console.log('Old database removed.');
}

// An old v1 database (before sellers/commission existed) cannot be upgraded in place: back it up and start fresh.
if (DB_FILE !== ':memory:' && fs.existsSync(DB_FILE)) {
  const probe = new DatabaseSync(DB_FILE);
  const ver = probe.prepare('PRAGMA user_version').get().user_version;
  const hasTables = probe.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name='users'").get().c > 0;
  probe.close();
  if (hasTables && ver < SCHEMA_VERSION) {
    const backup = DB_FILE.replace(/\.db$/, '') + `.v${ver || 1}.backup.db`;
    fs.renameSync(DB_FILE, backup);
    console.log(`Old database detected. Backed up to ${path.basename(backup)} and creating a fresh v${SCHEMA_VERSION} database.`);
  }
}

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  gender TEXT, dob TEXT,
  province TEXT, district TEXT, municipality TEXT, ward INTEGER,
  address TEXT, landmark TEXT, map_url TEXT,
  avatar TEXT,                                   -- profile photo path (/uploads/..)
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','seller','admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sellers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  business_name TEXT NOT NULL UNIQUE,
  business_type TEXT,                  -- e.g. Home kitchen, Sole proprietorship, Private Ltd
  pan_no TEXT,                         -- Nepal PAN / VAT number (9 digits)
  registration_no TEXT,                -- company / cottage-industry registration number
  registered_address TEXT,
  contact_phone TEXT, contact_email TEXT, website TEXT,
  bio TEXT, district TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','suspended')),
  commission_rate REAL NOT NULL DEFAULT 0.25 CHECK (commission_rate >= 0 AND commission_rate < 1),
  payout_method TEXT CHECK (payout_method IN ('esewa','khalti','bank')),
  payout_account TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  approved_at TEXT
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER NOT NULL REFERENCES sellers(id),
  category TEXT NOT NULL CHECK (category IN ('pickles','jam','titaura','spreads')),
  name TEXT NOT NULL,
  image TEXT,
  price INTEGER NOT NULL CHECK (price > 0),
  base_rating INTEGER DEFAULT 4,
  shelf_life TEXT, description TEXT, ingredients TEXT,
  is_veg INTEGER NOT NULL DEFAULT 1,
  stock INTEGER NOT NULL DEFAULT 50 CHECK (stock >= 0),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS product_votes (
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  value INTEGER NOT NULL CHECK (value IN (1,-1)),
  PRIMARY KEY (product_id, user_id)
);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL CHECK (qty > 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, product_id)
);
CREATE TABLE IF NOT EXISTS wishlist (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, product_id)
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES reviews(id) ON DELETE CASCADE,
  rating INTEGER CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS review_votes (
  review_id INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  value INTEGER NOT NULL CHECK (value IN (1,-1)),
  PRIMARY KEY (review_id, user_id)
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('awaiting_payment','pending','confirmed','preparing','out_for_delivery','delivered','cancelled')),
  customer_name TEXT NOT NULL, phone TEXT NOT NULL, alt_phone TEXT,
  province TEXT NOT NULL, district TEXT NOT NULL, municipality TEXT NOT NULL, ward INTEGER,
  address TEXT NOT NULL, landmark TEXT,
  lat REAL, lng REAL, map_url TEXT,
  delivery_instructions TEXT,
  contactless INTEGER NOT NULL DEFAULT 0,
  is_gift INTEGER NOT NULL DEFAULT 0, gift_message TEXT, gift_from TEXT,
  delivery_date TEXT NOT NULL, delivery_slot TEXT NOT NULL CHECK (delivery_slot IN ('morning','afternoon','evening')),
  notes TEXT,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cod','esewa')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','paid','refunded')),
  subtotal INTEGER NOT NULL, delivery_fee INTEGER NOT NULL, total INTEGER NOT NULL,
  commission_total INTEGER NOT NULL DEFAULT 0,
  seller_total INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  paid_at TEXT, delivered_at TEXT, cancel_reason TEXT
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  seller_id INTEGER NOT NULL REFERENCES sellers(id),
  name TEXT NOT NULL, image TEXT, category TEXT,
  unit_price INTEGER NOT NULL, qty INTEGER NOT NULL,
  line_total INTEGER NOT NULL,
  commission_rate REAL NOT NULL,
  commission_amount INTEGER NOT NULL,   -- Swaad's share (default 25%)
  seller_amount INTEGER NOT NULL,       -- the seller's share (line_total - commission_amount)
  fulfil_status TEXT NOT NULL DEFAULT 'pending' CHECK (fulfil_status IN ('pending','accepted','packed')),
  payout_id INTEGER REFERENCES payouts(id)
);
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL, note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  txn_uuid TEXT NOT NULL UNIQUE,
  provider_ref TEXT,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated','success','failed','refunded')),
  raw TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS payouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER NOT NULL REFERENCES sellers(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  reference TEXT, note TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,                  -- order, payment, delivery, review, payout, system
  title TEXT NOT NULL, body TEXT, link TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS testimonials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, location TEXT, text TEXT NOT NULL,
  rating INTEGER NOT NULL DEFAULT 5 CHECK (rating BETWEEN 1 AND 5),
  given_on TEXT NOT NULL,              -- date the feedback was given (YYYY-MM-DD), admin-editable
  published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL, entity TEXT, entity_id INTEGER, detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_items_seller ON order_items(seller_id);
CREATE INDEX IF NOT EXISTS idx_products_seller ON products(seller_id);
CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read);
PRAGMA user_version = ${SCHEMA_VERSION};
`);

// ---------- helpers ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [saltHex, hashHex] = String(stored).split(':');
  if (!saltHex || !hashHex) return false;
  const hash = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}
const tx = (fn) => {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
};
const audit = (actorId, action, entity, entityId, detail) =>
  db.prepare('INSERT INTO audit_log (actor_id,action,entity,entity_id,detail) VALUES (?,?,?,?,?)')
    .run(actorId || null, action, entity || null, entityId || null, detail ? String(detail).slice(0, 300) : null);

// ---------- base seed: admin, makers, catalogue (always) ----------
function randomPassword() { return crypto.randomBytes(9).toString('base64url'); }

function seedBase() {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(config.ROOT, 'data', f), 'utf8')); // bundled seed files
  const demo = config.DEMO_MODE;

  if (!db.prepare("SELECT 1 FROM users WHERE role='admin'").get()) {
    let pw = config.ADMIN_PASSWORD;
    if (!pw) pw = demo || !config.PRODUCTION ? 'admin123' : randomPassword();
    db.prepare(`INSERT INTO users (name,phone,email,password_hash,role,address) VALUES (?,?,?,?, 'admin', ?)`)
      .run('Swaad Admin', config.ADMIN_PHONE, 'admin@swaad.local', hashPassword(pw), 'Pokhara-10');
    console.log(`Admin created -> phone ${config.ADMIN_PHONE}  password ${config.ADMIN_PASSWORD ? '(from .env)' : pw}${config.ADMIN_PASSWORD || pw !== 'admin123' ? '' : '  (change it via .env before going live)'}`);
  }

  if (db.prepare('SELECT COUNT(*) c FROM sellers').get().c === 0) {
    const sellers = read('sellers.json');
    const sellerPw = demo || !config.PRODUCTION ? 'seller123' : randomPassword();
    for (const s of sellers) {
      const u = db.prepare(`INSERT INTO users (name,phone,email,address,password_hash,role) VALUES (?,?,?,?,?, 'seller')`)
        .run(s.owner, s.phone, s.email, s.district, hashPassword(sellerPw));
      db.prepare(`INSERT INTO sellers (user_id,business_name,business_type,pan_no,registration_no,registered_address,contact_phone,contact_email,
          bio,district,status,commission_rate,payout_method,payout_account,approved_at)
        VALUES (?,?,?,?,?,?,?,?,?,?, 'approved', ?,?,?, datetime('now'))`)
        .run(Number(u.lastInsertRowid), s.key, s.business_type, s.pan_no, s.registration_no, s.registered_address, s.contact_phone, s.contact_email,
          s.bio, s.district, config.COMMISSION_RATE, s.payout_method, s.payout_account);
    }
    console.log(`Seeded ${sellers.length} makers (seller accounts). Password: ${sellerPw}`);
  }

  if (db.prepare('SELECT COUNT(*) c FROM products').get().c === 0) {
    const items = read('products.json');
    const sid = new Map(db.prepare('SELECT id,business_name FROM sellers').all().map((s) => [s.business_name, s.id]));
    const ins = db.prepare(`INSERT INTO products (seller_id,category,name,image,price,base_rating,shelf_life,description,ingredients,is_veg,stock)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    db.exec('BEGIN');
    for (const p of items) {
      ins.run(sid.get(p.seller), p.category, p.name, p.image, p.price, p.rating, p.shelf_life, p.description, p.ingredients, p.is_veg, 40);
    }
    db.exec('COMMIT');
    console.log(`Seeded ${items.length} products.`);
  }
}

function seedTestimonials() {
  if (config.PRODUCTION && !config.DEMO_MODE) return; // never ship sample testimonials to a real storefront
  if (db.prepare('SELECT COUNT(*) c FROM testimonials').get().c > 0) return;
  const t = JSON.parse(fs.readFileSync(path.join(config.ROOT, 'data', 'testimonials.json'), 'utf8'));
  const ins = db.prepare('INSERT INTO testimonials (name,location,text,rating,given_on) VALUES (?,?,?,?,?)');
  for (const x of t) ins.run(x.name, x.location, x.text, x.rating, x.given_on);
}
seedBase();
seedTestimonials();

module.exports = { db, hashPassword, verifyPassword, tx, audit, SCHEMA_VERSION };
if (require.main === module) console.log('Database ready at', DB_FILE);
