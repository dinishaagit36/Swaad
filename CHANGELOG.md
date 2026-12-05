# Changelog

## 2.0.0
- **New:** sellers (makers) with business details (PAN, registration, contacts, payout), approval, dashboard, 25% / 75% revenue split per order line, payouts
- **New:** eSewa ePay v2 integration (signed + verified) with built-in demo gateway, cash on delivery, unpaid-order expiry, refunds
- **New:** delivery form: Nepal provinces / districts / wards, GPS pin and map-link parsing, delivery date by distance, time slots, gift note, contactless, custom product changes, saved address
- **New:** profile photos, account hub (history, purchases, cart, favourites, reviews, settings), in-app notifications
- **New:** verified-buyer reviews with maker / Swaad Team replies, votes, edit and delete; product like / dislike; testimonials (admin-only, dated from 2020)
- **New:** admin: BI dashboard with insights, orders workflow with packing rule, users, sellers, products, payouts, announcements, audit log, CSV export; privacy rules (no passwords, photos or payout accounts)
- **New:** animated home page (hero slideshow with 1.jpg to 4.jpg, category covers), motion throughout, responsive layout
- **New:** 147 backend tests, 22 browser tests, QA documentation, CI, Docker and Render files
- **Changed:** product page labels now read "Shelf life" (the old "Expiry Date: 1-2 months" described a duration); Tomato Puree moved to Spreads; database upgraded to schema v2 (an old v1 file is backed up automatically)
- **Fixed:** see `qa/BUG_LOG.md`

## 1.0.0
First version: catalogue, cart, orders, simple admin page.
