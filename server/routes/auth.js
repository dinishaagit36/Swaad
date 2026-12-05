'use strict';
const { db, hashPassword, verifyPassword, audit } = require('../db');
const config = require('../config');
const { HttpError, bad, str, route, parseCookies, cookieHeader, rateLimit } = require('../http');
const { publicUser, requireUser, startSession, sellerOf } = require('../auth');
const { saveImage } = require('../services/uploads');
const geo = require('../services/geo');
const { notifyAdmins } = require('../services/notify');

const PAN_RE = /^\d{9}$/;

function cleanLocation(b) {
  const district = str(b.district, 40);
  if (district && !geo.DISTRICT_TO_PROVINCE.has(district)) throw bad('Please choose a valid district');
  let ward = null;
  if (b.ward !== undefined && b.ward !== null && b.ward !== '') {
    ward = Number(b.ward);
    if (!Number.isInteger(ward) || ward < 1 || ward > 35) throw bad('Ward number must be between 1 and 35');
  }
  let map_url = null;
  if (b.map_url) { const p = geo.parseMapInput(b.map_url); map_url = p && p.url ? p.url : (p ? geo.googleLink(p.lat, p.lng) : null); }
  return { district: district || null, province: district ? geo.DISTRICT_TO_PROVINCE.get(district) : null,
    municipality: str(b.municipality, 80) || null, ward, address: str(b.address, 200) || null, landmark: str(b.landmark, 120) || null, map_url };
}

function cleanUser(b, { requirePassword }) {
  const name = str(b.name, 80), phone = str(b.phone, 20).replace(/[\s-]/g, ''), email = str(b.email, 120).toLowerCase();
  if (name.length < 2) throw bad('Please enter your full name');
  if (!/^9\d{9}$/.test(phone)) throw bad('Enter a valid 10-digit Nepali mobile number (starts with 9)');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad('Enter a valid email address');
  const gender = ['Male', 'Female', 'Other'].includes(b.gender) ? b.gender : null;
  let dob = null;
  if (b.dob) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.dob) || Number.isNaN(Date.parse(b.dob))) throw bad('Date of birth is not valid');
    if (b.dob > geo.nepalToday() || b.dob < '1900-01-01') throw bad('Date of birth is not valid');
    dob = b.dob;
  }
  if (requirePassword && (typeof b.password !== 'string' || b.password.length < 8)) throw bad('Password must be at least 8 characters');
  return { name, phone, email, gender, dob, ...cleanLocation(b) };
}

function cleanSeller(b) {
  const business_name = str(b.business_name, 80);
  if (business_name.length < 3) throw bad('Please enter your business / kitchen name');
  const pan_no = str(b.pan_no, 12).replace(/\s/g, '');
  if (!PAN_RE.test(pan_no)) throw bad('PAN number must be exactly 9 digits');
  const registration_no = str(b.registration_no, 40);
  if (registration_no.length < 3) throw bad('Please enter your business registration number');
  const registered_address = str(b.registered_address, 200);
  if (registered_address.length < 5) throw bad('Please enter the registered business address');
  const contact_phone = str(b.contact_phone, 20).replace(/[\s-]/g, '');
  if (!/^(9\d{9}|0\d{1,2}-?\d{6,7})$/.test(contact_phone)) throw bad('Enter a valid business contact number');
  const contact_email = str(b.contact_email, 120).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact_email)) throw bad('Enter a valid business email');
  const district = str(b.business_district || b.district, 40);
  if (!geo.DISTRICT_TO_PROVINCE.has(district)) throw bad('Please choose the district of your business');
  const payout_method = str(b.payout_method, 10);
  if (!['esewa', 'khalti', 'bank'].includes(payout_method)) throw bad('Choose how you want to be paid (eSewa, Khalti or bank)');
  const payout_account = str(b.payout_account, 60);
  if (payout_account.length < 6) throw bad('Enter your payout account (eSewa/Khalti number or bank account)');
  let website = str(b.website, 120);
  if (website && !/^https?:\/\/[^\s]+$/i.test(website)) throw bad('Website must start with http:// or https://');
  return { business_name, business_type: str(b.business_type, 60) || 'Home kitchen', pan_no, registration_no, registered_address,
    contact_phone, contact_email, website: website || null, bio: str(b.bio, 400) || null, district, payout_method, payout_account };
}

function insertUser(f, role, pwHash) {
  const r = db.prepare(`INSERT INTO users (name,phone,email,gender,dob,province,district,municipality,ward,address,landmark,map_url,password_hash,role)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(f.name, f.phone, f.email, f.gender, f.dob, f.province, f.district, f.municipality, f.ward, f.address, f.landmark, f.map_url, pwHash, role);
  return Number(r.lastInsertRowid);
}

route('POST', '/api/auth/register', (ctx) => {
  const b = ctx.body, role = b.role === 'seller' ? 'seller' : 'customer';
  const f = cleanUser(b, { requirePassword: true });
  if (b.password !== b.confirmPassword) throw bad('Passwords do not match');
  const seller = role === 'seller' ? cleanSeller(b) : null;
  if (db.prepare('SELECT 1 FROM users WHERE phone = ?').get(f.phone)) throw new HttpError(409, 'That phone number is already registered');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(f.email)) throw new HttpError(409, 'That email is already registered');
  if (seller && db.prepare('SELECT 1 FROM sellers WHERE business_name = ? COLLATE NOCASE').get(seller.business_name)) throw new HttpError(409, 'A business with that name is already registered');
  const { tx } = require('../db');
  const userId = tx(() => {
    const id = insertUser(f, role, hashPassword(b.password));
    if (seller) db.prepare(`INSERT INTO sellers (user_id,business_name,business_type,pan_no,registration_no,registered_address,contact_phone,contact_email,website,bio,district,commission_rate,payout_method,payout_account)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, seller.business_name, seller.business_type, seller.pan_no, seller.registration_no, seller.registered_address,
      seller.contact_phone, seller.contact_email, seller.website, seller.bio, seller.district, config.COMMISSION_RATE, seller.payout_method, seller.payout_account);
    return id;
  });
  if (seller) notifyAdmins('system', 'New seller application', `${seller.business_name} (${seller.district}) is waiting for approval.`, '/admin.html#sellers');
  return startSession(userId, 201);
});

route('POST', '/api/auth/login', (ctx) => {
  const phone = str(ctx.body.phone, 20).replace(/[\s-]/g, '');
  const t = rateLimit(`login|${phone}|${ctx.req.socket.remoteAddress}`, 8, 600000);
  if (t.blocked) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
  const u = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
  if (!u || typeof ctx.body.password !== 'string' || !verifyPassword(ctx.body.password, u.password_hash)) {
    t.hit(); throw new HttpError(401, 'Invalid phone number or password');
  }
  if (u.status === 'blocked') throw new HttpError(403, 'This account has been blocked. Contact Swaad support.');
  t.reset();
  return startSession(u.id);
});

// One-click demo logins (only when DEMO_MODE=1). Passwords are never sent to the browser.
route('GET', '/api/demo', () => {
  if (!config.DEMO_MODE) return { enabled: false };
  return { enabled: true, accounts: [
    { role: 'customer', label: 'Customer', note: 'Aakash Sharma: has delivered orders, can review' },
    { role: 'seller', label: 'Seller', note: 'Anita Thapa: Fewa Fruit Kitchen (jams)' },
    { role: 'admin', label: 'Admin', note: 'Swaad Admin: BI dashboard, payouts' } ] };
});
route('POST', '/api/demo/login', (ctx) => {
  if (!config.DEMO_MODE) throw new HttpError(404, 'Not found');
  const phone = { customer: '9822222201', seller: '9811111102', admin: config.ADMIN_PHONE }[ctx.body.role];
  const u = phone && db.prepare('SELECT id FROM users WHERE phone=?').get(phone);
  if (!u) throw bad('Demo account is not available yet. Run `npm run seed:demo`.');
  return startSession(u.id);
});

route('POST', '/api/auth/logout', (ctx) => {
  const token = parseCookies(ctx.req).swaad_session;
  if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(token);
  return { headers: { 'Set-Cookie': cookieHeader('', 0) }, body: { ok: true } };
});

route('GET', '/api/auth/me', (ctx) => {
  const u = ctx.user;
  const unread = u ? db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND is_read=0').get(u.id).c : 0;
  return { user: publicUser(u), unread };
});

route('PUT', '/api/auth/me', (ctx) => {
  const u = requireUser(ctx);
  const f = cleanUser({ ...u, ...ctx.body }, { requirePassword: false });
  if (db.prepare('SELECT 1 FROM users WHERE phone=? AND id<>?').get(f.phone, u.id)) throw new HttpError(409, 'That phone number is used by another account');
  if (db.prepare('SELECT 1 FROM users WHERE email=? AND id<>?').get(f.email, u.id)) throw new HttpError(409, 'That email is used by another account');
  db.prepare(`UPDATE users SET name=?,phone=?,email=?,gender=?,dob=?,province=?,district=?,municipality=?,ward=?,address=?,landmark=?,map_url=? WHERE id=?`)
    .run(f.name, f.phone, f.email, f.gender, f.dob, f.province, f.district, f.municipality, f.ward, f.address, f.landmark, f.map_url, u.id);
  return { user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(u.id)) };
});

route('PUT', '/api/auth/password', (ctx) => {
  const u = requireUser(ctx);
  const { currentPassword, newPassword, confirmPassword } = ctx.body;
  if (!verifyPassword(String(currentPassword || ''), u.password_hash)) throw bad('Current password is incorrect');
  if (typeof newPassword !== 'string' || newPassword.length < 8) throw bad('New password must be at least 8 characters');
  if (newPassword !== confirmPassword) throw bad('New passwords do not match');
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(newPassword), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id=? AND token<>?').run(u.id, parseCookies(ctx.req).swaad_session);
  return { ok: true };
});

// Profile photo: only the account owner can set it (admins cannot change anyone else's photo).
route('POST', '/api/auth/avatar', (ctx) => {
  const u = requireUser(ctx);
  const path = saveImage(ctx.body.data, 'avatar');
  db.prepare('UPDATE users SET avatar=? WHERE id=?').run(path, u.id);
  return { avatar: path };
}, { bodyLimit: 3e6 });
route('DELETE', '/api/auth/avatar', (ctx) => {
  const u = requireUser(ctx);
  db.prepare('UPDATE users SET avatar=NULL WHERE id=?').run(u.id);
  return { avatar: null };
});

module.exports = { cleanSeller, cleanUser, cleanLocation, PAN_RE };
