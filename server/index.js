'use strict';
// Swaad HTTP server: static files + JSON API. Zero runtime dependencies (Node 22+ with built-in SQLite).
const fs = require('fs');
const path = require('path');
const http = require('http');
const config = require('./config');
const { HttpError, send, readBody, parseJson, match, SECURITY_HEADERS } = require('./http');
const { currentUser } = require('./auth');
const orders = require('./services/orders');

for (const r of ['auth', 'catalog', 'shop', 'seller', 'admin']) require(`./routes/${r}`);
if (config.DEMO_MODE || process.env.SEED_DEMO === '1') require('./seed-demo').run();

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.gif': 'image/gif', '.txt': 'text/plain; charset=utf-8' };

// Case-insensitive asset lookup: files named "Logo.jpg" vs "logo.jpg" differ on Linux hosts but not on Windows.
const dirCache = new Map();
function resolveCaseInsensitive(file) {
  const dir = path.dirname(file);
  try {
    if (!dirCache.has(dir)) dirCache.set(dir, new Map(fs.readdirSync(dir).map((f) => [f.toLowerCase(), f])));
    const hit = dirCache.get(dir).get(path.basename(file).toLowerCase());
    return hit ? path.join(dir, hit) : null;
  } catch { return null; }
}

function serveFile(req, res, file, cache) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      const alt = resolveCaseInsensitive(file);
      if (alt && alt !== file) return serveFile(req, res, alt, cache);
      if (/\.(html?)?$/i.test(file) || !path.extname(file)) {   // friendly 404 page for browsers
        return fs.readFile(path.join(config.PUBLIC_DIR, '404.html'), (e, body) => send(res, 404, e ? 'Not found' : body, { 'Content-Type': 'text/html; charset=utf-8' }));
      }
      return send(res, 404, 'Not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': cache, 'Content-Length': st.size, ...SECURITY_HEADERS });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}
function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return send(res, 400, 'Bad request'); }
  if (rel === '/') rel = '/index.html';
  if (rel.startsWith('/uploads/')) {
    const f = path.normalize(path.join(config.UPLOAD_DIR, rel.slice('/uploads/'.length)));
    if (!f.startsWith(config.UPLOAD_DIR + path.sep)) return send(res, 403, 'Forbidden');
    return serveFile(req, res, f, 'public, max-age=86400');
  }
  const file = path.normalize(path.join(config.PUBLIC_DIR, rel));
  if (!file.startsWith(config.PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden');
  serveFile(req, res, file, path.extname(file) === '.html' || path.extname(file) === '.js' || path.extname(file) === '.css' ? 'no-cache' : 'public, max-age=3600');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const m = match(req.method, url.pathname);
  if (!m.route) {
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/payment/') || url.pathname.startsWith('/mock-esewa')) {
      return send(res, m.pathExists ? 405 : 404, { error: m.pathExists ? 'Method not allowed' : 'Not found' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveStatic(req, res, url.pathname);
  }
  try {
    const isApi = url.pathname.startsWith('/api/');
    const ctype = req.headers['content-type'] || '';
    // CSRF guard: JSON endpoints only accept application/json (a cross-site <form> cannot send that without a CORS preflight)
    if (isApi && req.method !== 'GET' && req.headers['content-length'] && req.headers['content-length'] !== '0' && !ctype.includes('application/json')) {
      throw new HttpError(415, 'Content-Type must be application/json');
    }
    const ctx = { req, params: m.params, query: Object.fromEntries(url.searchParams), user: currentUser(req), body: {}, form: {} };
    if (req.method !== 'GET') {
      const raw = await readBody(req, m.route.opts.bodyLimit || 1e6);
      if (ctype.includes('application/x-www-form-urlencoded')) ctx.form = Object.fromEntries(new URLSearchParams(raw));
      else ctx.body = parseJson(raw);
    }
    const out = await m.route.handler(ctx);
    if (out && out.redirect) { res.writeHead(302, { Location: out.redirect, ...SECURITY_HEADERS }); return res.end(); }
    if (out && out.html) return send(res, 200, out.html, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    if (out && out.raw !== undefined) return send(res, 200, out.raw, out.headers);
    if (out && out.body !== undefined && (out.status || out.headers)) return send(res, out.status || 200, out.body, out.headers);
    send(res, 200, out, isApi ? { 'Cache-Control': 'no-store' } : {});
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message, ...(e.extra || {}) });
    console.error(e);
    send(res, 500, { error: 'Something went wrong on our side' });
  }
});

// release stock held by unpaid eSewa orders
const sweeper = setInterval(() => { try { orders.expireUnpaid(); } catch (e) { console.error('sweeper', e); } }, 60e3);
sweeper.unref();

if (require.main === module) {
  server.listen(config.PORT, () => {
    console.log(`Swaad is running -> http://localhost:${config.PORT}   (payments: ${config.PAYMENT_MODE}${config.DEMO_MODE ? ', demo mode' : ''})`);
  });
}
module.exports = { server };
