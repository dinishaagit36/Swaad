'use strict';
// Security tests: authentication, authorisation (role matrix), IDOR, injection, uploads, headers, abuse limits.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, customer, delivery } = require('./helpers');

let app, anon, admin, buyer, other, seller, db;
before(async () => {
  app = await boot(); ({ db } = require('../server/db'));
  anon = app.client(); admin = app.client(); buyer = app.client(); other = app.client(); seller = app.client();
  await admin('POST', '/api/auth/login', { phone: '9800000000', password: 'adminpass1' });
  await seller('POST', '/api/auth/login', { phone: '9811111102', password: 'seller123' });
  await buyer('POST', '/api/auth/register', customer(20)); await other('POST', '/api/auth/register', customer(21));
});
after(() => app.close());

describe('authorisation matrix: every protected route rejects the wrong role', () => {
  const adminRoutes = [['GET', '/api/admin/bi'], ['GET', '/api/admin/orders'], ['GET', '/api/admin/users'], ['GET', '/api/admin/sellers'], ['GET', '/api/admin/products'],
    ['GET', '/api/admin/payouts'], ['GET', '/api/admin/audit'], ['GET', '/api/admin/testimonials'], ['GET', '/api/admin/export/orders.csv'], ['POST', '/api/admin/announce', { title: 'abc', body: 'abc' }],
    ['PUT', '/api/admin/users/1/status', { status: 'blocked' }], ['PUT', '/api/admin/sellers/1/status', { status: 'suspended' }], ['POST', '/api/admin/payouts', { seller_id: 1 }]];
  const sellerRoutes = [['GET', '/api/seller/overview'], ['GET', '/api/seller/products'], ['GET', '/api/seller/orders'], ['GET', '/api/seller/earnings'], ['GET', '/api/seller/profile'],
    ['POST', '/api/seller/products', { category: 'jam', name: 'x', price: 1, stock: 1 }]];
  const userRoutes = [['GET', '/api/cart'], ['GET', '/api/orders'], ['GET', '/api/wishlist'], ['GET', '/api/notifications'], ['GET', '/api/me/purchases'], ['GET', '/api/me/reviews'], ['PUT', '/api/auth/me', {}]];
  test('anonymous visitors get 401 on admin, seller and account routes', async () => {
    for (const [m, u, b] of [...adminRoutes, ...sellerRoutes, ...userRoutes]) assert.equal((await anon(m, u, b)).status, 401, `${m} ${u}`);
  });
  test('customers get 403 on admin and seller routes', async () => {
    for (const [m, u, b] of [...adminRoutes, ...sellerRoutes]) assert.equal((await buyer(m, u, b)).status, 403, `${m} ${u}`);
  });
  test('sellers get 403 on admin routes', async () => {
    for (const [m, u, b] of adminRoutes) assert.equal((await seller(m, u, b)).status, 403, `${m} ${u}`);
  });
  test('admins and sellers cannot place orders or fill a shopping cart', async () => {
    assert.equal((await admin('POST', '/api/cart', { product_id: 1 })).status, 403);
    assert.equal((await seller('POST', '/api/cart', { product_id: 1 })).status, 403);
    assert.equal((await seller('POST', '/api/orders', delivery())).status, 403);
  });
});

describe('privilege escalation', () => {
  test('cannot register as admin by passing role=admin', async () => {
    const r = await anon('POST', '/api/auth/register', { ...customer(30), role: 'admin' });
    assert.equal(r.status, 201); assert.equal(r.data.user.role, 'customer');
  });
  test('cannot make yourself admin or seller through the profile endpoint', async () => {
    await buyer('PUT', '/api/auth/me', { role: 'admin', status: 'active', id: 1 });
    const me = (await buyer('GET', '/api/auth/me')).data.user; assert.equal(me.role, 'customer'); assert.notEqual(me.id, 1);
  });
  test('a seller cannot raise their own commission rate or approve themselves', async () => {
    const cur = (await seller('GET', '/api/seller/profile')).data.seller;
    await seller('PUT', '/api/seller/profile', { ...cur, commission_rate: 0, status: 'approved' });
    assert.equal(db.prepare('SELECT commission_rate FROM sellers WHERE id=?').get(cur.id).commission_rate, 0.25);
  });
});

describe('IDOR: users cannot read or change each other\'s data', () => {
  let orderId;
  before(async () => {
    const pid = db.prepare('SELECT id FROM products LIMIT 1').get().id;
    await buyer('POST', '/api/cart', { product_id: pid });
    orderId = (await buyer('POST', '/api/orders', delivery())).data.order.id;
  });
  test('another customer gets 404 for someone else\'s order, cancel and pay', async () => {
    assert.equal((await other('GET', `/api/orders/${orderId}`)).status, 404);
    assert.equal((await other('POST', `/api/orders/${orderId}/cancel`, {})).status, 404);
    assert.equal((await other('POST', `/api/orders/${orderId}/pay`, {})).status, 404);
    assert.ok(!(await other('GET', '/api/orders')).data.orders.some((o) => o.id === orderId));
  });
  test('makers cannot open a customer order directly', async () => {
    assert.equal((await seller('GET', `/api/orders/${orderId}`)).status, 404);
  });
  test('cart lines are per-user', async () => assert.equal((await other('GET', '/api/cart')).data.items.length, 0));
  test('admin can open any order (needed for dispatch)', async () => assert.equal((await admin('GET', `/api/orders/${orderId}`)).status, 200));
});

describe('injection and malicious input', () => {
  test('SQL injection in search and filters is treated as plain text', async () => {
    for (const q of ["' OR 1=1 --", "'; DROP TABLE products; --", '%" UNION SELECT * FROM users --']) {
      const r = await anon('GET', `/api/products?q=${encodeURIComponent(q)}`); assert.equal(r.status, 200); assert.equal(r.data.products.length, 0);
    }
    assert.equal((await anon('GET', '/api/products?category=' + encodeURIComponent("jam' OR '1'='1"))).data.products.length, 0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM products').get().n, 52);
  });
  test('SQL injection in login does not bypass authentication', async () => {
    assert.equal((await anon('POST', '/api/auth/login', { phone: "' OR '1'='1", password: "' OR '1'='1" })).status, 401);
  });
  test('script tags in reviews and names are stored as inert text (the client escapes on render)', async () => {
    const x = '<img src=x onerror=alert(1)>';
    await buyer('PUT', '/api/auth/me', { name: x + ' Buyer' });
    const me = (await buyer('GET', '/api/auth/me')); assert.match(me.headers.get('content-type'), /application\/json/); assert.equal(me.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(me.data.user.name.includes('<img'));
  });
  test('map links must be https Google/OSM; javascript: and data: URLs are refused', async () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'https://evil.com/@28.2,83.9,1z', 'http://google.com/maps/@28.2,83.9,1z']) {
      const r = await buyer('PUT', '/api/auth/me', { map_url: bad }); assert.equal(r.status, 400, bad);
    }
  });
  test('invalid JSON and wrong content-type are rejected cleanly', async () => {
    assert.equal((await anon('POST', '/api/auth/login', '{bad json', { raw: true })).status, 400);
    assert.equal((await anon('POST', '/api/auth/login', 'phone=1&password=2', { raw: true, contentType: 'application/x-www-form-urlencoded' })).status, 415, 'CSRF guard');
    assert.equal((await anon('POST', '/api/auth/login', 'x', { raw: true, contentType: 'text/plain' })).status, 415);
  });
  test('oversized request bodies are refused', async () => {
    const r = await anon('POST', '/api/auth/login', { phone: '9', password: 'x'.repeat(1.2e6) });
    assert.equal(r.status, 413);
  });
});

describe('uploads', () => {
  test('SVG (script-capable) and HTML disguised as images are refused', async () => {
    assert.equal((await buyer('POST', '/api/auth/avatar', { data: 'data:image/svg+xml;base64,' + Buffer.from('<svg onload=alert(1)>').toString('base64') })).status, 400);
    assert.equal((await buyer('POST', '/api/auth/avatar', { data: 'data:image/png;base64,' + Buffer.from('<html><script>alert(1)</script>').toString('base64') })).status, 400);
    assert.equal((await buyer('POST', '/api/auth/avatar', { data: 'not a data url' })).status, 400);
  });
  test('uploaded files get random server-chosen names and cannot escape the upload folder', async () => {
    for (const p of ['/uploads/..%2f..%2fpackage.json', '/uploads/../server/config.js']) assert.ok([403, 404].includes((await anon('GET', p)).status), p);
  });
  test('product image path must be an asset or an upload, not an arbitrary URL', async () => {
    const pid = db.prepare("SELECT id FROM products WHERE seller_id=(SELECT id FROM sellers WHERE business_name='Fewa Fruit Kitchen') LIMIT 1").get().id;
    assert.equal((await seller('PUT', `/api/seller/products/${pid}`, { image: 'https://evil.com/x.js' })).status, 400);
    assert.equal((await seller('PUT', `/api/seller/products/${pid}`, { image: '/uploads/product-abc.jpg' })).status, 200);
    assert.equal((await seller('PUT', `/api/seller/products/${pid}`, { image: 'assets/mango jam.jpg' })).status, 200);
  });
});

describe('static files and headers', () => {
  test('path traversal cannot read source, database or env files', async () => {
    for (const p of ['/../server/config.js', '/..%2fserver%2fdb.js', '/%2e%2e/package.json', '/../data/swaad.db', '/css/../../package.json', '/..\\package.json']) {
      const r = await fetch(app.base + p); assert.ok([403, 404, 400].includes(r.status), `${p} -> ${r.status}`);
    }
  });
  test('data directory and server code are not served', async () => {
    for (const p of ['/data/swaad.db', '/server/index.js', '/.env', '/package.json']) assert.equal((await fetch(app.base + p)).status, 404, p);
  });
  test('security headers are set on pages and API responses', async () => {
    for (const p of ['/', '/api/config']) {
      const h = (await fetch(app.base + p)).headers;
      assert.equal(h.get('x-content-type-options'), 'nosniff'); assert.equal(h.get('x-frame-options'), 'DENY');
      assert.match(h.get('content-security-policy'), /default-src 'self'/); assert.match(h.get('content-security-policy'), /script-src 'self'(;|$)/);
      assert.match(h.get('content-security-policy'), /frame-ancestors 'none'/);
    }
  });
  test('API responses are never cached', async () => assert.equal((await fetch(app.base + '/api/products')).headers.get('cache-control'), 'no-store'));
  test('session cookie is HttpOnly and SameSite=Lax', async () => {
    const r = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: customer(20).phone, password: 'secret123' }) });
    const c = r.headers.get('set-cookie'); assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Lax/);
  });
  test('unknown API route is 404 JSON and wrong method is 405', async () => {
    assert.equal((await anon('GET', '/api/nope')).status, 404); assert.equal((await anon('DELETE', '/api/products')).status, 405);
  });
});

describe('passwords and sessions', () => {
  test('passwords are stored hashed with scrypt (salt:hash), never in clear text', async () => {
    const rows = db.prepare('SELECT password_hash FROM users').all();
    for (const r of rows) assert.match(r.password_hash, /^[0-9a-f]{32}:[0-9a-f]{128}$/);
    assert.ok(!rows.some((r) => r.password_hash.includes('secret123')));
  });
  test('login is rate limited after repeated failures', async () => {
    const c = app.client(); let last;
    for (let i = 0; i < 10; i++) last = await c('POST', '/api/auth/login', { phone: '9899999999', password: 'wrongwrong' });
    assert.equal(last.status, 429);
  });
  test('a forged session cookie is ignored', async () => {
    const r = await fetch(app.base + '/api/auth/me', { headers: { Cookie: 'swaad_session=' + 'a'.repeat(64) } });
    assert.equal((await r.json()).user, null);
  });
});

describe('data export', () => {
  test('CSV export neutralises spreadsheet formula injection in text cells', async () => {
    const id = db.prepare("SELECT id FROM users WHERE phone='9812345620'").get().id;
    db.prepare("UPDATE orders SET customer_name='=HYPERLINK(\"http://evil\",\"x\")' WHERE user_id=?").run(id);
    const r = await admin('GET', '/api/admin/export/orders.csv');
    assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/csv/);
    assert.ok(r.data.includes("'=HYPERLINK") || r.data.includes('"\'=HYPERLINK'), 'cell starts with a quote so Excel will not run it');
    assert.ok(!/(^|,)=HYPERLINK/m.test(r.data));
  });
});
