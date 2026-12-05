'use strict';
// Central configuration. Reads .env (no dotenv dependency) and exposes typed settings.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
try {
  const envFile = path.join(ROOT, '.env');
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
      if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
} catch (_) { /* .env is optional */ }

const env = process.env;
const bool = (v, d = false) => (v === undefined ? d : /^(1|true|yes|on)$/i.test(v));
const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const DATA_DIR = env.DATA_DIR || path.join(ROOT, 'data');

const config = {
  ROOT,
  PUBLIC_DIR: path.join(ROOT, 'public'),
  DATA_DIR,
  UPLOAD_DIR: path.join(DATA_DIR, 'uploads'),
  DB_FILE: env.DB_FILE || path.join(DATA_DIR, 'swaad.db'),
  PORT: num(env.PORT, 3000),
  PRODUCTION: env.NODE_ENV === 'production',
  DEMO_MODE: bool(env.DEMO_MODE, false) || process.argv.includes('--demo'),  // `npm run demo` passes --demo (works on Windows, Mac and Linux)            // shows demo logins and seeds demo orders/reviews
  BASE_URL: (env.BASE_URL || '').replace(/\/$/, ''), // e.g. https://swaad.onrender.com (needed for eSewa callbacks)

  ADMIN_PHONE: env.ADMIN_PHONE || '9800000000',
  ADMIN_PASSWORD: env.ADMIN_PASSWORD || '',

  // ---- money rules (the B2B2C split) ----
  COMMISSION_RATE: num(env.COMMISSION_RATE, 0.25),  // 25% of every product sale goes to Swaad, the rest to the seller
  FREE_DELIVERY_ABOVE: num(env.FREE_DELIVERY_ABOVE, 1500),
  DELIVERY_FEES: { kaski: num(env.FEE_POKHARA, 60), gandaki: num(env.FEE_GANDAKI, 120), nepal: num(env.FEE_NEPAL, 200) },
  LEAD_DAYS: { kaski: 1, gandaki: 3, nepal: 5 },    // homemade = made to order; earliest delivery date depends on distance
  MAX_ADVANCE_DAYS: 30,
  UNPAID_ORDER_MINUTES: num(env.UNPAID_ORDER_MINUTES, 30), // unpaid eSewa orders are cancelled and stock released after this

  // ---- payments ----
  // simulator = built-in eSewa-style gateway (works offline, ideal for demos)
  // sandbox   = real eSewa ePay v2 test environment (public test credentials)
  // live      = real eSewa production (needs your merchant code + secret)
  PAYMENT_MODE: (env.PAYMENT_MODE || 'simulator').toLowerCase(),
  ESEWA_PRODUCT_CODE: env.ESEWA_PRODUCT_CODE || 'EPAYTEST',
  ESEWA_SECRET: env.ESEWA_SECRET || '8gBm/:&EnhH.1/q', // eSewa's published TEST secret, not a real credential
  SESSION_DAYS: 14,
  // ---- public contact details shown in the home-page footer: set these in .env ----
  CONTACT: {
    phone: env.CONTACT_PHONE || '+977 9856026268',
    email: env.CONTACT_EMAIL || 'swaad.pkr@local.com',
    address: env.CONTACT_ADDRESS || 'Near Kantipur Academy, Chauthe, Pokhara-14, Kaski, Nepal',
    lat: num(env.CONTACT_LAT, 28.2405), lng: num(env.CONTACT_LNG, 83.9905),
  },
  CATEGORIES: ['pickles', 'jam', 'titaura', 'spreads'],
};
module.exports = config;
