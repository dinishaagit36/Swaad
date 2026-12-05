'use strict';
// Sessions, current-user lookup, role guards, and the shape of user objects sent to the browser.
const crypto = require('crypto');
const config = require('./config');
const { db } = require('./db');
const { HttpError, parseCookies, cookieHeader } = require('./http');

function currentUser(req) {
  const token = parseCookies(req).swaad_session;
  if (!token) return null;
  const row = db.prepare(`SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`).get(token);
  if (!row) return null;
  if (row.expires_at < Date.now() || row.status === 'blocked') { db.prepare('DELETE FROM sessions WHERE token=?').run(token); return null; }
  return row;
}
const sellerOf = (userId) => db.prepare('SELECT * FROM sellers WHERE user_id=?').get(userId);

// Fields the owner of an account may see. Passwords never leave the server.
function publicUser(u, { withSeller = true } = {}) {
  if (!u) return null;
  const out = { id: u.id, name: u.name, phone: u.phone, email: u.email, gender: u.gender, dob: u.dob, province: u.province, district: u.district,
    municipality: u.municipality, ward: u.ward, address: u.address, landmark: u.landmark, map_url: u.map_url, avatar: u.avatar,
    role: u.role, created_at: u.created_at };
  if (withSeller && u.role === 'seller') out.seller = sellerOf(u.id) || null;
  return out;
}

function requireUser(ctx) { if (!ctx.user) throw new HttpError(401, 'Please log in first'); return ctx.user; }
function requireRole(ctx, ...roles) {
  const u = requireUser(ctx);
  if (!roles.includes(u.role)) throw new HttpError(403, roles.length === 1 ? `${roles[0][0].toUpperCase()}${roles[0].slice(1)} access only` : 'Not allowed');
  return u;
}
const requireAdmin = (ctx) => requireRole(ctx, 'admin');
function requireSeller(ctx, { approved = false } = {}) {
  const u = requireRole(ctx, 'seller');
  const s = sellerOf(u.id);
  if (!s) throw new HttpError(403, 'Seller profile missing');
  if (s.status === 'suspended') throw new HttpError(403, 'Your seller account is suspended. Please contact Swaad.');
  if (approved && s.status !== 'approved') throw new HttpError(403, 'Your seller account is waiting for approval by Swaad');
  return { user: u, seller: s };
}

function startSession(userId, status = 200) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token,user_id,expires_at) VALUES (?,?,?)').run(token, userId, Date.now() + config.SESSION_DAYS * 864e5);
  db.prepare(`UPDATE users SET last_login=datetime('now') WHERE id=?`).run(userId);
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(userId);
  return { status, headers: { 'Set-Cookie': cookieHeader(token, config.SESSION_DAYS * 86400) }, body: { user: publicUser(user) } };
}
module.exports = { currentUser, publicUser, requireUser, requireRole, requireAdmin, requireSeller, startSession, sellerOf };
