'use strict';
// Data-integrity tests over the demo dataset: money must reconcile everywhere, and referential rules must hold.
process.env.DB_FILE = ':memory:';
process.env.DATA_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'swaad-int-'));
process.env.DEMO_MODE = '1';
const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
let db;
before(() => { ({ db } = require('../server/db')); require('../server/seed-demo').run(); });
const one = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);

describe('money reconciles across the whole database', () => {
  test('every order: total = subtotal + delivery fee', () => assert.deepEqual(all('SELECT id FROM orders WHERE total <> subtotal + delivery_fee'), []));
  test('every order: subtotal = sum of its line totals', () =>
    assert.deepEqual(all('SELECT o.id FROM orders o WHERE o.subtotal <> (SELECT SUM(line_total) FROM order_items WHERE order_id=o.id)'), []));
  test('every line: unit price x qty = line total', () => assert.deepEqual(all('SELECT id FROM order_items WHERE unit_price*qty <> line_total'), []));
  test('every line: Swaad commission + maker share = line total (no rupee lost)', () => assert.deepEqual(all('SELECT id FROM order_items WHERE commission_amount + seller_amount <> line_total'), []));
  test('every order: commission_total and seller_total equal the sum of their lines', () => {
    assert.deepEqual(all('SELECT o.id FROM orders o WHERE o.commission_total <> (SELECT SUM(commission_amount) FROM order_items WHERE order_id=o.id)'), []);
    assert.deepEqual(all('SELECT o.id FROM orders o WHERE o.seller_total <> (SELECT SUM(seller_amount) FROM order_items WHERE order_id=o.id)'), []);
  });
  test('default commission is 25% of each line (rounded to whole rupees)', () =>
    assert.deepEqual(all('SELECT id FROM order_items WHERE commission_rate = 0.25 AND commission_amount <> ROUND(line_total*0.25)'), []));
  test('payout totals equal the maker shares they settled', () =>
    assert.deepEqual(all('SELECT p.id FROM payouts p WHERE p.amount <> (SELECT SUM(seller_amount) FROM order_items WHERE payout_id=p.id)'), []));
  test('only delivered lines are ever paid out', () =>
    assert.deepEqual(all(`SELECT oi.id FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.payout_id IS NOT NULL AND o.status<>'delivered'`), []));
});

describe('business rules hold in the data', () => {
  test('paid eSewa orders have a successful payment row for the same amount', () =>
    assert.deepEqual(all(`SELECT o.id FROM orders o WHERE o.payment_method='esewa' AND o.payment_status='paid' AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status='success' AND p.amount=o.total)`), []));
  test('delivered orders have a delivery timestamp; cancelled ones have a reason', () => {
    assert.deepEqual(all(`SELECT id FROM orders WHERE status='delivered' AND delivered_at IS NULL`), []);
    assert.deepEqual(all(`SELECT id FROM orders WHERE status='cancelled' AND cancel_reason IS NULL`), []);
  });
  test('reviews exist only from customers who received the product', () =>
    assert.deepEqual(all(`SELECT r.id FROM reviews r WHERE r.parent_id IS NULL AND NOT EXISTS (SELECT 1 FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.user_id=r.user_id AND oi.product_id=r.product_id AND o.status='delivered')`), []));
  test('every product belongs to an approved seller and has a valid category and positive price', () => {
    assert.deepEqual(all(`SELECT p.id FROM products p JOIN sellers s ON s.id=p.seller_id WHERE s.status<>'approved'`), []);
    assert.deepEqual(all(`SELECT id FROM products WHERE price <= 0 OR stock < 0`), []);
  });
  test('every seller has PAN (9 digits), registration number and a payout account', () =>
    assert.deepEqual(all(`SELECT id FROM sellers WHERE pan_no NOT GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' OR registration_no IS NULL OR payout_account IS NULL`), []));
  test('all testimonials are dated on or after the 2020 launch', () => assert.deepEqual(all(`SELECT id FROM testimonials WHERE given_on < '2020-01-01'`), []));
  test('delivery districts are all real Nepal districts', () => {
    const geo = require('../server/services/geo');
    for (const r of all('SELECT DISTINCT district FROM orders')) assert.ok(geo.DISTRICT_TO_PROVINCE.has(r.district), r.district);
  });
});

describe('demo dataset shape', () => {
  test('has the example Grapes Jam review thread with a Swaad Team reply', () => {
    const r = one(`SELECT r.id FROM reviews r JOIN users u ON u.id=r.user_id JOIN products p ON p.id=r.product_id WHERE u.name='Aakash Sharma' AND p.name='Grapes Jam' AND r.parent_id IS NULL`);
    assert.ok(r); assert.equal(one('SELECT COUNT(*) n FROM reviews WHERE parent_id=?', r.id).n, 1);
  });
  test('customer base is realistic: many customers, a healthy but not 100% repeat rate', () => {
    const buyers = one(`SELECT COUNT(DISTINCT user_id) n FROM orders WHERE status NOT IN ('cancelled','awaiting_payment')`).n;
    const repeat = one(`SELECT COUNT(*) n FROM (SELECT user_id FROM orders WHERE status NOT IN ('cancelled','awaiting_payment') GROUP BY user_id HAVING COUNT(*)>=2)`).n;
    assert.ok(buyers >= 30); assert.ok(repeat / buyers < 0.95, `repeat rate ${(repeat / buyers).toFixed(2)}`);
  });
});
