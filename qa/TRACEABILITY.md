# Requirements traceability matrix

Every requirement from the project brief maps to the test cases that verify it. Counts are generated from `TEST_CASES.csv`. "Automated" includes the Postman API cases; "Manual" are browser checks you record as PASS or FAIL.

| Req | Requirement | Automated | Manual (to run) | Passing | Coverage notes |
|---|---|---:|---:|---:|---|
| R01 | Browse, search, filter and sort the catalogue | 13 | 1 | 13/13 |  |
| R02 | Product detail: full photo, ingredients, shelf life, stock, maker | 1 | 3 | 1/1 |  |
| R03 | Cart and favourites | 12 | 1 | 12/12 |  |
| R04 | Product like/dislike and verified-buyer reviews with replies | 6 | 0 | 6/6 |  |
| R05 | Customer registration, login, logout, password | 12 | 0 | 12/12 |  |
| R06 | Seller application with business details (company, PAN, registration, contacts, payout) | 0 | 1 | 0/0 |  |
| R07 | Profile, profile photos, account hub (history, cart, favourites, reviews, settings) | 4 | 2 | 4/4 |  |
| R08 | Delivery form: details, location pin / map link, date and time slot, gift, notes | 18 | 3 | 18/18 | GPS and phone map-app behaviour are manual |
| R09 | Payments: eSewa (signed, verified) and cash on delivery | 17 | 4 | 17/17 | eSewa sandbox/live redirect needs manual run (offline in CI); signing/verification fully automated |
| R10 | 25% / 75% revenue split and seller payouts | 16 | 1 | 16/16 |  |
| R11 | Order lifecycle, packing rule, tracking, cancellation and refund | 4 | 1 | 4/4 |  |
| R12 | Notifications for orders, payments, delivery, reviews, payouts | 2 | 1 | 2/2 | Cross-window live update is manual |
| R13 | Seller dashboard: products, stock, orders to pack, earnings | 5 | 2 | 5/5 |  |
| R14 | Admin dashboard: orders, users, sellers, products | 5 | 1 | 5/5 |  |
| R15 | Business-intelligence analytics | 4 | 1 | 4/4 |  |
| R16 | Testimonials: admin-only, dated from 2020 launch | 4 | 1 | 4/4 |  |
| R17 | Privacy: admin cannot see passwords, photos, payout accounts | 9 | 1 | 9/9 |  |
| R18 | Security: authorisation, injection, uploads, headers, abuse limits | 44 | 2 | 44/44 |  |
| R19 | Data integrity: money reconciles everywhere | 17 | 0 | 17/17 |  |
| R20 | UI/UX: responsive, accessible, animated, footer and contact details | 0 | 24 | 0/0 | Visual quality, real photos and browser/device matrix are manual |
