# Business intelligence

The admin **Business insights** tab (`GET /api/admin/bi?days=7|30|90`) is computed live with plain SQL over the operational tables, implemented in `server/services/bi.js`. A *valid sale* is any order that is not `cancelled` or `awaiting_payment`.

## Metric definitions
| Metric | Definition |
|---|---|
| **GMV** | `SUM(orders.subtotal)` of valid orders: product value, excluding delivery |
| **Commission** | `SUM(orders.commission_total)` (25% of lines by default) |
| **Swaad revenue** | Commission + delivery fees |
| **Seller payable** | `SUM(orders.seller_total)`; reconciles: `commission + seller_payable = GMV` |
| **AOV** | GMV / valid orders |
| **Items per order** | units / valid orders |
| **Cancel rate** | cancelled / (all orders excluding awaiting payment) |
| **New customers** | customers registered in the period |
| **Repeat rate** | buyers with 2+ valid orders / buyers with 1+ |
| **Avg delivery time** | mean(`delivered_at - created_at`) for delivered orders |
| **Delta vs. previous** | same-length window immediately before the period |

## Example queries behind the charts
```sql
-- Sales and commission per day
SELECT date(created_at) d, COUNT(*) orders, SUM(subtotal) gmv, SUM(commission_total) commission
FROM orders WHERE status NOT IN ('cancelled','awaiting_payment') AND date(created_at) BETWEEN :from AND :to GROUP BY d;

-- Category mix
SELECT oi.category, SUM(oi.line_total) gmv, SUM(oi.commission_amount) commission
FROM order_items oi JOIN orders o ON o.id = oi.order_id
WHERE o.status NOT IN ('cancelled','awaiting_payment') GROUP BY oi.category ORDER BY gmv DESC;

-- Maker scorecard
SELECT s.business_name, SUM(oi.line_total) gmv, SUM(oi.seller_amount) payable,
       (SELECT ROUND(AVG(r.rating),2) FROM reviews r JOIN products p ON p.id=r.product_id WHERE p.seller_id=s.id AND r.parent_id IS NULL) rating
FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN sellers s ON s.id=oi.seller_id
WHERE o.status NOT IN ('cancelled','awaiting_payment') GROUP BY s.id ORDER BY gmv DESC;

-- Repeat rate
SELECT COUNT(*) FILTER (WHERE n >= 2) * 1.0 / COUNT(*) FROM (SELECT user_id, COUNT(*) n FROM orders WHERE status NOT IN ('cancelled','awaiting_payment') GROUP BY user_id);
```

## From numbers to decisions
The dashboard turns the data into written findings, for example:
- *"Titaura orders are the smallest (about Rs. 135 each). Bundling them with a higher-value item could lift average order value."* -> action: festival bundle, free-delivery nudge.
- *"One maker generates over 40% of sales."* -> action: recruit makers in thinner categories to reduce concentration risk.
- *"X% of buyers have ordered more than once."* -> action: if low, send a reorder reminder or loyalty coupon.
- *"Wednesdays are the busiest ordering day."* -> action: time promotions and stock top-ups.
- *"Cancellation rate is high."* -> action: inspect unpaid eSewa time-outs and stock-outs.

## Demo data
`npm run demo` loads a deterministic synthetic dataset (40 customers, 170 orders over 90 days, reviews, replies, payouts, produced by `server/seed-demo.js`). It is clearly sample data; its integrity is tested by `test/integrity.test.js`.
