'use strict';
// Business-intelligence queries behind the admin dashboard. Every number is plain SQL over the operational tables.
const { db } = require('../db');

const VALID = `o.status NOT IN ('cancelled','awaiting_payment')`;   // an order that counts as a sale
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);
const r1 = (n) => Math.round(n * 10) / 10;

function kpis(from, to) {
  const k = db.prepare(`SELECT COUNT(*) orders, COALESCE(SUM(o.subtotal),0) gmv, COALESCE(SUM(o.commission_total),0) commission,
      COALESCE(SUM(o.delivery_fee),0) delivery, COALESCE(SUM(o.seller_total),0) seller_payable, COUNT(DISTINCT o.user_id) buyers
    FROM orders o WHERE ${VALID} AND date(o.created_at) BETWEEN ? AND ?`).get(from, to);
  const all = db.prepare(`SELECT COUNT(*) n, SUM(status='cancelled') c FROM orders o WHERE date(o.created_at) BETWEEN ? AND ? AND status<>'awaiting_payment'`).get(from, to);
  const newCust = db.prepare(`SELECT COUNT(*) n FROM users WHERE role='customer' AND date(created_at) BETWEEN ? AND ?`).get(from, to).n;
  const units = db.prepare(`SELECT COALESCE(SUM(oi.qty),0) n FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE ${VALID} AND date(o.created_at) BETWEEN ? AND ?`).get(from, to).n;
  return { ...k, aov: k.orders ? Math.round(k.gmv / k.orders) : 0, platform_revenue: k.commission + k.delivery,
    cancel_rate: all.n ? r1((all.c / all.n) * 100) : 0, new_customers: newCust, units, items_per_order: k.orders ? r1(units / k.orders) : 0 };
}

function dashboard(days = 30) {
  days = [7, 30, 90].includes(Number(days)) ? Number(days) : 30;
  const today = new Date(); const to = iso(today), from = iso(addDays(today, -(days - 1)));
  const pTo = iso(addDays(today, -days)), pFrom = iso(addDays(today, -(2 * days - 1)));
  const cur = kpis(from, to), prev = kpis(pFrom, pTo);
  const delta = Object.fromEntries(['gmv', 'orders', 'aov', 'commission', 'platform_revenue', 'new_customers'].map((k) => [k, pct(cur[k], prev[k])]));

  // daily series (zero-filled)
  const rows = new Map(db.prepare(`SELECT date(o.created_at) d, COUNT(*) orders, SUM(o.subtotal) gmv, SUM(o.commission_total) commission
    FROM orders o WHERE ${VALID} AND date(o.created_at) BETWEEN ? AND ? GROUP BY d`).all(from, to).map((r) => [r.d, r]));
  const series = [];
  for (let i = 0; i < days; i++) { const d = iso(addDays(today, -(days - 1 - i))); const r = rows.get(d); series.push({ d, orders: r ? r.orders : 0, gmv: r ? r.gmv : 0, commission: r ? r.commission : 0 }); }

  const categories = db.prepare(`SELECT oi.category, SUM(oi.line_total) gmv, SUM(oi.qty) units, SUM(oi.commission_amount) commission, COUNT(DISTINCT o.id) orders
    FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE ${VALID} AND date(o.created_at) BETWEEN ? AND ? GROUP BY oi.category ORDER BY gmv DESC`).all(from, to);
  const topProducts = db.prepare(`SELECT oi.name, SUM(oi.qty) units, SUM(oi.line_total) gmv FROM order_items oi JOIN orders o ON o.id=oi.order_id
    WHERE ${VALID} AND date(o.created_at) BETWEEN ? AND ? GROUP BY oi.name ORDER BY units DESC, gmv DESC LIMIT 8`).all(from, to);
  const sellers = db.prepare(`SELECT s.id, s.business_name, SUM(oi.line_total) gmv, SUM(oi.commission_amount) commission, SUM(oi.seller_amount) payable,
      COUNT(DISTINCT o.id) orders, SUM(oi.qty) units,
      (SELECT ROUND(AVG(r.rating),2) FROM reviews r JOIN products p ON p.id=r.product_id WHERE p.seller_id=s.id AND r.parent_id IS NULL) rating
    FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN sellers s ON s.id=oi.seller_id
    WHERE ${VALID} AND date(o.created_at) BETWEEN ? AND ? GROUP BY s.id ORDER BY gmv DESC`).all(from, to);
  const payment = db.prepare(`SELECT payment_method m, COUNT(*) orders, SUM(total) amount FROM orders o WHERE ${VALID} AND date(o.created_at) BETWEEN ? AND ? GROUP BY m`).all(from, to);
  const districts = db.prepare(`SELECT district, COUNT(*) orders, SUM(total) amount FROM orders o WHERE ${VALID} AND date(o.created_at) BETWEEN ? AND ? GROUP BY district ORDER BY orders DESC LIMIT 8`).all(from, to);
  const weekday = db.prepare(`SELECT CAST(strftime('%w', o.created_at) AS INTEGER) wd, COUNT(*) orders FROM orders o WHERE ${VALID} AND date(o.created_at) BETWEEN ? AND ? GROUP BY wd`).all(from, to);
  const statuses = db.prepare('SELECT status, COUNT(*) n FROM orders GROUP BY status').all();

  // customer base (all time)
  const per = db.prepare(`SELECT user_id, COUNT(*) n FROM orders o WHERE ${VALID} GROUP BY user_id`).all();
  const buyers = per.length, repeat = per.filter((x) => x.n >= 2).length;
  const registered = db.prepare(`SELECT COUNT(*) n FROM users WHERE role='customer'`).get().n;
  const withCart = db.prepare('SELECT COUNT(DISTINCT user_id) n FROM cart_items').get().n;
  const fulfil = db.prepare(`SELECT AVG(julianday(delivered_at) - julianday(created_at)) d FROM orders WHERE status='delivered' AND date(created_at) BETWEEN ? AND ?`).get(from, to).d;

  const ops = {
    low_stock: db.prepare(`SELECT p.id,p.name,p.stock,s.business_name seller FROM products p JOIN sellers s ON s.id=p.seller_id WHERE p.active=1 AND p.stock<=10 ORDER BY p.stock LIMIT 8`).all(),
    pending_sellers: db.prepare(`SELECT COUNT(*) n FROM sellers WHERE status='pending'`).get().n,
    to_dispatch: db.prepare(`SELECT COUNT(*) n FROM orders WHERE status IN ('pending','confirmed','preparing')`).get().n,
    payouts_due: db.prepare(`SELECT COALESCE(SUM(oi.seller_amount),0) v FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status='delivered' AND oi.payout_id IS NULL`).get().v,
    abandoned_carts: withCart,
  };

  const customers = { registered, buyers, repeat_buyers: repeat, repeat_rate: buyers ? r1((repeat / buyers) * 100) : 0,
    funnel: [{ step: 'Registered customers', n: registered }, { step: 'Placed an order', n: buyers }, { step: 'Ordered again', n: repeat }],
    avg_delivery_days: fulfil == null ? null : r1(fulfil) };

  return { days, from, to, kpis: cur, previous: prev, delta, series, categories, topProducts, sellers, payment, districts, weekday, statuses, customers, ops,
    insights: insights({ cur, prev, delta, categories, sellers, payment, customers, weekday, topProducts }) };
}

// Plain-language findings so the dashboard reads like an analyst's briefing, not just charts.
function insights({ cur, prev, delta, categories, sellers, payment, customers, weekday, topProducts }) {
  const out = []; const rs = (n) => 'Rs. ' + Math.round(n).toLocaleString('en-IN');
  if (cur.orders === 0) return ['No sales in this period yet. Place a test order to see insights appear.'];
  if (delta.gmv != null) out.push(`Sales (GMV) were ${rs(cur.gmv)}, ${delta.gmv >= 0 ? 'up' : 'down'} ${Math.abs(delta.gmv)}% versus the previous period. Swaad kept ${rs(cur.commission)} as commission (${Math.round((cur.commission / cur.gmv) * 100)}% take rate).`);
  const totalCat = categories.reduce((s, c) => s + c.gmv, 0);
  if (categories.length) { const c = categories[0]; out.push(`${c.category[0].toUpperCase() + c.category.slice(1)} is the biggest category at ${Math.round((c.gmv / totalCat) * 100)}% of sales.`); }
  const byAov = categories.filter((c) => c.orders >= 3).map((c) => ({ ...c, aov: c.gmv / c.orders })).sort((a, b) => a.aov - b.aov);
  if (byAov.length >= 2) out.push(`${byAov[0].category[0].toUpperCase() + byAov[0].category.slice(1)} orders are the smallest (about ${rs(byAov[0].aov)} each). Bundling them with a higher-value item could lift average order value (now ${rs(cur.aov)}).`);
  if (sellers.length >= 2) { const top = sellers[0], share = Math.round((top.gmv / sellers.reduce((s, x) => s + x.gmv, 0)) * 100); if (share >= 40) out.push(`${top.business_name} generates ${share}% of sales. That is a concentration risk: onboarding more makers in other categories would balance supply.`); }
  const cod = payment.find((p) => p.m === 'cod'), es = payment.find((p) => p.m === 'esewa');
  if (cod && es) out.push(`${Math.round((es.orders / (cod.orders + es.orders)) * 100)}% of orders were paid online via eSewa; ${Math.round((cod.orders / (cod.orders + es.orders)) * 100)}% chose cash on delivery.`);
  if (customers.buyers >= 5) out.push(`${customers.repeat_rate}% of buyers have ordered more than once. ${customers.repeat_rate < 30 ? 'A reorder reminder or loyalty coupon is the cheapest growth lever.' : 'Repeat demand is healthy.'}`);
  const days = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  if (weekday.length) { const w = weekday.slice().sort((a, b) => b.orders - a.orders)[0]; out.push(`${days[w.wd]} are the busiest ordering day. Schedule promotions and stock top-ups before then.`); }
  if (cur.cancel_rate > 8) out.push(`Cancellation rate is ${cur.cancel_rate}%, which is high. Check unpaid eSewa timeouts and out-of-stock cancellations.`);
  return out;
}

module.exports = { dashboard, kpis };
