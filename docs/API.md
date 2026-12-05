# API reference

JSON over HTTP. Authentication is a session cookie (`swaad_session`, HttpOnly, SameSite=Lax) set by login. All `POST/PUT/DELETE` bodies must be `application/json` (a CSRF guard rejects anything else with `415`). Errors look like `{"error":"message"}` with a suitable status (`400` validation, `401` not logged in, `403` wrong role, `404`, `409` duplicate, `413` too large, `429` rate limited).

Money is whole rupees (integers). Dates are `YYYY-MM-DD`; timestamps are UTC.

_This table is generated from the route definitions in `server/routes/`._


## Accounts and profile

| Method | Path | Access |
|---|---|---|
| `POST` | `/api/auth/register` | Public |
| `POST` | `/api/auth/login` | Public |
| `GET` | `/api/demo` | Public |
| `POST` | `/api/demo/login` | Public |
| `POST` | `/api/auth/logout` | Public |
| `GET` | `/api/auth/me` | Public |
| `PUT` | `/api/auth/me` | Logged in |
| `PUT` | `/api/auth/password` | Logged in |
| `POST` | `/api/auth/avatar` | Logged in |
| `DELETE` | `/api/auth/avatar` | Logged in |

## Catalogue, reviews, testimonials

| Method | Path | Access |
|---|---|---|
| `GET` | `/api/config` | Public |
| `GET` | `/api/geo` | Public |
| `GET` | `/api/delivery-window` | Public |
| `POST` | `/api/geo/parse-map` | Public |
| `GET` | `/api/categories` | Public |
| `GET` | `/api/products` | Public |
| `GET` | `/api/products/:id` | Public |
| `POST` | `/api/products/:id/vote` | Logged in |
| `GET` | `/api/sellers` | Public |
| `GET` | `/api/products/:id/reviews` | Public |
| `POST` | `/api/products/:id/reviews` | Logged in |
| `PUT` | `/api/reviews/:id` | Logged in |
| `POST` | `/api/reviews/:id/vote` | Logged in |
| `DELETE` | `/api/reviews/:id` | Logged in |
| `GET` | `/api/testimonials` | Public |
| `GET` | `/api/admin/testimonials` | Admin |
| `POST` | `/api/admin/testimonials` | Admin |
| `PUT` | `/api/admin/testimonials/:id` | Admin |
| `DELETE` | `/api/admin/testimonials/:id` | Admin |

## Customer: cart, favourites, orders, payments, notifications

| Method | Path | Access |
|---|---|---|
| `GET` | `/api/cart` | Logged in |
| `POST` | `/api/cart` | Logged in |
| `PUT` | `/api/cart/:pid` | Logged in |
| `DELETE` | `/api/cart/:pid` | Logged in |
| `GET` | `/api/wishlist` | Logged in |
| `GET` | `/api/wishlist/ids` | Logged in |
| `POST` | `/api/wishlist/:pid` | Logged in |
| `POST` | `/api/orders` | Logged in |
| `GET` | `/api/orders` | Logged in |
| `GET` | `/api/orders/:id` | Logged in |
| `POST` | `/api/orders/:id/cancel` | Logged in |
| `POST` | `/api/orders/:id/pay` | Logged in |
| `GET` | `/api/me/purchases` | Logged in |
| `GET` | `/api/me/reviews` | Logged in |
| `GET` | `/api/notifications` | Logged in |
| `POST` | `/api/notifications/read` | Logged in |
| `DELETE` | `/api/notifications/:id` | Logged in |
| `GET` | `/payment/esewa/success` | Public |
| `GET` | `/payment/esewa/failure` | Public |
| `POST` | `/mock-esewa` | Public |
| `POST` | `/mock-esewa/decision` | Public |

## Seller dashboard

| Method | Path | Access |
|---|---|---|
| `GET` | `/api/seller/overview` | Seller |
| `GET` | `/api/seller/profile` | Seller |
| `PUT` | `/api/seller/profile` | Seller |
| `GET` | `/api/seller/products` | Seller |
| `POST` | `/api/seller/products` | Seller |
| `PUT` | `/api/seller/products/:id` | Seller |
| `PUT` | `/api/seller/products/:id/stock` | Seller |
| `DELETE` | `/api/seller/products/:id` | Seller |
| `POST` | `/api/seller/upload` | Seller |
| `GET` | `/api/seller/orders` | Seller |
| `PUT` | `/api/seller/items/:id` | Seller |
| `GET` | `/api/seller/earnings` | Seller |

## Admin

| Method | Path | Access |
|---|---|---|
| `GET` | `/api/admin/bi` | Admin |
| `GET` | `/api/admin/orders` | Admin |
| `PUT` | `/api/admin/orders/:id/status` | Admin |
| `GET` | `/api/admin/export/orders.csv` | Admin |
| `GET` | `/api/admin/users` | Admin |
| `GET` | `/api/admin/users/:id` | Admin |
| `PUT` | `/api/admin/users/:id` | Admin |
| `PUT` | `/api/admin/users/:id/status` | Admin |
| `GET` | `/api/admin/sellers` | Admin |
| `PUT` | `/api/admin/sellers/:id` | Admin |
| `PUT` | `/api/admin/sellers/:id/status` | Admin |
| `GET` | `/api/admin/products` | Admin |
| `PUT` | `/api/admin/products/:id` | Admin |
| `GET` | `/api/admin/payouts` | Admin |
| `POST` | `/api/admin/payouts` | Admin |
| `POST` | `/api/admin/announce` | Admin |
| `GET` | `/api/admin/audit` | Admin |

## Key flows

**Checkout** `POST /api/orders` (customer)
```json
{ "name":"Receiver", "phone":"9812345678", "alt_phone":"061-520123", "district":"Kaski", "municipality":"Pokhara", "ward":10,
  "address":"Lakeside road, house 12", "landmark":"Opposite the temple",
  "map_url":"https://www.google.com/maps/@28.2096,83.9856,17z", "delivery_date":"2026-12-01", "delivery_slot":"morning",
  "notes":"Less sugar please", "delivery_instructions":"Call at the gate", "contactless":true,
  "is_gift":true, "gift_from":"Aakash", "gift_message":"Happy birthday!", "payment_method":"esewa", "save_address":true }
```
Returns `201 { order, payment }`. For `esewa`, `payment` is the signed form (`action`, `method`, `fields`) the browser submits to eSewa. For `cod`, `payment` is `null`.
Validation covers mobile format, district/province match, ward 1 to 35, coordinates inside Nepal, map-link host allow-list, delivery date window by distance, slot, and stock.

**eSewa callback** `GET /payment/esewa/success?data=<base64 JSON>`: the `data` signature (HMAC-SHA256 over `signed_field_names`) and the amount are verified before the order is marked paid; replaying the URL is harmless.

**Admin order status** `PUT /api/admin/orders/:id/status` `{ "status":"out_for_delivery", "force":false }`. Moves forward only. `out_for_delivery` is refused (`code: NOT_PACKED`) until every maker has packed, unless `force` is sent (audited).

**Payout** `POST /api/admin/payouts` `{ "seller_id": 2 }` settles every delivered, unpaid line for that maker and returns `{ id, amount, reference, lines }`.

**Privacy rules enforced by the API**
- Customers never receive `commission_*` / `seller_*` fields.
- Makers never receive customer phone, address or map link (only first name, district and delivery date).
- Admin responses never contain `password_hash` or a seller's `payout_account`; `PUT /api/admin/users/:id` ignores `avatar`, `password` and `role`.
