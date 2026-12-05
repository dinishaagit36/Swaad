'use strict';
// Unit tests: pure business logic with no HTTP involved.
process.env.DB_FILE = ':memory:';
process.env.DATA_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'swaad-unit-'));
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const orders = require('../server/services/orders');
const esewa = require('../server/services/esewa');
const geo = require('../server/services/geo');
const uploads = require('../server/services/uploads');
const config = require('../server/config');

describe('commission split (25% to Swaad, 75% to seller)', () => {
  test('exact split on round numbers', () => assert.deepEqual(orders.splitLine(1000, 0.25), { commission: 250, seller: 750 }));
  test('commission + seller always equals the line total (no lost rupees)', () => {
    for (const total of [1, 7, 99, 170, 250, 283, 999, 1234, 87654]) {
      const s = orders.splitLine(total, 0.25);
      assert.equal(s.commission + s.seller, total, `line ${total}`);
      assert.ok(s.commission >= 0 && s.seller >= 0);
    }
  });
  test('rounds commission to whole rupees', () => assert.deepEqual(orders.splitLine(170, 0.25), { commission: 43, seller: 127 }));
  test('0% and custom rates work', () => { assert.deepEqual(orders.splitLine(500, 0), { commission: 0, seller: 500 }); assert.equal(orders.splitLine(500, 0.1).commission, 50); });
  test('default rate comes from config', () => assert.equal(config.COMMISSION_RATE, 0.25));
});

describe('eSewa signature', () => {
  const req = { headers: { host: 'localhost:3000' } };
  test('buildForm signs total_amount, transaction_uuid, product_code', () => {
    const f = esewa.buildForm({ amount: 700, delivery: 60, txnUuid: 'SW1-abc', req }).fields;
    assert.equal(f.total_amount, '760');
    assert.equal(f.signature, esewa.sign({ total_amount: '760', transaction_uuid: 'SW1-abc', product_code: config.ESEWA_PRODUCT_CODE }, 'total_amount,transaction_uuid,product_code'));
  });
  test('matches the worked example in eSewa documentation format', () => {
    const sig = esewa.sign({ total_amount: '100', transaction_uuid: '241028', product_code: 'EPAYTEST' }, 'total_amount,transaction_uuid,product_code');
    assert.match(sig, /^[A-Za-z0-9+/]{43}=$/); // base64 of a 32-byte HMAC-SHA256
  });
  test('verifyCallback accepts a genuine response', () => {
    const data = esewa.simulatorResponse({ total_amount: '760', transaction_uuid: 'SW1-abc', product_code: config.ESEWA_PRODUCT_CODE });
    const v = esewa.verifyCallback(data);
    assert.equal(v.ok, true); assert.equal(v.amount, 760);
  });
  test('verifyCallback rejects tampered amount', () => {
    const d = JSON.parse(Buffer.from(esewa.simulatorResponse({ total_amount: '760', transaction_uuid: 'x', product_code: config.ESEWA_PRODUCT_CODE }), 'base64').toString());
    d.total_amount = '1';
    assert.equal(esewa.verifyCallback(Buffer.from(JSON.stringify(d)).toString('base64')).ok, false);
  });
  test('verifyCallback rejects garbage', () => { assert.equal(esewa.verifyCallback('not-base64!!').ok, false); assert.equal(esewa.verifyCallback('').ok, false); });
});

describe('geography and delivery rules', () => {
  test('all 77 districts in 7 provinces', () => { assert.equal(Object.keys(geo.GEO).length, 7); assert.equal(geo.DISTRICT_TO_PROVINCE.size, 77); });
  test('zones', () => { assert.equal(geo.zoneFor('Kaski'), 'kaski'); assert.equal(geo.zoneFor('Lamjung'), 'gandaki'); assert.equal(geo.zoneFor('Jhapa'), 'nepal'); });
  test('delivery fee by zone and free above threshold', () => {
    assert.equal(geo.deliveryFee('Kaski', 500), 60); assert.equal(geo.deliveryFee('Gorkha', 500), 120); assert.equal(geo.deliveryFee('Jhapa', 500), 200);
    assert.equal(geo.deliveryFee('Jhapa', 1500), 0); assert.equal(geo.deliveryFee('Kaski', 0), 0);
  });
  test('earliest delivery date is later for far districts', () => {
    assert.ok(geo.deliveryWindow('Kaski').min < geo.deliveryWindow('Jhapa').min);
    assert.ok(geo.deliveryWindow('Kaski').min > geo.nepalToday());
  });
  test('inNepal bounding box', () => { assert.ok(geo.inNepal(28.2, 83.98)); assert.ok(!geo.inNepal(40.7, -74)); });
});

describe('map link parser', () => {
  test('google @lat,lng link', () => { const r = geo.parseMapInput('https://www.google.com/maps/place/Pokhara/@28.2096,83.9856,15z'); assert.equal(r.lat, 28.2096); assert.equal(r.lng, 83.9856); });
  test('google ?q=lat,lng link', () => assert.equal(geo.parseMapInput('https://maps.google.com/?q=27.7172,85.324').lat, 27.7172));
  test('google data !3d!4d link', () => assert.equal(geo.parseMapInput('https://www.google.com/maps/place/X/data=!3d28.21!4d83.99').lng, 83.99));
  test('openstreetmap link', () => assert.equal(geo.parseMapInput('https://www.openstreetmap.org/#map=17/28.2096/83.9856').lat, 28.2096));
  test('plain "lat,lng"', () => { const r = geo.parseMapInput('28.2096, 83.9856'); assert.equal(r.lat, 28.2096); assert.equal(r.url, null); });
  test('empty input returns null', () => assert.equal(geo.parseMapInput(''), null));
  test('rejects short links, non-map hosts, http, javascript:, and out-of-Nepal points', () => {
    assert.throws(() => geo.parseMapInput('https://maps.app.goo.gl/abc123'), /Short links/);
    assert.throws(() => geo.parseMapInput('https://evil.example.com/@28.2,83.9,1z'), /Only https/);
    assert.throws(() => geo.parseMapInput('http://www.google.com/maps/@28.2,83.9,1z'), /Only https/);
    assert.throws(() => geo.parseMapInput('javascript:alert(1)'), /Only https|map link/);
    assert.throws(() => geo.parseMapInput('https://www.google.com/maps/@40.7,-74.0,12z'), /outside Nepal/);
  });
});

describe('image upload validation', () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==', 'base64');
  test('accepts a real PNG', () => assert.match(uploads.saveImage('data:image/png;base64,' + png.toString('base64'), 't'), /^\/uploads\/t-.+\.png$/));
  test('rejects a file whose bytes are not an image even if labelled image/png', () => assert.throws(() => uploads.saveImage('data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64')), /not a valid image/));
  test('rejects other formats and oversize files', () => {
    assert.throws(() => uploads.saveImage('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), /JPG, PNG or WEBP/);
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(uploads.MAX_BYTES)]);
    assert.throws(() => uploads.saveImage('data:image/jpeg;base64,' + big.toString('base64')), /too large/);
  });
});
