# How to present this project

## 30-second pitch
"Swaad is a B2B2C marketplace I designed and built for homemade Nepali food. Home kitchens list products, Swaad handles payment, packing checks and delivery, and the platform keeps 25% of each sale and pays makers 75% after delivery. I built the full stack (Node, SQLite, eSewa payments), three role-based dashboards, a BI dashboard, and tested it with 147 API tests and 22 browser tests."

## Five-minute demo script
1. **Home** (animated hero, categories, makers, testimonials from 2020 onwards).
2. **Customer** (demo button): open a product, show reviews with maker/team replies, add to cart, delivery form (map link, date by distance, gift note), pay with eSewa gateway, order tracker and bell notifications.
3. **Seller**: accept and pack the order; show earnings with the 25/75 split; customer data is hidden.
4. **Admin**: dispatch (blocked until packed), deliver, settle payout; then **Business insights** and read two insights aloud; show that admin cannot see passwords or payout accounts.
5. **QA**: run `npm test` live (4 seconds, 147 passing), open `qa/BUG_LOG.md` and tell the BUG-003 story.

## Resume / LinkedIn bullets (edit to match what you personally did)
- Designed and built **Swaad**, a full-stack B2B2C e-commerce platform (Node.js, SQLite, vanilla JS) with customer, seller and admin roles, 79 HTTP routes and a strict Content-Security-Policy.
- Implemented **eSewa ePay v2** payments with HMAC-signed requests, callback verification, replay and tampering protection, refunds and order expiry.
- Modelled the **business**: 25/75 revenue split frozen per order line, payout ledger, delivery pricing by zone, free-delivery threshold.
- Built a **BI dashboard** (GMV, take rate, AOV, repeat rate, cohort funnel, category/maker/district mix) that generates written insights and recommendations.
- Authored a **QA suite**: 147 automated API/security/integrity tests plus Postman API testing, a test plan, 185-case register, traceability matrix and bug log; found and fixed 10 defects before release.

## Likely interview questions
| Question | Where to look |
|---|---|
| Why no framework? | `docs/ARCHITECTURE.md` design decisions |
| How do you stop someone paying Rs. 1 for a Rs. 1,000 order? | amount check in `routes/shop.js` and test "a correctly signed but wrong amount is also refused" |
| How do you keep money consistent? | transactions in `services/orders.js`, `test/integrity.test.js` |
| How is privacy enforced? | `test/business.test.js` "privacy" group |
| What would you do next? | roadmap in `docs/BUSINESS_CASE.md` |
| What bug taught you the most? | BUG-003 (race condition) in `qa/BUG_LOG.md` |

Be ready to say plainly what is simulated (payout transfer, sandbox not yet exercised) and what is real. That honesty reads as maturity.
