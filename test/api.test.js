'use strict';
// API tests: auth, profile, catalogue, cart, favourites, delivery form validation.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, customer, delivery, addDays } = require('./helpers');

let app, anon, user, admin;
before(async () => {
  app = await boot();
  anon = app.client(); user = app.client(); admin = app.client();
  await admin('POST', '/api/auth/login', { phone: '9800000000', password: 'adminpass1' });
});
after(() => app.close());

describe('catalogue (public)', () => {
  test('lists the 52 seeded products with seller names and computed rating', async () => {
    const r = await anon('GET', '/api/products');
    assert.equal(r.status, 200); assert.equal(r.data.products.length, 52);
    const p = r.data.products[0];
    assert.ok(p.seller_name && p.rating >= 1 && 'likes' in p && 'review_count' in p);
  });
  test('category cover images and counts', async () => {
    const { categories } = (await anon('GET', '/api/categories')).data;
    assert.deepEqual(categories.map((c) => c.key), ['pickles', 'jam', 'titaura', 'spreads']);
    assert.deepEqual(categories.map((c) => c.cover), ['assets/pickles.jpg', 'assets/jam.jpg', 'assets/titaura.jpg', 'assets/spread.jpg']);
    assert.equal(categories.reduce((s, c) => s + c.count, 0), 52);
  });
  test('filter by category, search, sort by price, veg only', async () => {
    assert.equal((await anon('GET', '/api/products?category=jam')).data.products.length, 12);
    assert.ok((await anon('GET', '/api/products?q=mango')).data.products.every((p) => /mango/i.test(p.name + p.seller_name)));
    const asc = (await anon('GET', '/api/products?sort=price_asc')).data.products.map((p) => p.price);
    assert.deepEqual(asc, [...asc].sort((a, b) => a - b));
    assert.ok((await anon('GET', '/api/products?veg=1')).data.products.every((p) => p.is_veg));
  });
  test('product detail includes maker info; unknown id is 404', async () => {
    const d = (await anon('GET', '/api/products/1')).data;
    assert.ok(d.seller.business_name); assert.equal((await anon('GET', '/api/products/99999')).status, 404);
  });
  test('public maker list hides private business data', async () => {
    const { sellers } = (await anon('GET', '/api/sellers')).data;
    assert.equal(sellers.length, 5);
    for (const s of sellers) { assert.equal(s.pan_no, undefined); assert.equal(s.payout_account, undefined); assert.equal(s.contact_email, undefined); }
  });
  test('config, geography and delivery window endpoints', async () => {
    const c = (await anon('GET', '/api/config')).data; assert.equal(c.founded, 2020); assert.equal(c.commission_rate, 0.25);
    assert.equal(Object.keys((await anon('GET', '/api/geo')).data.provinces).length, 7);
    const w = (await anon('GET', '/api/delivery-window?district=Kaski')).data; assert.equal(w.zone, 'kaski'); assert.equal(w.fee, 60);
    assert.equal((await anon('GET', '/api/delivery-window?district=Nowhere')).status, 400);
  });
});

describe('registration and login', () => {
  test('registers a customer and starts a session', async () => {
    const r = await user('POST', '/api/auth/register', customer(1));
    assert.equal(r.status, 201); assert.equal(r.data.user.role, 'customer'); assert.equal(r.data.user.password_hash, undefined);
    assert.equal((await user('GET', '/api/auth/me')).data.user.name, 'Test Buyer 1');
  });
  test('rejects duplicate phone and duplicate email', async () => {
    assert.equal((await anon('POST', '/api/auth/register', { ...customer(1), email: 'other@t.com' })).status, 409);
    assert.equal((await anon('POST', '/api/auth/register', { ...customer(2), email: 'buyer1@t.com' })).status, 409);
  });
  test('validates fields with clear messages', async () => {
    const t = async (patch, re) => { const r = await anon('POST', '/api/auth/register', { ...customer(50), ...patch }); assert.equal(r.status, 400); assert.match(r.data.error, re); };
    await t({ name: 'A' }, /full name/); await t({ phone: '12345' }, /10-digit/); await t({ phone: '8812345678' }, /starts with 9/);
    await t({ email: 'nope' }, /email/); await t({ password: 'short', confirmPassword: 'short' }, /8 characters/);
    await t({ confirmPassword: 'different1' }, /do not match/); await t({ dob: '2999-01-01' }, /not valid/); await t({ district: 'Atlantis' }, /district/);
  });
  test('wrong password and unknown phone give the same message', async () => {
    const a = await anon('POST', '/api/auth/login', { phone: customer(1).phone, password: 'wrongwrong' });
    const b = await anon('POST', '/api/auth/login', { phone: '9800000999', password: 'whatever12' });
    assert.equal(a.status, 401); assert.equal(a.data.error, b.data.error);
  });
  test('logout ends the session', async () => {
    const c = app.client(); await c('POST', '/api/auth/login', { phone: customer(1).phone, password: 'secret123' });
    assert.ok((await c('GET', '/api/auth/me')).data.user); await c('POST', '/api/auth/logout', {});
    assert.equal((await c('GET', '/api/auth/me')).data.user, null);
  });
  test('seller application needs PAN (9 digits), registration number and payout details; starts as pending', async () => {
    const base = { ...customer(3), role: 'seller', business_name: 'Test Kitchen', business_type: 'Home kitchen', pan_no: '123456789', registration_no: 'CI-1', registered_address: 'Pokhara-5, Kaski',
      contact_phone: '9812345600', contact_email: 'kitchen@t.com', business_district: 'Kaski', payout_method: 'esewa', payout_account: '9812345600' };
    const c = app.client();
    assert.match((await c('POST', '/api/auth/register', { ...base, pan_no: '12345' })).data.error, /9 digits/);
    assert.match((await c('POST', '/api/auth/register', { ...base, registration_no: '' })).data.error, /registration/);
    assert.match((await c('POST', '/api/auth/register', { ...base, payout_account: '' })).data.error, /payout/);
    const ok = await c('POST', '/api/auth/register', base);
    assert.equal(ok.status, 201); assert.equal(ok.data.user.role, 'seller'); assert.equal(ok.data.user.seller.status, 'pending');
    const add = await c('POST', '/api/seller/products', { category: 'jam', name: 'Plum jam', price: 200, stock: 5 });
    assert.equal(add.status, 403); assert.match(add.data.error, /waiting for approval/);
    // the admin got notified
    const n = (await admin('GET', '/api/notifications')).data.notifications;
    assert.ok(n.some((x) => /seller application/i.test(x.title)));
  });
});

describe('profile', () => {
  test('update personal details including address and map link', async () => {
    const r = await user('PUT', '/api/auth/me', { name: 'Test Buyer One', district: 'Kaski', municipality: 'Pokhara', ward: 10, address: 'Tole 4', landmark: 'Near Bindhyabasini',
      map_url: 'https://www.google.com/maps/place/Pokhara/@28.2096,83.9856,15z' });
    assert.equal(r.status, 200); assert.equal(r.data.user.province, 'Gandaki'); assert.match(r.data.user.map_url, /google\.com/);
  });
  test('rejects a phone already used by another account', async () => {
    assert.equal((await user('PUT', '/api/auth/me', { phone: '9800000000' })).status, 409);
  });
  test('change password requires the current one and invalidates other sessions', async () => {
    const c2 = app.client(); await c2('POST', '/api/auth/login', { phone: customer(1).phone, password: 'secret123' });
    assert.equal((await user('PUT', '/api/auth/password', { currentPassword: 'bad', newPassword: 'newsecret1', confirmPassword: 'newsecret1' })).status, 400);
    assert.equal((await user('PUT', '/api/auth/password', { currentPassword: 'secret123', newPassword: 'newsecret1', confirmPassword: 'newsecret1' })).status, 200);
    assert.equal((await c2('GET', '/api/auth/me')).data.user, null, 'other session was signed out');
    assert.equal((await anon('POST', '/api/auth/login', { phone: customer(1).phone, password: 'newsecret1' })).status, 200);
    await user('PUT', '/api/auth/password', { currentPassword: 'newsecret1', newPassword: 'secret123', confirmPassword: 'secret123' });
  });
  test('profile photo upload works for the owner and rejects fake images', async () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==';
    const r = await user('POST', '/api/auth/avatar', { data: 'data:image/png;base64,' + png });
    assert.equal(r.status, 200); assert.match(r.data.avatar, /^\/uploads\/avatar-/);
    assert.equal((await anon('GET', r.data.avatar)).status, 200);
    assert.equal((await user('POST', '/api/auth/avatar', { data: 'data:image/png;base64,' + Buffer.from('hello').toString('base64') })).status, 400);
  });
});

describe('cart and favourites', () => {
  test('cart requires login', async () => assert.equal((await anon('GET', '/api/cart')).status, 401));
  test('add, update, remove items and totals follow the rules', async () => {
    const p = (await anon('GET', '/api/products?category=jam')).data.products[0];
    let r = await user('POST', '/api/cart', { product_id: p.id, qty: 2 });
    assert.equal(r.data.items[0].qty, 2); assert.equal(r.data.subtotal, p.price * 2);
    r = await user('PUT', `/api/cart/${p.id}`, { qty: 3 }); assert.equal(r.data.subtotal, p.price * 3);
    assert.equal((await user('PUT', `/api/cart/${p.id}`, { qty: 99 })).status, 400);
    assert.equal((await user('PUT', `/api/cart/${p.id}`, { qty: -1 })).status, 400);
    r = await user('DELETE', `/api/cart/${p.id}`); assert.equal(r.data.items.length, 0);
  });
  test('cannot add more than stock; unknown product is 404', async () => {
    const p = (await anon('GET', '/api/products')).data.products[5];
    await admin('PUT', `/api/admin/products/${p.id}`, { stock: 2 });
    assert.match((await user('POST', '/api/cart', { product_id: p.id, qty: 5 })).data.error, /Only 2 left/);
    assert.equal((await user('POST', '/api/cart', { product_id: 99999 })).status, 404);
    await admin('PUT', `/api/admin/products/${p.id}`, { stock: 0 });
    assert.match((await user('POST', '/api/cart', { product_id: p.id })).data.error, /out of stock/);
    await admin('PUT', `/api/admin/products/${p.id}`, { stock: 40 });
  });
  test('delivery fee in the cart follows the district', async () => {
    const p = (await anon('GET', '/api/products?category=titaura')).data.products[0];
    await user('POST', '/api/cart', { product_id: p.id });
    assert.equal((await user('GET', '/api/cart?district=Kaski')).data.delivery_fee, 60);
    assert.equal((await user('GET', '/api/cart?district=Jhapa')).data.delivery_fee, 200);
    await user('DELETE', `/api/cart/${p.id}`);
  });
  test('favourite toggles on and off and lists the product', async () => {
    assert.equal((await user('POST', '/api/wishlist/3')).data.wished, true);
    assert.ok((await user('GET', '/api/wishlist')).data.items.some((x) => x.id === 3));
    assert.equal((await user('POST', '/api/wishlist/3')).data.wished, false);
  });
  test('product like / dislike toggles and counts', async () => {
    let r = await user('POST', '/api/products/4/vote', { value: 1 }); assert.equal(r.data.likes, 1);
    r = await user('POST', '/api/products/4/vote', { value: -1 }); assert.equal(r.data.likes, 0); assert.equal(r.data.dislikes, 1);
    r = await user('POST', '/api/products/4/vote', { value: -1 }); assert.equal(r.data.dislikes, 0);
    assert.equal((await user('POST', '/api/products/4/vote', { value: 5 })).status, 400);
  });
});

describe('delivery form validation', () => {
  let pid;
  before(async () => { pid = (await anon('GET', '/api/products?category=jam')).data.products[1].id; });
  const attempt = async (patch) => { await user('POST', '/api/cart', { product_id: pid }); return user('POST', '/api/orders', delivery(patch)); };
  test('rejects each invalid field with a helpful message', async () => {
    const cases = [[{ name: '' }, /name/], [{ phone: '123' }, /10-digit/], [{ alt_phone: 'abc' }, /Alternate/], [{ district: 'Nowhere' }, /district/],
      [{ province: 'Koshi' }, /is in Gandaki/], [{ municipality: '' }, /municipality/], [{ ward: 99 }, /Ward/], [{ address: 'x' }, /street/],
      [{ lat: 10, lng: 10 }, /inside Nepal/], [{ map_url: 'https://evil.com/x' }, /https Google/], [{ delivery_date: '' }, /delivery date/],
      [{ delivery_date: addDays(0) }, /earliest delivery/], [{ delivery_date: addDays(90) }, /up to 30 days/], [{ delivery_slot: 'midnight' }, /time slot/], [{ payment_method: 'bitcoin' }, /payment method/]];
    for (const [patch, re] of cases) { const r = await attempt(patch); assert.equal(r.status, 400, JSON.stringify(patch)); assert.match(r.data.error, re, JSON.stringify(patch)); }
  });
  test('far districts need a later delivery date than Pokhara', async () => {
    const r = await attempt({ province: 'Koshi', district: 'Jhapa', delivery_date: addDays(2) });
    assert.equal(r.status, 400); assert.match(r.data.error, /earliest delivery to Jhapa/);
  });
  test('empty cart cannot be ordered', async () => {
    await user('DELETE', `/api/cart/${pid}`);
    assert.match((await user('POST', '/api/orders', delivery())).data.error, /cart is empty/);
  });
  test('a valid order stores location, gift note, contactless flag and map link', async () => {
    await user('POST', '/api/cart', { product_id: pid, qty: 2 });
    const r = await user('POST', '/api/orders', delivery({ alt_phone: '061-520123', landmark: 'Opposite Lakeside Temple', map_url: 'https://www.google.com/maps/@28.2096,83.9856,17z',
      is_gift: true, gift_message: 'Happy birthday!', gift_from: 'Aakash', contactless: true, delivery_instructions: 'Call at the gate', notes: 'Please use less sugar', delivery_slot: 'evening' }));
    assert.equal(r.status, 201);
    const o = r.data.order;
    assert.equal(o.lat, 28.2096); assert.equal(o.is_gift, 1); assert.equal(o.gift_message, 'Happy birthday!'); assert.equal(o.contactless, 1);
    assert.equal(o.slot_label, '4 pm - 7 pm'); assert.match(o.map_link, /google\.com/); assert.equal(o.status, 'pending'); assert.equal(o.notes, 'Please use less sugar');
  });
  test('"save address" updates the profile for next time', async () => {
    await user('POST', '/api/cart', { product_id: pid });
    await user('POST', '/api/orders', delivery({ address: 'New house 99, Lakeside', save_address: true }));
    assert.equal((await user('GET', '/api/auth/me')).data.user.address, 'New house 99, Lakeside');
  });
});
