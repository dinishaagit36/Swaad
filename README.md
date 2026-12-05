# Swaad स्वाद: a B2B2C marketplace for homemade Nepali food

> Pickles, jams, titaura and spreads from home kitchens across Nepal, sold through one storefront. Makers cook, **Swaad** handles payments, quality and delivery, and customers see exactly who made what they buy. Since 2020.

**Live demo:** _add your Render link here after deploying_ (use the one-click demo logins below)

**Personal project by Dinisha Gnyawali.** Full-stack e-commerce platform with three roles (customer, seller, admin), a real payment flow (eSewa ePay v2), a 25% / 75% revenue split, business-intelligence dashboards, and a QA suite of **147 automated tests plus a 46-request Postman API collection**.

| | |
|---|---|
| **Roles** | Customer, Seller (maker), Admin |
| **Stack** | Node.js 22 (no framework, no npm dependencies), built-in SQLite, vanilla JavaScript front end, SVG charts |
| **Payments** | eSewa ePay v2 (HMAC-SHA256 signed form and verified callback) with a built-in demo gateway, plus cash on delivery |
| **QA** | `node:test` (147 tests), Postman API collection (46 requests, 72 checks), manual browser test cases with evidence, CI on GitHub Actions |
| **Skills shown** | Full-stack development, QA and API testing, BI analytics, UI/UX design |
| **Design** | Jade and matcha green palette, Fraunces + Bricolage Grotesque type, light and dark theme, raised 3D-style buttons, motion with reduced-motion support |

---

## What it does

### For customers
- Animated home page with full-picture cover slideshow, a **Meet our makers** page, a small **Join the team** section (manager, delivery rider, packaging roles), a compact **customer favourites** row, **light and dark theme**, category covers, search, sort, veg filter and **product detail with the full photo** (click to zoom), ingredients, shelf life, stock status, maker information
- **Add to cart, favourites, like / dislike**, and **verified-buyer reviews** with maker and Swaad Team replies (review votes, edit, delete)
- **Delivery form**: receiver details, province / district / municipality / ward, landmark, **GPS pin or pasted Google Maps / OpenStreetMap link** (validated, inside Nepal only), **delivery date + time slot** (earliest date depends on distance, because food is made fresh), gift note, contactless delivery, custom product changes, save address
- **Pay with eSewa or cash on delivery**, live order tracker, in-app **notifications** (order, payment, delivery, reviews)
- **Account hub** (click your photo): orders, purchased products, cart, favourites, reviews, settings (photo, details, password)

### For sellers (makers)
- Apply with **company name, PAN, registration number, registered address, contacts and payout account**; admin approves
- Dashboard: earnings (pending / available / paid out), best sellers, stock alerts, **add / edit products, stock and availability switch**, **orders to pack** (accept, mark packed), earnings statement showing exactly what Swaad kept
- Customers' phone numbers and addresses are **never shown** to makers (Swaad delivers)

### For the admin
- **Business-intelligence dashboard**: GMV, Swaad revenue, commission, orders, AOV, new customers, cancel rate, trend vs. previous period, category / maker / product / district / weekday / payment mix, customer funnel, repeat rate, plain-language **insights**, CSV export
- Orders workflow (cannot dispatch until every maker has packed, with an audited override), sellers (approve, suspend, commission), users (edit, block), products, **payouts to makers**, **testimonials** (admin-only, dated from 2020), announcements, audit trail
- **Privacy by design**: admins cannot see passwords, change anyone's photo, or see a maker's eSewa / Khalti / bank account

### The money rule
Every product sale is split per line: **25% to Swaad, 75% to the maker** (rounded to whole rupees so nothing is lost; configurable per seller). Delivery fees belong to Swaad. Makers' earnings become *available* after delivery, and the admin settles payouts. See [docs/BUSINESS_CASE.md](docs/BUSINESS_CASE.md).

---

## Quick start (about 3 minutes)

You need **Node.js 22.13 or newer** (`node -v`). There is **nothing to `npm install`**.

```bash
# 1. put your images in public/assets/   (see public/assets/README.md)
# 2. configure
cp .env.example .env          # Windows: copy .env.example .env
# 3. run with demo data and one-click demo logins
npm run demo                  # works on Windows, Mac and Linux
```
Open **http://localhost:3000**.

**Demo logins** (shown as buttons on the login page when `DEMO_MODE=1`):

| Role | Phone | Password |
|---|---|---|
| Admin | `9800000000` | `admin123` |
| Seller (Fewa Fruit Kitchen) | `9811111102` | `seller123` |
| Customer (Aakash Sharma) | `9822222201` | `customer123` |

Without `DEMO_MODE` you get an empty shop (52 products, 5 makers, the admin) and no sample orders.

### Payments
| `PAYMENT_MODE` | What happens |
|---|---|
| `simulator` (default) | Built-in eSewa-style gateway page. Works offline, perfect for demos. |
| `sandbox` | Redirects to **eSewa's real test environment** (test ID `9806800001`, password `Nepal@123`, MPIN/token `1122` / `123456`). Needs `BASE_URL` to be your public URL. |
| `live` | eSewa production. Set `ESEWA_PRODUCT_CODE`, `ESEWA_SECRET` and a real `BASE_URL`. |

The signing and verification code is identical in all three modes; only the endpoint changes.

---

## Tests

```bash
npm test                       # 147 tests, ~10 s, no setup
```
| Suite | Tests | Covers |
|---|---|---|
| `unit.test.js` | 25 | commission rounding, eSewa signatures, geography, delivery fees / dates, map-link parser, image validation |
| `api.test.js` | 27 | auth, validation messages, profile, catalogue, cart, favourites, every delivery-form rule |
| `business.test.js` | 48 | 25/75 split, packing rule, payouts, eSewa lifecycle (tampering, replay, retry, expiry, refund), reviews, privacy, testimonials, notifications, BI numbers |
| `security.test.js` | 30 | role matrix (every protected route), privilege escalation, IDOR, SQL injection, path traversal, upload attacks, CSRF guard, headers, rate limit, CSV formula injection |
| `integrity.test.js` | 17 | money reconciles across the whole database |

### API testing with Postman
The collection is in [`qa/postman/Swaad.postman_collection.json`](qa/postman/Swaad.postman_collection.json): **46 requests and 72 checks** across the public catalogue, access control, customer account, cart and order flow, role security and admin privacy. It passes with 0 failures on a fresh database. Step-by-step instructions: [`qa/POSTMAN_GUIDE.md`](qa/POSTMAN_GUIDE.md).

```bash
npm start                                   # terminal 1
newman run qa/postman/Swaad.postman_collection.json --env-var adminPassword=<your ADMIN_PASSWORD>   # terminal 2 (optional CLI)
```

Full QA documentation is in [`qa/`](qa/): test plan, 243 test cases (193 automated), traceability matrix, bug log, UAT checklist, test report and screenshot evidence.

---

## Project structure
```
server/          Node backend (routes, services, database, seed)
  routes/        auth, catalog, shop (customer), seller, admin
  services/      orders (money logic), esewa, geo, bi, notify, uploads
public/          front end (HTML, CSS, vanilla JS, SVG chart library)
data/            catalogue seed (52 products), makers, Nepal's 77 districts, testimonials
test/            147 automated tests         qa/   test plan, cases, bugs, Postman
docs/            architecture, API, database, business case, BI, deployment
```

## Contact (shown in the site footer)
Near Kantipur Academy, Chauthe, Pokhara-14, Kaski, Nepal · swaad.pkr@local.com · +977 9856026268. Change these in `.env` (`CONTACT_*`).

## Documentation
[Architecture](docs/ARCHITECTURE.md) · [API reference](docs/API.md) · [Database](docs/DATABASE.md) · [Business case](docs/BUSINESS_CASE.md) · [BI analysis](docs/BI_ANALYSIS.md) · [Deploy and publish](docs/DEPLOYMENT.md) · [Step-by-step runbook](docs/STEP_BY_STEP.md) · [How to present this project](docs/HOW_TO_PRESENT.md)

## Honest limitations
- eSewa **sandbox / live** redirects need internet and a public URL; they were not exercised against eSewa's servers during development (the built-in simulator uses the same signed-message code and is fully tested).
- Payouts are recorded in the system (reference, history, notification). Actually transferring money to makers would use eSewa's / a bank's disbursement service.
- SQLite on a free host with an ephemeral disk resets on restart. That is fine for a demo (`DEMO_MODE` reseeds), not for production.
- Notifications are in-app (bell). Email / SMS would be the next step.

© 2024 Swaad. Copyright preserved by Dinisha Gnyawali. MIT licensed.
