# Database

SQLite (Node's built-in `node:sqlite`), WAL mode, foreign keys on. Schema and migrations live in `server/db.js` (`PRAGMA user_version = 2`). An older v1 database is backed up automatically and replaced.

```mermaid
erDiagram
  users ||--o| sellers : "owns shop"
  users ||--o{ orders : places
  users ||--o{ reviews : writes
  users ||--o{ notifications : receives
  users ||--o{ cart_items : has
  users ||--o{ wishlist : saves
  sellers ||--o{ products : lists
  sellers ||--o{ payouts : "is paid"
  products ||--o{ reviews : has
  products ||--o{ product_votes : "liked by"
  reviews ||--o{ reviews : "replies"
  reviews ||--o{ review_votes : "voted"
  orders ||--|{ order_items : contains
  orders ||--o{ order_events : "timeline"
  orders ||--o{ payments : "paid by"
  sellers ||--o{ order_items : fulfils
  payouts ||--o{ order_items : settles
```

| Table | Purpose and key rules |
|---|---|
| `users` | Customers, sellers, admins. Profile (name, phone, email, gender, DOB), location (province, district, municipality, ward, address, landmark, map link), `avatar`, `status` (active/blocked). Passwords are `scrypt` salted hashes. |
| `sellers` | Business profile: name, type, **PAN (9 digits)**, **registration number**, registered address, contacts, payout method + account (private), `status` (pending/approved/suspended), **`commission_rate`** (default 0.25). |
| `products` | Belongs to one seller. Category check constraint, price > 0, stock >= 0, `is_veg`, `active`. |
| `orders` | Delivery snapshot (receiver, address, coordinates, map URL, date, slot, gift, instructions), payment method/status, `subtotal`, `delivery_fee`, `total`, **`commission_total`**, **`seller_total`**. |
| `order_items` | Price **snapshot** per line plus `commission_rate`, `commission_amount`, `seller_amount` (commission + seller = line total), `fulfil_status`, `payout_id`. Rates are frozen at purchase time so later changes never rewrite history. |
| `payments` | One row per attempt: provider, unique `txn_uuid`, provider reference, amount, status (initiated, success, failed, refunded). |
| `payouts` | Settlement to a maker with a reference such as `PO-20261126-0003`. |
| `order_events` | Status timeline shown to customers. |
| `reviews` / `review_votes` / `product_votes` | Reviews (rating only on top-level), replies (`parent_id`), thumbs. |
| `cart_items`, `wishlist` | Per-user basket and favourites. |
| `notifications` | In-app alerts (type, title, body, link, read flag). |
| `testimonials` | Service testimonials with an admin-editable `given_on` date (>= 2020-01-01). |
| `audit_log` | Admin and sensitive seller actions. |
| `sessions` | Random 256-bit tokens with expiry. |

## Money invariants (verified by `test/integrity.test.js`)
```
order.total            = order.subtotal + order.delivery_fee
order.subtotal         = sum(order_items.line_total)
order_items.line_total = unit_price * qty
commission + seller    = line_total        (every line, no lost rupees)
order.commission_total = sum(commission_amount)     order.seller_total = sum(seller_amount)
payout.amount          = sum(seller_amount of the lines it settled); only delivered lines are paid out
```
