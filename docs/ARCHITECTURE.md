# Architecture

```mermaid
flowchart LR
  B[Browser<br/>HTML + CSS + vanilla JS] -- JSON / cookie --> S
  subgraph S[Node.js 22 server  -  server/index.js]
    R[Router + security headers<br/>CSRF guard, rate limit] --> RT[routes/<br/>auth, catalog, shop, seller, admin]
    RT --> SV[services/<br/>orders, esewa, geo, bi, notify, uploads]
    SV --> DB[(SQLite<br/>node:sqlite)]
  end
  B -- signed form POST --> E[eSewa ePay v2<br/>or built-in simulator]
  E -- GET success_url?data=signed --> R
  SV --> F[(data/uploads<br/>images)]
```

## Design decisions
| Decision | Why |
|---|---|
| **No framework, no npm dependencies** | Shows the fundamentals (HTTP, routing, sessions, SQL) and makes the project run anywhere with `node` alone: no install, no supply-chain surface. Routes are Express-shaped, so migrating is mechanical. |
| **SQLite** | Single file, transactional, perfect for a portfolio demo. `tx()` wraps order creation, payment confirmation and payouts so money and stock change atomically. |
| **Money logic in one place** (`services/orders.js`) | Commission split, stock, payment state and notifications cannot drift apart. Prices and rates are **snapshotted** on each order line. |
| **Server owns every rule** | The browser is untrusted: delivery windows, stock, amounts, roles and eSewa signatures are all re-validated server-side. |
| **Signed payment messages** | The form sent to eSewa and the callback returned are HMAC-SHA256 signed; amount tampering, forged and replayed callbacks are rejected. Same code path for simulator, sandbox and live. |
| **Privacy by design** | Makers never see customer contact data; admins never see passwords or payout accounts; customers never see the commission split. Enforced in the API (and tested), not just hidden in the UI. |
| **Strict CSP** | `script-src 'self'`: no inline scripts or handlers anywhere. Output is HTML-escaped in the client; uploads are verified by magic bytes. |
| **Case-insensitive asset lookup** | Windows-created file names (`Logo.jpg`) still work on Linux hosts. |

## Request lifecycle
1. `index.js` matches a route (`http.js`), parses the session cookie, enforces JSON content-type on writes (CSRF guard), applies body-size limits.
2. The route handler checks the role (`auth.js`), validates input and calls a service.
3. Services run in a transaction, write notifications, and return plain objects. Errors are `HttpError`s with safe messages.
4. Responses carry security headers; API responses are `no-store`.

## Order and payment state machine
```mermaid
stateDiagram-v2
  [*] --> awaiting_payment: checkout with eSewa
  [*] --> pending: checkout cash on delivery
  awaiting_payment --> pending: signed eSewa callback verified
  awaiting_payment --> cancelled: 30 min timeout / customer cancels
  pending --> confirmed
  confirmed --> preparing
  preparing --> out_for_delivery: all makers packed (or audited override)
  out_for_delivery --> delivered: earnings become available to makers
  pending --> cancelled
  confirmed --> cancelled: stock restored, paid orders refunded
  delivered --> [*]
```
Each maker's line has its own `pending -> accepted -> packed` status.

## Front end
Plain pages (`public/*.html`) with one script each (`public/js/pages/`) on top of a shared runtime (`app.js`: API client, header with notifications, footer, toasts, image fallbacks, motion helpers) and `charts.js` (dependency-free SVG line, bar and donut charts). Dashboards re-render through a queue so a slow response can never overwrite a newer one.

## Scaling path (what I would do next)
Move SQLite to PostgreSQL, sessions to Redis, uploads to object storage (S3/Cloudinary), add a job queue for email/SMS and payment reconciliation, and put the API behind a CDN. The service layer already separates business rules from HTTP, so these are contained changes.
