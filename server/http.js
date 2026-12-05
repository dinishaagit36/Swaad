'use strict';
// Tiny HTTP toolkit: errors, JSON helpers, cookies, router, security headers, rate limiter.
const config = require('./config');

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const bad = (m, extra) => new HttpError(400, m, extra);
const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://*.tile.openstreetmap.org",
    "connect-src 'self'",
    "form-action 'self' https://rc-epay.esewa.com.np https://epay.esewa.com.np",
    "frame-src https://www.openstreetmap.org",
    "frame-ancestors 'none'",
    "base-uri 'self'",
  ].join('; '),
};

function send(res, status, body, headers = {}) {
  const isObj = typeof body !== 'string' && !Buffer.isBuffer(body);
  const data = isObj ? JSON.stringify(body) : body;
  res.writeHead(status, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : (headers['Content-Type'] || 'text/plain; charset=utf-8'),
    ...SECURITY_HEADERS, ...headers,
  });
  res.end(data);
}

function readBody(req, limit = 1e6) {
  return new Promise((resolve, reject) => {
    let size = 0, tooBig = false; const chunks = [];
    req.on('data', (c) => {
      if (tooBig) return;                       // keep draining so the client can read our 413 instead of a reset connection
      size += c.length;
      if (size > limit) { tooBig = true; chunks.length = 0; reject(new HttpError(413, 'Request is too large')); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
const parseJson = (raw) => {
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw bad('Invalid JSON body'); }
};

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
const cookieHeader = (token, maxAge) =>
  `swaad_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${config.PRODUCTION ? '; Secure' : ''}`;

// ---- router ----
const routes = [];
function route(method, pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:([a-z_]+)/gi, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, opts });
}
function match(method, pathname) {
  let pathExists = false;
  for (const r of routes) {
    const m = pathname.match(r.re);
    if (!m) continue;
    pathExists = true;
    if (r.method !== method) continue;
    const params = {};
    r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
    return { route: r, params };
  }
  return { pathExists };
}

// tiny in-memory sliding-window rate limiter
const buckets = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const list = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  buckets.set(key, list);
  return { blocked: list.length >= max, hit: () => list.push(now), reset: () => buckets.delete(key) };
}

module.exports = { HttpError, bad, str, send, readBody, parseJson, parseCookies, cookieHeader, route, match, rateLimit, SECURITY_HEADERS };
